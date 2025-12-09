// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import { MessageHashUtils } from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";

contract DopamintPaymentUpgradeable is Initializable, OwnableUpgradeable, ReentrancyGuardUpgradeable {
    using ECDSA for bytes32;

    address public operator;
    mapping(uint256 => bool) public processedPayments;

    event PaymentReceived(
        address indexed payer, 
        uint256 amount, 
        uint256 indexed genID
    );
    
    event Withdrawal(address indexed to, uint256 amount);
    event OperatorUpdated(address indexed oldOperator, address indexed newOperator);

    /**
     * @dev This empty reserved space is put in place to allow future versions to add new
     * variables without shifting down storage in the inheritance chain.
     * See https://docs.openzeppelin.com/contracts/4.x/upgradeable#storage_gaps
     */
    uint256[48] private __gap;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address _operator, address _owner) public initializer {
        __Ownable_init(_owner);
        __ReentrancyGuard_init();
        operator = _operator;
    }

    modifier validSignature(
        uint256 genID,
        uint256 amount,
        bytes memory operatorSignMessage
    ) {
        bytes32 messageHash = keccak256(
            abi.encodePacked(genID, amount, msg.sender)
        );
        bytes32 ethSignedMessageHash = MessageHashUtils.toEthSignedMessageHash(messageHash);
        address recoveredSigner = ECDSA.recover(ethSignedMessageHash, operatorSignMessage);
        require(recoveredSigner == operator, "Invalid operator signature");
        _;
    }

    function pay(
        uint256 genID,
        uint256 amount,
        bytes memory operatorSignMessage
    ) external payable nonReentrant validSignature(genID, amount, operatorSignMessage) {
        require(msg.value == amount, "Incorrect ETH amount sent");
        require(amount > 0, "Amount must be greater than 0");
        require(!processedPayments[genID], "Payment already processed");
        
        processedPayments[genID] = true;
        emit PaymentReceived(msg.sender, amount, genID);
    }

    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        require(address(this).balance >= amount, "Insufficient ETH balance");
        require(amount > 0, "Amount must be greater than 0");
        
        (bool success, ) = payable(owner()).call{value: amount}("");
        require(success, "ETH withdrawal failed");
        
        emit Withdrawal(owner(), amount);
    }

    function withdrawAll() external onlyOwner nonReentrant {
        uint256 balance = address(this).balance;
        require(balance > 0, "No ETH to withdraw");
        
        (bool success, ) = payable(owner()).call{value: balance}("");
        require(success, "ETH withdrawal failed");
        
        emit Withdrawal(owner(), balance);
    }

    function setOperator(address _newOperator) external onlyOwner {
        require(_newOperator != address(0), "Invalid operator address");
        address oldOperator = operator;
        operator = _newOperator;
        emit OperatorUpdated(oldOperator, _newOperator);
    }

    function getContractBalance() external view returns (uint256) {
        return address(this).balance;
    }

    function emergencyWithdraw() external onlyOwner {
        (bool success, ) = payable(owner()).call{value: address(this).balance}("");
        require(success, "Emergency withdrawal failed");
    }

    receive() external payable {}
}