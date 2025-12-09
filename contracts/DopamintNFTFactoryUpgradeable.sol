// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "./DopamintNFT.sol";
import "./FairLaunchDopamintNFT.sol";
import "./libraries/DopamintNFTDeployment.sol";
import "./libraries/FairLaunchNFTDeployment.sol";
import "./libraries/FeeHandler.sol";

contract DopamintNFTFactoryUpgradeable is Initializable, OwnableUpgradeable {
    bytes32 public constant IMPLEMENTATION_VERSION = "2.0.1";
    using DopamintNFTDeployment for mapping(uint256 => address);
    using FairLaunchNFTDeployment for mapping(uint256 => address);
    using FeeHandler for uint256;

    // Events
    event NFTContractCreated(
        uint256 collectionId,
        address indexed contractAddress,
        address indexed creator,
        string name,
        string symbol,
        string baseURI
    );

    event NFTEvent(
        address indexed contractAddress,
        address indexed from,
        address indexed to,
        uint eventType,
        uint256 tokenId,
        uint256 generateId,
        uint256 price,
        uint256 protocolFee,
        uint256 creatorFee
    );

    event OperatorUpdated(
        address indexed oldOperator,
        address indexed newOperator
    );
    event CreationFeeUpdated(uint256 oldFee, uint256 newFee);
    event InitNFTPriceUpdated(uint256 oldPrice, uint256 newPrice);
    event AIGenerationFeeDefaultUpdated(uint256 oldFee, uint256 newFee);
    event AIGenerationFeeUpdated(
        uint256 modelId,
        uint256 oldFee,
        uint256 newFee
    );
    event ProtocolWalletUpdated(
        address indexed oldWallet,
        address indexed newWallet
    );

    uint constant EVENT_TYPE_MINT = 1;
    uint constant EVENT_TYPE_BURN = 2;
    uint constant EVENT_TYPE_TRANSFER = 3;

    // Fee configuration
    uint256 public creationFee; // Fee to create a new NFT contract
    uint256 public initNFTPrice; // Initial price for the first NFT
    uint256 public AIGenerationFeeDefault; // Fee for AI generation (if applicable)
    mapping(uint256 => uint256) public MapAIModelPrice;

    // Protocol wallet for all created contracts
    address public protocolWallet;

    // Array to store all created contracts
    address[] public createdContracts;
    mapping(address => address) public ownerOfContract;
    mapping(uint256 => address) public collectionIdToContract;

    // Mapping from creator to their contracts
    mapping(address => address[]) public creatorContracts;

    /**
     * @dev This empty reserved space is put in place to allow future versions to add new
     * variables without shifting down storage in the inheritance chain.
     * See https://docs.openzeppelin.com/contracts/4.x/upgradeable#storage_gaps
     */
    uint256[40] private __gap;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @dev Initialize the contract (replaces constructor for upgradeable contracts)
     * @param _protocolWallet Protocol wallet address
     * @param _owner Owner of the factory contract
     * @param _creationFee Fee to create a new NFT contract
     * @param _initNFTPrice Initial price for the first NFT
     * @param _AIGenerationFeeDefault Default fee for AI generation
     */
    function initialize(
        address _protocolWallet,
        address _owner,
        uint256 _creationFee,
        uint256 _initNFTPrice,
        uint256 _AIGenerationFeeDefault
    ) public initializer {
        __Ownable_init(_owner);

        require(_protocolWallet != address(0), "Invalid protocol wallet");
        protocolWallet = _protocolWallet;
        creationFee = _creationFee;
        initNFTPrice = _initNFTPrice;
        AIGenerationFeeDefault = _AIGenerationFeeDefault;
    }

    /**
     * @dev Creates a new DopamintNFT contract and mints the first NFT
     * @param _name Name of the NFT collection
     * @param _symbol Symbol of the NFT collection
     * @param _tokenBaseURI Base URI for token metadata
     * @param _mintTo Address to receive the first minted NFT
     * @return newContract Address of the newly created DopamintNFT contract
     */
    function createNFTContract(
        string memory _name,
        string memory _symbol,
        string memory _tokenBaseURI,
        uint256 _collectionId,
        uint256 _modelId,
        address _mintTo,
        DopamintNFT.WhiteListConfig memory wlConfig
    ) external payable returns (address newContract) {
        // Handle fee validation and refund
        FeeHandler.handleFeeAndRefund(creationFee, msg.value, msg.sender);

        // Deploy new DopamintNFT contract using library
        newContract = DopamintNFTDeployment.deploy(
            DopamintNFTDeployment.DeployParams({
                name: _name,
                symbol: _symbol,
                tokenBaseURI: _tokenBaseURI,
                collectionId: _collectionId,
                modelId: _modelId,
                mintTo: _mintTo,
                wlConfig: wlConfig,
                initNFTPrice: initNFTPrice,
                factoryOwner: owner(),
                factoryAddress: address(this)
            }),
            collectionIdToContract
        );

        // Store the contract address
        createdContracts.push(newContract);
        ownerOfContract[newContract] = msg.sender;
        creatorContracts[msg.sender].push(newContract);
        collectionIdToContract[_collectionId] = newContract;

        emit NFTContractCreated(
            _collectionId,
            newContract,
            msg.sender,
            _name,
            _symbol,
            _tokenBaseURI
        );

        return newContract;
    }

    /**
     * @dev Creates a new FairlLaunchDopamintNFT contract and mints the first NFT
     * @param params FairLaunch parameters struct
     * @return newContract Address of the newly created DopamintNFT contract
     */
    function createFairLaunchNFTContract(
        FairLaunchNFTDeployment.FairLaunchParams memory params
    ) external payable returns (address newContract) {
        // Handle fee validation and refund
        FeeHandler.handleFeeAndRefund(creationFee, msg.value, msg.sender);

        // Deploy new FairLaunchDopamintNFT contract using library
        newContract = FairLaunchNFTDeployment.deploy(
            params,
            owner(),
            address(this),
            collectionIdToContract
        );

        // Store the contract address
        createdContracts.push(newContract);
        ownerOfContract[newContract] = msg.sender;
        creatorContracts[msg.sender].push(newContract);
        collectionIdToContract[params.collectionId] = newContract;

        emit NFTContractCreated(
            params.collectionId,
            newContract,
            msg.sender,
            params.name,
            params.symbol,
            params.tokenBaseURI
        );

        return newContract;
    }

    /**
     * @dev Emit NFTEvent for minting
     */
    function emitMintEvent(
        address contractAddress,
        address from,
        address to,
        uint256 tokenId,
        uint256 generateId,
        uint256 price,
        uint256 protocolFee,
        uint256 creatorFee
    ) external {
        require(msg.sender == contractAddress, "Unauthorized caller");
        require(
            ownerOfContract[contractAddress] != address(0x0),
            "Unrecognized contract"
        );
        emit NFTEvent(
            contractAddress,
            from,
            to,
            EVENT_TYPE_MINT,
            tokenId,
            generateId,
            price,
            protocolFee,
            creatorFee
        );
    }

    /**
     * @dev Emit NFTEvent for burning
     */
    function emitBurnEvent(
        address contractAddress,
        address from,
        address to,
        uint256 tokenId,
        uint256 price,
        uint256 protocolFee,
        uint256 creatorFee
    ) external {
        require(msg.sender == contractAddress, "Unauthorized caller");
        require(
            ownerOfContract[contractAddress] != address(0x0),
            "Unrecognized contract"
        );
        emit NFTEvent(
            contractAddress,
            from,
            to,
            EVENT_TYPE_BURN,
            tokenId,
            0,
            price,
            protocolFee,
            creatorFee
        );
    }

    /**
     * @dev Emit NFTEvent for transferring
     */
    function emitTransferEvent(
        address contractAddress,
        address from,
        address to,
        uint256 tokenId
    ) external {
        require(msg.sender == contractAddress, "Unauthorized caller");
        // Skip emission if contract is not yet registered (during deployment)
        if (ownerOfContract[contractAddress] == address(0x0)) {
            return;
        }
        emit NFTEvent(
            contractAddress,
            from,
            to,
            EVENT_TYPE_TRANSFER,
            tokenId,
            0,
            0,
            0,
            0
        );
    }

    /**
     * @dev Get the total number of created contracts
     */
    function getCreatedContractsCount() external view returns (uint256) {
        return createdContracts.length;
    }

    /**
     * @dev Get contracts created by a specific creator
     */
    function getCreatorContracts(
        address creator
    ) external view returns (address[] memory) {
        return creatorContracts[creator];
    }

    /**
     * @dev Get all created contracts (paginated)
     */
    function getCreatedContracts(
        uint256 offset,
        uint256 limit
    ) external view returns (address[] memory) {
        require(offset < createdContracts.length, "Offset out of bounds");

        uint256 end = offset + limit;
        if (end > createdContracts.length) {
            end = createdContracts.length;
        }

        address[] memory result = new address[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            result[i - offset] = createdContracts[i];
        }

        return result;
    }

    function AIGenerationFee(uint modelId) external view returns (uint256) {
        uint256 fee = MapAIModelPrice[modelId];
        if (fee == 0) {
            fee = AIGenerationFeeDefault;
        }
        return fee;
    }

    /**
     * @dev Update AI generation fee (only owner)
     */
    function updateAIGenerationFee(
        uint256 _modelId,
        uint256 _newFee
    ) external onlyOwner {
        emit AIGenerationFeeUpdated(
            _modelId,
            MapAIModelPrice[_modelId],
            _newFee
        );
        MapAIModelPrice[_modelId] = _newFee;
    }

    /**
     * @dev Update AI generation fee (only owner)
     */
    function updateAIGenerationFeeDefault(uint256 _newFee) external onlyOwner {
        emit AIGenerationFeeDefaultUpdated(AIGenerationFeeDefault, _newFee);
        AIGenerationFeeDefault = _newFee;
    }

    /**
     * @dev Update creation fee (only owner)
     */
    function updateCreationFee(uint256 _newFee) external onlyOwner {
        emit CreationFeeUpdated(creationFee, _newFee);
        creationFee = _newFee;
    }

    function updateInitNFTPrice(uint256 _newPrice) external onlyOwner {
        emit InitNFTPriceUpdated(initNFTPrice, _newPrice);
        initNFTPrice = _newPrice;
    }

    /**
     * @dev Update protocol wallet (only owner)
     */
    function updateProtocolWallet(
        address _newProtocolWallet
    ) external onlyOwner {
        require(_newProtocolWallet != address(0), "Invalid protocol wallet");
        emit ProtocolWalletUpdated(protocolWallet, _newProtocolWallet);
        protocolWallet = _newProtocolWallet;
    }

    /**
     * @dev Withdraw collected fees (only owner)
     */
    function withdrawFees() external onlyOwner {
        payable(owner()).transfer(address(this).balance);
    }

    // Receive function to accept ETH
    receive() external payable {}
}
