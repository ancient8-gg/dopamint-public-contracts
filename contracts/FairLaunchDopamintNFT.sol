// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./interfaces/IDopamintNFTFactory.sol";

contract FairLaunchDopamintNFT is ERC721, Ownable, ReentrancyGuard {
    using Math for uint256;

    // Constants
    uint256 public constant DOPAMINT_NFT_TYPE = 2;
    uint256 public constant MAX_PROTOCOL_FEE = 2000; // 20% max total fees

    // State variables
    uint256 public nextTokenId;
    uint256 public totalSupply;
    uint256 public price;
    uint256 public minProtocolFeeAmount = 0.00025 ether;
    uint256 public protocolFee = 500; // 5% protocol fee
    uint256 public creatorTotalReward;
    uint256 public maxSupply = type(uint256).max;
    string public baseURI;
    address public creator;

    uint256 public immutable collectionId;
    uint256 public immutable modelId;
    address public immutable factory; // Made immutable for gas optimization

    mapping(uint256 => uint256) public tokenIdToGenId;

    // Events
    event NFTMinted(
        address indexed to,
        uint256 indexed tokenId,
        uint256 price,
        uint256 protocolFee,
        uint256 creatorFee
    );
    event FeesUpdated(uint256 minProtocolFeeAmount, uint256 protocolFee);
    event FeeRecipientsUpdated(address protocolWallet, address creator);

    constructor(
        uint256 _initPrice,
        address _initialOwner,
        uint256 _collectionId,
        uint256 _modelId,
        uint256 _maxSupply,
        address _factory,
        address _creator,
        string memory _name,
        string memory _symbol,
        string memory _tokenBaseURI
    ) ERC721(_name, _symbol) Ownable(_initialOwner) {
        require(_factory != address(0), "Invalid factory address");
        require(_creator != address(0), "Invalid creator address");

        price = _initPrice;
        collectionId = _collectionId;
        modelId = _modelId;
        factory = _factory;
        creator = _creator;
        baseURI = _tokenBaseURI;
        maxSupply = _maxSupply;

        uint256 tokenId = nextTokenId++;
        _safeMint(_creator, tokenId);
        totalSupply = 1;

        emit NFTMinted(_creator, tokenId, 0, 0, 0);
        tokenIdToGenId[tokenId] = 0;
    }

    // ============ Owner Functions ============

    /// @notice Update fee configuration
    /// @param _minProtocolFeeAmount Minimum protocol fee amount in wei
    /// @param _protocolFee Protocol fee in basis points (10000 = 100%)
    function updateFees(
        uint256 _minProtocolFeeAmount,
        uint256 _protocolFee
    ) external onlyOwner {
        require(_protocolFee <= MAX_PROTOCOL_FEE, "Total fees too high");

        minProtocolFeeAmount = _minProtocolFeeAmount;
        protocolFee = _protocolFee;

        emit FeesUpdated(_minProtocolFeeAmount, _protocolFee);
    }

    /// @notice Update fee recipients
    /// @param _creator New creator address
    function updateFeeRecipients(address _creator) external onlyOwner {
        require(_creator != address(0), "Invalid creator address");
        creator = _creator;
        emit FeeRecipientsUpdated(protocolWallet(), _creator);
    }

    /// @notice Set base URI for token metadata
    /// @param newUri New base URI
    function setBaseURI(string memory newUri) external onlyOwner {
        baseURI = newUri;
    }

    // ============ View Functions ============

    /// @notice Get protocol wallet address from factory
    /// @return Protocol wallet address
    function protocolWallet() public view returns (address) {
        return IDopamintNFTFactory(factory).protocolWallet();
    }

    /// @dev Override _baseURI to return the contract's base URI
    function _baseURI() internal view override returns (string memory) {
        return baseURI;
    }

    // Override _beforeTokenTransfer to emit transfer event via factory
    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        require(to != address(0), "Burn not allowed");
        address from = super._update(to, tokenId, auth);
        IDopamintNFTFactory(factory).emitTransferEvent(
            address(this),
            from,
            to,
            tokenId
        );
        return from;
    }

    /// @notice Mint multiple NFTs with ETH payment
    /// @param to Address to mint NFTs to
    /// @param quantity Number of NFTs to mint
    /// @param generateIds Array of generation IDs for each NFT
    /// @return tokenIds Array of minted token IDs
    function mintNFT(
        address to,
        uint256 quantity,
        uint256[] memory generateIds
    ) external payable nonReentrant returns (uint256[] memory tokenIds) {
        require(to != address(0), "Cannot mint to zero address");
        require(quantity > 0 && quantity <= 100, "Invalid quantity");
        require(generateIds.length == quantity, "generateIds length mismatch");
        require(
            totalSupply + quantity <= maxSupply,
            "Would exceed maximum supply"
        );

        // Calculate costs
        (
            uint256 totalPrice,
            uint256 totalProtocolFeeAmount,
            uint256 totalCreatorFeeAmount
        ) = estimateCostMintNFT(quantity);

        require(msg.value >= totalPrice, "Insufficient ETH sent");

        // Distribute fees
        _distributeFees(totalProtocolFeeAmount, totalCreatorFeeAmount);

        // Refund excess ETH
        if (msg.value > totalPrice) {
            _refundExcess(msg.value - totalPrice);
        }

        // Mint NFTs
        tokenIds = new uint256[](quantity);
        uint256 startTokenId = nextTokenId;

        for (uint256 i = 0; i < quantity; ++i) {
            uint256 tokenId = startTokenId + i;
            _safeMint(to, tokenId);
            tokenIds[i] = tokenId;
            tokenIdToGenId[tokenId] = generateIds[i];

            _emitMintEvents(to, tokenId, generateIds[i]);
        }

        nextTokenId = startTokenId + quantity;
        totalSupply += quantity;
    }

    /// @dev Internal function to distribute fees
    function _distributeFees(
        uint256 totalProtocolFeeAmount,
        uint256 totalCreatorFeeAmount
    ) internal {
        (bool protocolFeeSuccess, ) = payable(protocolWallet()).call{
            value: totalProtocolFeeAmount
        }("");
        require(protocolFeeSuccess, "Protocol fee transfer failed");

        if (totalCreatorFeeAmount > 0) {
            (bool creatorFeeSuccess, ) = payable(creator).call{
                value: totalCreatorFeeAmount
            }("");
            require(creatorFeeSuccess, "Creator fee transfer failed");
            creatorTotalReward += totalCreatorFeeAmount;
        }
    }

    /// @dev Internal function to refund excess ETH
    function _refundExcess(uint256 refundAmount) internal {
        (bool success, ) = payable(msg.sender).call{value: refundAmount}("");
        require(success, "ETH refund failed");
    }

    /// @dev Internal function to emit mint events
    function _emitMintEvents(
        address to,
        uint256 tokenId,
        uint256 generateId
    ) internal {
        (uint256 protocolFeeAmount, uint256 creatorFeeAmount) = calculateFees(
            price
        );

        emit NFTMinted(to, tokenId, price, protocolFeeAmount, creatorFeeAmount);

        IDopamintNFTFactory(factory).emitMintEvent(
            address(this),
            address(0),
            to,
            tokenId,
            generateId,
            price,
            protocolFeeAmount,
            creatorFeeAmount
        );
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
            totalSupply + quantity <= maxSupply,
            "Would exceed maximum supply"
        );

        uint256 mintPrice = price * quantity;
        uint256 aiFee = IDopamintNFTFactory(factory).AIGenerationFee(modelId) *
            quantity;
        (uint256 protocolFeeAmount, uint256 creatorFeeAmount) = calculateFees(
            mintPrice
        );
        totalProtocolFeeAmount = protocolFeeAmount + aiFee;
        totalCreatorFeeAmount = creatorFeeAmount;
        totalPrice = totalProtocolFeeAmount + totalCreatorFeeAmount;

        return (totalPrice, totalProtocolFeeAmount, totalCreatorFeeAmount);
    }

    /// @notice Calculate protocol and creator fees for a given amount
    /// @param totalFeeAmount Total amount to calculate fees from
    /// @return protocolFeeAmount Protocol fee amount
    /// @return creatorFeeAmount Creator fee amount
    function calculateFees(
        uint256 totalFeeAmount
    )
        public
        view
        returns (uint256 protocolFeeAmount, uint256 creatorFeeAmount)
    {
        protocolFeeAmount = Math.max(
            Math.mulDiv(totalFeeAmount, protocolFee, 10000),
            minProtocolFeeAmount
        );

        // Prevent underflow: if protocol fee is greater than total amount, creator gets 0
        if (protocolFeeAmount >= totalFeeAmount) {
            creatorFeeAmount = 0;
        } else {
            creatorFeeAmount = totalFeeAmount - protocolFeeAmount;
        }
    }

    /// @notice Get pool information
    /// @return balance Contract ETH balance
    /// @return supply Total number of minted NFTs
    /// @return mintPrice Current mint price
    /// @return _minProtocolFeeAmount Minimum protocol fee amount
    /// @return _protocolFee Protocol fee in basis points
    function getPoolInfo()
        external
        view
        returns (
            uint256 balance,
            uint256 supply,
            uint256 mintPrice,
            uint256 _minProtocolFeeAmount,
            uint256 _protocolFee
        )
    {
        return (
            address(this).balance,
            totalSupply,
            price,
            minProtocolFeeAmount,
            protocolFee
        );
    }

    // ============ Required Overrides ============

    /// @dev Override required by Solidity for interface support
    function supportsInterface(
        bytes4 interfaceId
    ) public view virtual override(ERC721) returns (bool) {
        return super.supportsInterface(interfaceId);
    }

    // ============ Receive Function ============

    /// @notice Receive function to accept ETH payments
    receive() external payable {}

    fallback() external payable {}
}
