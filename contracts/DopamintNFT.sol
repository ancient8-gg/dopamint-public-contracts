// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721Burnable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import "./interfaces/IDopamintNFTFactory.sol";

contract DopamintNFT is ERC721, ERC721Burnable, Ownable, ReentrancyGuard {
    struct WhiteListConfig {
        bytes32 merkleRoot;
        uint256 startTime;
        uint256 endTime;
        uint256 maxPerWallet;
        uint256 maxNFTForWhitelist;
    }
    uint256 public constant DOPAMINT_NFT_TYPE = 1;
    // State variables
    uint256 public nextTokenId = 0;
    string public baseURI;
    uint public collectionId;
    uint public modelId;

    // Token state
    uint256 public totalSupply; // Current number of NFTs minted
    uint256 public INITIAL_PRICE = 0.0003 ether; // Starting price for first NFT
    uint256 public constant MAX_SUPPLY = 1000000; // Maximum number of NFTs that can be minted

    // Fee configuration (in basis points, 10000 = 100%)
    uint256 public protocolFee = 350; // 3.5% (2.5% platform + 1% referral)
    uint256 public creatorFee = 250; // 2.5%
    uint256 public constant MAX_FEE = 2000; // 20% max total fees

    // Fee recipients
    address public factory; // Factory contract address to get protocol wallet
    address public creator;

    uint256 public creatorTotalReward;

    mapping(address => uint256) public whitelistUserBuyCount; // Track flagged addresses
    WhiteListConfig public wlConfig;
    bool public isWhitelistDone;

    mapping(uint256 => uint256) public tokenIdToMintCost; // Track price for each tokenId
    mapping(uint256 => uint256) public tokenIdToGenId; // Track refund for each tokenId

    // Events
    event NFTMinted(
        address indexed to,
        uint256 indexed tokenId,
        uint256 price,
        uint256 protocolFee,
        uint256 creatorFee
    );
    event NFTBurned(
        address indexed from,
        uint256 indexed tokenId,
        uint256 refund,
        uint256 protocolFee,
        uint256 creatorFee
    );
    event FeesUpdated(uint256 protocolFee, uint256 creatorFee);
    event FeeRecipientsUpdated(address protocolWallet, address creator);

    constructor(
        uint256 _initPrice,
        address _initialOwner,
        uint _collectionId,
        uint _modelId,
        address _factory,
        address _creator,
        string memory _name,
        string memory _symbol,
        string memory _tokenBaseURI,
        WhiteListConfig memory _wlConfig
    ) ERC721(_name, _symbol) Ownable(_initialOwner) {
        require(_factory != address(0), "Invalid factory address");
        require(_creator != address(0), "Invalid creator address");

        INITIAL_PRICE = _initPrice;
        collectionId = _collectionId;
        modelId = _modelId;

        factory = _factory;
        creator = _creator;
        baseURI = _tokenBaseURI;
        wlConfig = _wlConfig;

        uint256 tokenId = nextTokenId++;
        _safeMint(_creator, tokenId);
        totalSupply = 1;
        whitelistUserBuyCount[_creator] = 1;

        emit NFTMinted(_creator, tokenId, 0, 0, 0);
        tokenIdToMintCost[tokenId] = 1;
        tokenIdToGenId[tokenId] = 0;
    }

    // Owner functions
    function updateFees(
        uint256 _protocolFee,
        uint256 _creatorFee
    ) external onlyOwner {
        require(_protocolFee + _creatorFee <= MAX_FEE, "Total fees too high");

        protocolFee = _protocolFee;
        creatorFee = _creatorFee;

        emit FeesUpdated(_protocolFee, _creatorFee);
    }

    function updateFeeRecipients(address _creator) external onlyOwner {
        require(_creator != address(0), "Invalid creator address");

        creator = _creator;

        emit FeeRecipientsUpdated(protocolWallet(), _creator);
    }

    function updateWhitelist(
        WhiteListConfig memory _wlConfig
    ) external onlyOwner {
        wlConfig = _wlConfig;
    }

    function updateModelId(uint _modelId) external onlyOwner {
        modelId = _modelId;
    }

    function verifyClaimProof(
        address account,
        bytes32[] memory merkleProof
    ) public view returns (bool) {
        bytes32 node = keccak256(
            bytes.concat(
                keccak256(
                    abi.encode(
                        collectionId,
                        account,
                        wlConfig.maxPerWallet,
                        wlConfig.maxNFTForWhitelist,
                        wlConfig.startTime,
                        wlConfig.endTime
                    )
                )
            )
        );

        return MerkleProof.verify(merkleProof, wlConfig.merkleRoot, node);
    }

    function _baseURI() internal view override returns (string memory) {
        return baseURI;
    }

    function setBaseURI(string memory newUri) public onlyOwner {
        baseURI = newUri;
    }

    // Get protocol wallet from factory
    function protocolWallet() public view returns (address) {
        return IDopamintNFTFactory(factory).protocolWallet();
    }

    // price_ETH = 0.001 + (0.001 * 100 * (1 + n/2000)) * (n-1) / (900 + (n-1))

    // Calculate NFT price at position x using bonding curve formula with overflow protection
    // price_ETH = 0.001 + (0.001 * 100 * (1 + x/2000)) * (x-1) / (900 + (x-1))
    function calculateNFTPrice(uint256 x) public view returns (uint256) {
        // For x=0 or x=1, return INITIAL_PRICE (since (x-1)=0 makes additional price 0)
        if (x <= 1) {
            return INITIAL_PRICE;
        }

        // Add overflow protection for very large x values
        require(x <= MAX_SUPPLY, "Position exceeds maximum supply");

        // For x >= 2, calculate the additional price component
        // We'll work with integers by scaling
        // Original formula component: (0.001 * 100 * (1 + x/2000)) * (x-1) / (900 + (x-1))
        // Let's rewrite as: (0.001 * 100 * (2000 + x) * (x-1)) / (2000 * (900 + (x-1)))
        // Simplify: (0.1 * (2000 + x) * (x-1)) / (2000 * (900 + (x-1)))

        // Check for potential overflow before multiplication
        require(
            x < type(uint256).max / (2000 + x),
            "Calculation would overflow"
        );

        uint256 numerator = (2000 + x) * (x - 1);
        uint256 denominator = 20 * (900 + (x - 1));

        // This gives us the additional price multiplied by 0.1
        // To convert to wei: multiply by 0.1 * 1e18 = 1e17
        uint256 additionalPriceWei = (numerator * INITIAL_PRICE) / denominator;

        return INITIAL_PRICE + additionalPriceWei;
    }

    // Calculate burn refund using bonding curve
    function getBurnRefund(
        uint i
    )
        public
        view
        returns (
            uint256 refund,
            uint256 protocolFeeAmount,
            uint256 creatorFeeAmount
        )
    {
        // Calculate what the price would be to mint at current supply - 1
        uint256 baseRefund = calculateNFTPrice(i);

        // Calculate individual fee amounts
        protocolFeeAmount = (baseRefund * protocolFee) / 10000;
        creatorFeeAmount = (baseRefund * creatorFee) / 10000;

        // Return f(x-1) - f(x-1) * (total fee)
        refund = baseRefund - protocolFeeAmount - creatorFeeAmount;
    }

    // Backward compatibility: get burn refund for current supply
    function getBurnRefundCurrent()
        public
        view
        returns (
            uint256 refund,
            uint256 protocolFeeAmount,
            uint256 creatorFeeAmount
        )
    {
        if (totalSupply <= 1) {
            return (0, 0, 0); // Cannot burn the last NFT or when supply is 0
        }
        return getBurnRefund(totalSupply - 1);
    }

    // Calculate mint cost including fees
    function getMintCost(
        uint i
    )
        public
        view
        returns (
            uint256 price,
            uint256 protocolFeeAmount,
            uint256 creatorFeeAmount
        )
    {
        price = calculateNFTPrice(i); // f(x)

        // Calculate individual fee amounts
        protocolFeeAmount =
            IDopamintNFTFactory(factory).AIGenerationFee(modelId) +
            (price * protocolFee) /
            10000;
        creatorFeeAmount = (price * creatorFee) / 10000;
    }

    // Backward compatibility: get cost for next mint
    function getMintCostCurrent()
        public
        view
        returns (
            uint256 price,
            uint256 protocolFeeAmount,
            uint256 creatorFeeAmount
        )
    {
        return getMintCost(totalSupply + 1);
    }

    // Estimate total cost for minting multiple NFTs
    function estimateCostMintNFT(
        uint256 quantity
    )
        public
        view
        returns (
            uint256 totalPrice,
            uint256 totalProtocolFeeAmount,
            uint256 totalCreatorFeeAmount
        )
    {
        require(quantity > 0, "Quantity must be greater than 0");
        require(quantity <= 100, "Quantity too large");
        require(
            totalSupply + quantity <= MAX_SUPPLY,
            "Would exceed maximum supply"
        );

        totalPrice = 0;
        totalProtocolFeeAmount = 0;
        totalCreatorFeeAmount = 0;

        // Calculate total cost for all NFTs
        for (uint256 i = 0; i < quantity; i++) {
            (
                uint256 price,
                uint256 protocolFeeAmount,
                uint256 creatorFeeAmount
            ) = getMintCost(totalSupply + 1 + i);
            totalPrice += price;
            totalProtocolFeeAmount += protocolFeeAmount;
            totalCreatorFeeAmount += creatorFeeAmount;
        }
    }

    // Estimate total refund for burning multiple NFTs
    function estimateRefundBurnNFT(
        uint256[] calldata tokenIds
    )
        public
        view
        returns (
            uint256 totalRefund,
            uint256 totalProtocolFeeAmount,
            uint256 totalCreatorFeeAmount
        )
    {
        require(tokenIds.length > 0, "No tokens to burn");
        require(totalSupply >= tokenIds.length, "Insufficient NFTs to burn");

        totalRefund = 0;
        totalProtocolFeeAmount = 0;
        totalCreatorFeeAmount = 0;

        // Calculate total refund for all tokens
        for (uint256 i = 0; i < tokenIds.length; i++) {
            // Note: We don't check token ownership in estimation function
            // This is just for cost preview, actual ownership will be checked in burnNFT
            (
                uint256 refund,
                uint256 protocolFeeAmount,
                uint256 creatorFeeAmount
            ) = getBurnRefund(totalSupply - 1 - i);
            totalRefund += refund;
            totalProtocolFeeAmount += protocolFeeAmount;
            totalCreatorFeeAmount += creatorFeeAmount;
        }
    }

    // Override _beforeTokenTransfer to emit transfer event via factory
    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        address from = super._update(to, tokenId, auth);
        IDopamintNFTFactory(factory).emitTransferEvent(
            address(this),
            from,
            to,
            tokenId
        );
        return from;
    }

    // Mint multiple NFTs with ETH payment
    function mintNFT(
        address to,
        uint256 quantity,
        uint256[] memory generateIds,
        bytes32[] memory merkleProof
    ) external payable nonReentrant returns (uint256[] memory) {
        require(to != address(0), "Cannot mint to zero address");
        require(quantity > 0, "Quantity must be greater than 0");
        require(generateIds.length == quantity, "generateIds length mismatch");
        require(quantity <= 100, "Quantity too large"); // Prevent gas limit issues
        require(
            totalSupply + quantity <= MAX_SUPPLY,
            "Would exceed maximum supply"
        );
        if (
            wlConfig.merkleRoot != bytes32(0) &&
            !isWhitelistDone &&
            block.timestamp < wlConfig.endTime &&
            totalSupply < wlConfig.maxNFTForWhitelist
        ) {
            require(
                block.timestamp >= wlConfig.startTime,
                "Not in whitelist period"
            );
            require(
                whitelistUserBuyCount[to] + quantity <= wlConfig.maxPerWallet,
                "Exceeds max per wallet"
            );
            require(
                totalSupply + quantity <= wlConfig.maxNFTForWhitelist,
                "Exceeds max NFTs for whitelist"
            );
            require(verifyClaimProof(to, merkleProof), "Not whitelisted");
            whitelistUserBuyCount[to] += quantity;
        }

        uint256[] memory tokenIds = new uint256[](quantity);

        uint256 _totalSupply = totalSupply; // Store original totalSupply
        {
            uint256 totalCost = 0;
            uint256 totalProtocolFees = 0;
            uint256 totalCreatorFees = 0;

            // Calculate total cost for all NFTs
            for (uint256 i = 0; i < quantity; i++) {
                (
                    uint256 price,
                    uint256 protocolFeeAmount,
                    uint256 creatorFeeAmount
                ) = getMintCost(_totalSupply + 1 + i);
                totalCost += price;
                totalProtocolFees += protocolFeeAmount;
                totalCreatorFees += creatorFeeAmount;
            }

            totalCost += totalProtocolFees + totalCreatorFees;

            // ETH payment
            require(msg.value >= totalCost, "Insufficient ETH sent");

            // Distribute fees using pre-calculated amounts
            _distributeFees(totalProtocolFees, totalCreatorFees);

            // Refund excess ETH using call instead of transfer
            if (msg.value > totalCost) {
                (bool success, ) = payable(msg.sender).call{
                    value: msg.value - totalCost
                }("");
                require(success, "ETH refund failed");
            }
        }

        // Mint NFTs
        for (uint256 i = 0; i < quantity; i++) {
            uint256 tokenId = nextTokenId++;
            _safeMint(to, tokenId);
            tokenIds[i] = tokenId;

            (
                uint256 price,
                uint256 protocolFeeAmount,
                uint256 creatorFeeAmount
            ) = getMintCost(_totalSupply + 1 + i);
            tokenIdToMintCost[tokenId] =
                price +
                protocolFeeAmount +
                creatorFeeAmount;
            tokenIdToGenId[tokenId] = generateIds[i];
            emit NFTMinted(
                to,
                tokenId,
                price,
                protocolFeeAmount,
                creatorFeeAmount
            );
            IDopamintNFTFactory(factory).emitMintEvent(
                address(this),
                address(0),
                to,
                tokenId,
                generateIds[i],
                price,
                protocolFeeAmount,
                creatorFeeAmount
            );
        }
        totalSupply += quantity; // Update totalSupply after minting
        if (totalSupply >= wlConfig.maxNFTForWhitelist) {
            isWhitelistDone = true;
        }

        return tokenIds;
    }

    // Burn NFT and receive refund
    function burnNFT(uint256[] calldata tokenIds) external nonReentrant {
        require(tokenIds.length > 0, "No tokens to burn");
        require(totalSupply > tokenIds.length, "Insufficient NFTs to burn");
        require(
            wlConfig.merkleRoot == bytes32(0) ||
                block.timestamp >= wlConfig.endTime ||
                totalSupply >= wlConfig.maxNFTForWhitelist ||
                isWhitelistDone,
            "Cannot burn during whitelist period"
        );

        uint256 totalRefund = 0;
        uint256 totalProtocolFees = 0;
        uint256 totalCreatorFees = 0;
        uint256 _totalSupply = totalSupply; // Store original totalSupply

        // Calculate total refund for all tokens
        for (uint256 i = 0; i < tokenIds.length; i++) {
            require(ownerOf(tokenIds[i]) == msg.sender, "Not token owner");

            (
                uint256 refund,
                uint256 protocolFeeAmount,
                uint256 creatorFeeAmount
            ) = getBurnRefund(_totalSupply - 1 - i);
            _burn(tokenIds[i]);
            emit NFTBurned(
                msg.sender,
                tokenIds[i],
                refund,
                protocolFeeAmount,
                creatorFeeAmount
            ); // Individual refund not tracked in event
            IDopamintNFTFactory(factory).emitBurnEvent(
                address(this),
                msg.sender,
                address(0x0),
                tokenIds[i],
                refund,
                protocolFeeAmount,
                creatorFeeAmount
            );

            totalRefund += refund;
            totalProtocolFees += protocolFeeAmount;
            totalCreatorFees += creatorFeeAmount;
        }

        require(totalRefund > 0, "No refund available");

        // Update state before external calls
        totalSupply -= tokenIds.length;

        // Distribute fees from burn
        _distributeFees(totalProtocolFees, totalCreatorFees);

        // Send total refund to user using call instead of transfer
        (bool success, ) = payable(msg.sender).call{value: totalRefund}("");
        require(success, "Refund transfer failed");
    }

    // Internal function to distribute fees - Use call instead of transfer for better compatibility
    function _distributeFees(
        uint256 protocolFeeAmount,
        uint256 creatorFeeAmount
    ) internal {
        // ETH payments using call for better gas compatibility
        if (protocolFeeAmount > 0) {
            (bool success, ) = payable(protocolWallet()).call{
                value: protocolFeeAmount
            }("");
            require(success, "Protocol fee transfer failed");
        }
        if (creatorFeeAmount > 0) {
            (bool success, ) = payable(creator).call{value: creatorFeeAmount}(
                ""
            );
            require(success, "Creator fee transfer failed");

            creatorTotalReward += creatorFeeAmount; // Track total creator rewards
        }
    }

    // View functions
    function getPoolInfo()
        external
        view
        returns (
            uint256 balance,
            uint256 supply,
            uint256 mintPrice,
            uint256 burnRefund
        )
    {
        (mintPrice, , ) = getMintCost(totalSupply + 1);
        if (totalSupply > 1) {
            (burnRefund, , ) = getBurnRefund(totalSupply - 1); // Refund for burning the last minted token
        } else {
            burnRefund = 0; // Cannot burn when supply <= 1
        }
        return (address(this).balance, totalSupply, mintPrice, burnRefund);
    }

    function getFeeInfo()
        external
        view
        returns (uint256 protFee, uint256 creFee)
    {
        return (protocolFee, creatorFee);
    }

    // Override required by Solidity
    function supportsInterface(
        bytes4 interfaceId
    ) public view virtual override(ERC721) returns (bool) {
        return super.supportsInterface(interfaceId);
    }

    // Receive function for ETH payments
    receive() external payable {}
}
