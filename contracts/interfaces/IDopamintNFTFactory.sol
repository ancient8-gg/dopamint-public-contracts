// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

interface IDopamintNFTFactory {
    function protocolWallet() external view returns (address);

    function AIGenerationFee(uint modelId) external view returns (uint256);

    function emitMintEvent(
        address contractAddress,
        address from,
        address to,
        uint256 tokenId,
        uint256 generateId,
        uint256 price,
        uint256 protocolFee,
        uint256 creatorFee
    ) external;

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
    ) external;

    /**
     * @dev Emit NFTEvent for transferring
     */
    function emitTransferEvent(
        address contractAddress,
        address from,
        address to,
        uint256 tokenId
    ) external;
}
