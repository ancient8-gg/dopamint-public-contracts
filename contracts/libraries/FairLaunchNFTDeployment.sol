// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import "../FairLaunchDopamintNFT.sol";

/**
 * @title FairLaunchNFTDeployment
 * @dev Library for deploying FairLaunchDopamintNFT contracts
 */
library FairLaunchNFTDeployment {
    // Custom errors for gas efficiency
    error InvalidMintAddress();
    error EmptyName();
    error EmptySymbol();
    error CollectionIdAlreadyUsed();

    // Struct to hold FairLaunch parameters
    struct FairLaunchParams {
        string name;
        string symbol;
        uint256 price;
        string tokenBaseURI;
        uint256 maxSupply;
        uint256 collectionId;
        uint256 modelId;
        address mintTo;
    }

    /**
     * @dev Deploy a new FairLaunchDopamintNFT contract
     */
    function deploy(
        FairLaunchParams memory params,
        address factoryOwner,
        address factoryAddress,
        mapping(uint256 => address) storage collectionIdToContract
    ) external returns (address) {
        _validate(
            params.mintTo,
            params.name,
            params.symbol,
            collectionIdToContract[params.collectionId]
        );

        // Deploy new FairLaunchDopamintNFT contract
        FairLaunchDopamintNFT nftContract = new FairLaunchDopamintNFT(
            params.price,
            factoryOwner,
            params.collectionId,
            params.modelId,
            params.maxSupply,
            factoryAddress,
            params.mintTo,
            params.name,
            params.symbol,
            params.tokenBaseURI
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
