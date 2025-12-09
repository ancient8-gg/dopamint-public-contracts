// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

// Mock Factory Contract for Testing Purposes
contract MockFactory {
    address public protocolWallet;
    mapping(uint256 => uint256) public AIGenerationFee;

    constructor(address _protocolWallet) {
        protocolWallet = _protocolWallet;
    }

    function setAIGenerationFee(uint256 modelId, uint256 fee) external {
        AIGenerationFee[modelId] = fee;
    }

    function emitMintEvent(
        address,
        address,
        address,
        uint256,
        uint256,
        uint256,
        uint256,
        uint256
    ) external {}

    function emitBurnEvent(
        address,
        address,
        address,
        uint256,
        uint256,
        uint256,
        uint256
    ) external {}

    function emitTransferEvent(address, address, address, uint256) external {}
}
