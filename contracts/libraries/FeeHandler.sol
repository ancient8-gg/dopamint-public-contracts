// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/**
 * @title FeeHandler
 * @dev Library for handling fee validation and refund logic
 */
library FeeHandler {
    // Custom errors for gas efficiency
    error InsufficientCreationFee();
    error ETHRefundFailed();

    /**
     * @dev Handle fee validation and refund logic
     */
    function handleFeeAndRefund(
        uint256 creationFee,
        uint256 sentValue,
        address recipient
    ) external {
        if (sentValue < creationFee) revert InsufficientCreationFee();

        // Refund excess ETH if any
        if (sentValue > creationFee) {
            (bool success, ) = payable(recipient).call{
                value: sentValue - creationFee
            }("");
            if (!success) revert ETHRefundFailed();
        }
    }
}
