// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import "../DopamintNFT.sol";

/**
 * @title DopamintNFTDeployment
 * @dev Library for deploying DopamintNFT contracts
 */
library DopamintNFTDeployment {
    // Custom errors for gas efficiency
    error InvalidMintAddress();
    error EmptyName();
    error EmptySymbol();
    error CollectionIdAlreadyUsed();

    // Struct to hold deployment parameters
    struct DeployParams {
        string name;
        string symbol;
        string tokenBaseURI;
        uint256 collectionId;
        uint256 modelId;
        address mintTo;
        DopamintNFT.WhiteListConfig wlConfig;
        uint256 initNFTPrice;
        address factoryOwner;
        address factoryAddress;
    }

    /**
     * @dev Deploy a new DopamintNFT contract
     */
    function deploy(
        DeployParams memory params,
        mapping(uint256 => address) storage collectionIdToContract
    ) external returns (address) {
        _validate(
            params.mintTo,
            params.name,
            params.symbol,
            collectionIdToContract[params.collectionId]
        );

        // Deploy new DopamintNFT contract
        DopamintNFT nftContract = new DopamintNFT(
            params.initNFTPrice,
            params.factoryOwner,
            params.collectionId,
            params.modelId,
            params.factoryAddress,
            params.mintTo,
            params.name,
            params.symbol,
            params.tokenBaseURI,
            params.wlConfig
        );

        return address(nftContract);
    }

    /**
     * @dev Internal validation function
     */
    function _validate(
        address mintTo,
        string memory name,
        string memory symbol,
        address existingContract
    ) internal pure {
        if (mintTo == address(0)) revert InvalidMintAddress();
        if (bytes(name).length == 0) revert EmptyName();
        if (bytes(symbol).length == 0) revert EmptySymbol();
        if (existingContract != address(0)) revert CollectionIdAlreadyUsed();
    }
}
