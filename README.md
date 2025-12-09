# Dopamint Protocol

[![CI/CD Pipeline](https://github.com/ancient8-gg/dopamint-public-contracts/actions/workflows/ci.yaml/badge.svg)](https://github.com/ancient8-gg/dopamint-public-contracts/actions/workflows/ci.yaml)
[![codecov](https://codecov.io/gh/ancient8-gg/dopamint-public-contracts/branch/main/graph/badge.svg?token=oJariuVRuV)](https://codecov.io/gh/ancient8-gg/dopamint-public-contracts)

## Table of Contents

- [Overview](#overview)
- [Contract Architecture](#contract-architecture)
- [Dopamint Payment Interaction](#dopamint-payment-interaction)
- [Dopamint NFT Factory Interaction](#dopamint-nft-factory-interaction)
- [NFT Contract Types](#nft-contract-types)
- [Common Patterns and Best Practices](#common-patterns-and-best-practices)

---

## Overview

The Dopamint Protocol consists of upgradeable smart contracts that enable:

1. **Secure payments** with operator-signed verification
2. **NFT collection creation** via factory pattern
3. **Dynamic pricing** through bonding curves
4. **Fair launch** mechanisms with fixed pricing

All contracts are upgradeable using OpenZeppelin's transparent proxy pattern.

---

## Contract Architecture

### Core Contracts

1. **DopamintPaymentUpgradeable** - Handles payment processing with signature verification
2. **DopamintNFTFactoryUpgradeable** - Factory for creating NFT collections
3. **DopamintNFT** - Bonding curve-based NFT with optional whitelist
4. **FairLaunchDopamintNFT** - Fixed-price NFT with simplified minting

### Supporting Libraries

- **DopamintNFTDeployment** - Handles DopamintNFT deployment logic
- **FairLaunchNFTDeployment** - Handles FairLaunchDopamintNFT deployment logic
- **FeeHandler** - Manages fee validation and refunds

---

## Dopamint Payment Interaction

The Payment contract enables secure ETH payments with operator signature verification to prevent unauthorized transactions.

### Contract Address

Access the contract through the deployed proxy address (deployment-specific).

### Key Features

- **Signature-based authorization**: All payments require operator signature
- **Payment tracking**: Prevents duplicate payments via genID
- **Owner withdrawals**: Only contract owner can withdraw funds
- **Emergency functions**: Owner can perform emergency withdrawals

### Payment Flow

#### 1. Generate Payment Signature (Backend)

The operator must sign the payment parameters off-chain:

```javascript
const ethers = require('ethers');

// Payment parameters
const genID = 12345; // Unique generation ID
const amount = ethers.parseEther('1.0'); // Payment amount in ETH
const userAddress = '0x...'; // User's wallet address

// Create message hash
const messageHash = ethers.solidityPackedKeccak256(['uint256', 'uint256', 'address'], [genID, amount, userAddress]);

// Sign the message (operator's private key)
const signature = await operatorSigner.signMessage(ethers.getBytes(messageHash));
```

#### 2. Process Payment (Frontend)

```javascript
const payment = await ethers.getContractAt('DopamintPaymentUpgradeable', PAYMENT_PROXY_ADDRESS);

// Pay with signature
const tx = await payment.connect(user).pay(genID, amount, signature, { value: amount });

await tx.wait();
console.log(`Payment processed for genID: ${genID}`);
```

#### 3. Check Payment Status

```javascript
// Check if a payment has been processed
const isProcessed = await payment.processedPayments(genID);
console.log(`Payment ${genID} processed:`, isProcessed);

// Get contract balance
const balance = await payment.getContractBalance();
console.log(`Contract balance:`, ethers.formatEther(balance), 'ETH');
```

### Owner Functions

#### Withdraw Funds

```javascript
// Withdraw specific amount
const withdrawAmount = ethers.parseEther('5.0');
await payment.connect(owner).withdraw(withdrawAmount);

// Withdraw all funds
await payment.connect(owner).withdrawAll();

// Emergency withdrawal (all funds)
await payment.connect(owner).emergencyWithdraw();
```

#### Update Operator

```javascript
const newOperatorAddress = '0x...';
await payment.connect(owner).setOperator(newOperatorAddress);
```

### Events

```solidity
// Emitted when payment is received
event PaymentReceived(
    address indexed payer,
    uint256 amount,
    uint256 indexed genID
);

// Emitted when owner withdraws
event Withdrawal(address indexed to, uint256 amount);

// Emitted when operator is updated
event OperatorUpdated(
    address indexed oldOperator,
    address indexed newOperator
);
```

### Error Handling

Common errors and their causes:

| Error                           | Cause              | Solution                               |
| ------------------------------- | ------------------ | -------------------------------------- |
| `Invalid operator signature`    | Signature mismatch | Verify signature parameters and signer |
| `Payment already processed`     | Duplicate genID    | Use unique genID for each payment      |
| `Incorrect ETH amount sent`     | msg.value ≠ amount | Send exact amount specified            |
| `Amount must be greater than 0` | Zero amount        | Use positive amount                    |

---

## Dopamint NFT Factory Interaction

The Factory contract creates and manages NFT collections with centralized event tracking and fee collection.

### Contract Address

Access the factory through the deployed proxy address (deployment-specific).

### Key Features

- **Two NFT types**: Bonding curve (DopamintNFT) and Fixed price (FairLaunchDopamintNFT)
- **Centralized events**: All mint/burn/transfer events tracked by factory
- **Protocol fees**: Configurable creation fees and AI generation fees
- **Upgradeable**: Uses transparent proxy pattern

### Configuration Parameters

```javascript
// Get current factory configuration
const creationFee = await factory.creationFee(); // Fee to create collection
const initNFTPrice = await factory.initNFTPrice(); // Initial NFT price
const protocolWallet = await factory.protocolWallet(); // Protocol fee recipient
const aiGenerationFee = await factory.AIGenerationFee(modelId); // AI fee per model
```

### Creating NFT Collections

#### 1. Create Bonding Curve NFT Collection

```javascript
const factory = await ethers.getContractAt('DopamintNFTFactoryUpgradeable', FACTORY_PROXY_ADDRESS);

// Prepare parameters
const name = 'My NFT Collection';
const symbol = 'MNFT';
const baseURI = 'https://api.example.com/metadata/';
const collectionId = 1; // Unique collection ID
const modelId = 1; // AI model ID
const mintTo = creatorAddress; // First NFT recipient

// Whitelist configuration (optional)
const wlConfig = {
  merkleRoot: ethers.ZeroHash, // Merkle root for whitelist (0x0 = no whitelist)
  startTime: 0, // Whitelist start timestamp
  endTime: 0, // Whitelist end timestamp
  maxPerWallet: 0, // Max NFTs per wallet during whitelist
  maxNFTForWhitelist: 0, // Max total NFTs for whitelist phase
};

// Get creation fee
const creationFee = await factory.creationFee();

// Create NFT contract
const tx = await factory
  .connect(creator)
  .createNFTContract(name, symbol, baseURI, collectionId, modelId, mintTo, wlConfig, { value: creationFee });

const receipt = await tx.wait();

// Extract created contract address from event
const event = receipt.logs.find((log) => {
  try {
    const parsed = factory.interface.parseLog(log);
    return parsed.name === 'NFTContractCreated';
  } catch {
    return false;
  }
});

const nftContractAddress = event.args.contractAddress;
console.log('NFT Contract created at:', nftContractAddress);
```

#### 2. Create Fair Launch NFT Collection

```javascript
// Prepare Fair Launch parameters
const fairLaunchParams = {
  name: 'Fair Launch Collection',
  symbol: 'FLC',
  price: ethers.parseEther('0.01'), // Fixed price per NFT
  tokenBaseURI: 'https://api.example.com/metadata/',
  maxSupply: 1000, // Maximum NFTs that can be minted
  collectionId: 2, // Unique collection ID
  modelId: 1, // AI model ID
  mintTo: creatorAddress, // First NFT recipient
};

// Get creation fee
const creationFee = await factory.creationFee();

// Create Fair Launch NFT contract
const tx = await factory.connect(creator).createFairLaunchNFTContract(fairLaunchParams, { value: creationFee });

const receipt = await tx.wait();

// Extract contract address from event
const event = receipt.logs.find((log) => {
  try {
    const parsed = factory.interface.parseLog(log);
    return parsed.name === 'NFTContractCreated';
  } catch {
    return false;
  }
});

const fairLaunchAddress = event.args.contractAddress;
console.log('Fair Launch NFT created at:', fairLaunchAddress);
```

### Query Functions

#### Get Created Contracts

```javascript
// Get total number of created contracts
const totalContracts = await factory.getCreatedContractsCount();

// Get contracts created by specific creator
const creatorContracts = await factory.getCreatorContracts(creatorAddress);

// Get paginated list of all contracts
const contracts = await factory.getCreatedContracts(
  0, // offset
  10 // limit
);

// Get contract by collection ID
const contractAddress = await factory.collectionIdToContract(collectionId);

// Get owner of a specific contract
const contractOwner = await factory.ownerOfContract(contractAddress);
```

#### Fee Information

```javascript
// Get AI generation fee for specific model
const modelId = 1;
const aiFee = await factory.AIGenerationFee(modelId);

// Get default AI generation fee
const defaultAIFee = await factory.AIGenerationFeeDefault();

// Get creation fee
const creationFee = await factory.creationFee();

// Get initial NFT price
const initPrice = await factory.initNFTPrice();
```

### Owner Functions

```javascript
// Update creation fee
await factory.connect(owner).updateCreationFee(ethers.parseEther('0.0005'));

// Update initial NFT price
await factory.connect(owner).updateInitNFTPrice(ethers.parseEther('0.0003'));

// Update AI generation fee for specific model
await factory.connect(owner).updateAIGenerationFee(modelId, ethers.parseEther('0.00005'));

// Update default AI generation fee
await factory.connect(owner).updateAIGenerationFeeDefault(ethers.parseEther('0.00003'));

// Update protocol wallet
await factory.connect(owner).updateProtocolWallet(newWalletAddress);

// Withdraw accumulated creation fees
await factory.connect(owner).withdrawFees();
```

### Events

```solidity
// Emitted when NFT contract is created
event NFTContractCreated(
    uint256 collectionId,
    address indexed contractAddress,
    address indexed creator,
    string name,
    string symbol,
    string baseURI
);

// Emitted for all NFT events (mint/burn/transfer)
event NFTEvent(
    address indexed contractAddress,
    address indexed from,
    address indexed to,
    uint eventType,              // 1=MINT, 2=BURN, 3=TRANSFER
    uint256 tokenId,
    uint256 generateId,
    uint256 price,
    uint256 protocolFee,
    uint256 creatorFee
);

// Configuration update events
event CreationFeeUpdated(uint256 oldFee, uint256 newFee);
event InitNFTPriceUpdated(uint256 oldPrice, uint256 newPrice);
event AIGenerationFeeUpdated(uint256 modelId, uint256 oldFee, uint256 newFee);
event AIGenerationFeeDefaultUpdated(uint256 oldFee, uint256 newFee);
event ProtocolWalletUpdated(address indexed oldWallet, address indexed newWallet);
```

---

## NFT Contract Types

### DopamintNFT (Type 1) - Bonding Curve

Dynamic pricing NFT with optional whitelist support.

#### Key Features

- **Bonding curve pricing**: Price increases with supply
- **Burn & refund**: Users can burn NFTs and receive refund
- **Whitelist support**: Optional Merkle tree-based whitelist
- **Configurable fees**: Protocol and creator fees

#### Minting NFTs

```javascript
const nft = await ethers.getContractAt('DopamintNFT', nftAddress);

// Estimate cost for minting
const quantity = 5;
const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(quantity);
const totalCost = totalPrice + protocolFee + creatorFee;

// Prepare generation IDs
const generateIds = [100, 101, 102, 103, 104];

// Mint without whitelist
const tx = await nft.connect(user).mintNFT(
  user.address,
  quantity,
  generateIds,
  [], // Empty merkle proof (no whitelist)
  { value: totalCost }
);

await tx.wait();
console.log(`Minted ${quantity} NFTs`);
```

#### Minting with Whitelist

```javascript
import { StandardMerkleTree } from '@openzeppelin/merkle-tree';

// Generate Merkle proof (frontend)
const proof = merkleTree.getProof([collectionId, userAddress, maxPerWallet, maxNFTForWhitelist, startTime, endTime]);

// Mint with whitelist proof
const tx = await nft.connect(user).mintNFT(
  user.address,
  quantity,
  generateIds,
  proof, // Merkle proof
  { value: totalCost }
);
```

#### Burning NFTs

```javascript
// Estimate refund for burning
const tokenIds = [1, 2, 3];
const [totalRefund, protocolFee, creatorFee] = await nft.estimateRefundBurnNFT(tokenIds);

// Burn NFTs and receive refund
const tx = await nft.connect(user).burnNFT(tokenIds);
await tx.wait();

console.log(`Burned ${tokenIds.length} NFTs, refunded:`, ethers.formatEther(totalRefund));
```

#### Pricing Functions

```javascript
// Get current mint cost
const [price, protocolFee, creatorFee] = await nft.getMintCostCurrent();

// Get current burn refund
const [refund, protocolFee, creatorFee] = await nft.getBurnRefundCurrent();

// Calculate price at specific position
const position = 100;
const priceAtPosition = await nft.calculateNFTPrice(position);

// Get pool information
const [balance, supply, mintPrice, burnRefund] = await nft.getPoolInfo();
console.log(`Supply: ${supply}, Mint: ${ethers.formatEther(mintPrice)}, Burn: ${ethers.formatEther(burnRefund)}`);
```

#### Owner Functions

```javascript
// Update fees (total cannot exceed 20%)
await nft.connect(owner).updateFees(
  350, // protocol fee (3.5%)
  250 // creator fee (2.5%)
);

// Update creator address
await nft.connect(owner).updateFeeRecipients(newCreatorAddress);

// Update base URI
await nft.connect(owner).setBaseURI('https://new-api.example.com/');

// Update whitelist configuration
const newWlConfig = {
  merkleRoot: newMerkleRoot,
  startTime: Math.floor(Date.now() / 1000),
  endTime: Math.floor(Date.now() / 1000) + 86400,
  maxPerWallet: 10,
  maxNFTForWhitelist: 500,
};
await nft.connect(owner).updateWhitelist(newWlConfig);

// Update AI model ID
await nft.connect(owner).updateModelId(2);
```

### FairLaunchDopamintNFT (Type 2) - Fixed Price

Fixed-price NFT with simplified minting (no burning).

#### Key Features

- **Fixed price**: Same price for all NFTs
- **No burning**: NFTs cannot be burned
- **Configurable fees**: Protocol and creator fees with minimum
- **Max supply**: Hard cap on total supply

#### Minting NFTs

```javascript
const fairLaunchNFT = await ethers.getContractAt('FairLaunchDopamintNFT', nftAddress);

// Estimate cost
const quantity = 10;
const [totalPrice, protocolFee, creatorFee] = await fairLaunchNFT.estimateCostMintNFT(quantity);

// Prepare generation IDs
const generateIds = Array.from({ length: quantity }, (_, i) => 1000 + i);

// Mint NFTs
const tx = await fairLaunchNFT.connect(user).mintNFT(user.address, quantity, generateIds, { value: totalPrice });

await tx.wait();
console.log(`Minted ${quantity} Fair Launch NFTs`);
```

#### Query Functions

```javascript
// Get pool information
const [balance, supply, mintPrice, minProtocolFee, protocolFeePercent] = await fairLaunchNFT.getPoolInfo();

console.log(`Supply: ${supply}/${await fairLaunchNFT.maxSupply()}`);
console.log(`Price: ${ethers.formatEther(mintPrice)} ETH`);
console.log(`Min Protocol Fee: ${ethers.formatEther(minProtocolFee)} ETH`);
console.log(`Protocol Fee %: ${protocolFeePercent / 100}%`);

// Calculate fees for amount
const amount = ethers.parseEther('1.0');
const [protocolFee, creatorFee] = await fairLaunchNFT.calculateFees(amount);
```

#### Owner Functions

```javascript
// Update fees
await fairLaunchNFT.connect(owner).updateFees(
  ethers.parseEther('0.0005'), // minProtocolFeeAmount
  500 // protocolFee (5%)
);

// Update creator
await fairLaunchNFT.connect(owner).updateFeeRecipients(newCreatorAddress);

// Update base URI
await fairLaunchNFT.connect(owner).setBaseURI('https://new-api.example.com/');
```

---

## Common Patterns and Best Practices

### 1. Gas Estimation

Estimate gas before sending transactions:

```javascript
// Estimate gas for transaction
const gasEstimate = await contract.mintNFT.estimateGas(user.address, quantity, generateIds, [], { value: totalCost });

// Add 20% buffer
const gasLimit = (gasEstimate * 120n) / 100n;

// Send with custom gas limit
const tx = await contract.mintNFT(user.address, quantity, generateIds, [], { value: totalCost, gasLimit });
```

### 2. Listening to Events

```javascript
// Listen for NFT minting events
factory.on('NFTEvent', (contractAddress, from, to, eventType, tokenId, generateId, price, protocolFee, creatorFee) => {
  if (eventType === 1) {
    // MINT
    console.log(`NFT minted: Token ${tokenId} to ${to}`);
  } else if (eventType === 2) {
    // BURN
    console.log(`NFT burned: Token ${tokenId} from ${from}`);
  } else if (eventType === 3) {
    // TRANSFER
    console.log(`NFT transferred: Token ${tokenId} from ${from} to ${to}`);
  }
});

// Query past events
const filter = factory.filters.NFTContractCreated(null, null, creatorAddress);
const events = await factory.queryFilter(filter, fromBlock, toBlock);

events.forEach((event) => {
  console.log(`Collection created: ${event.args.name} at ${event.args.contractAddress}`);
});
```

### 3. Batch Operations

When minting multiple NFTs, use batch minting for gas efficiency:

```javascript
// Instead of minting one by one
// BAD: Multiple transactions
for (let i = 0; i < 10; i++) {
  await nft.mintNFT(user.address, 1, [i], []);
}

// GOOD: Single batch transaction (up to 100 NFTs)
const quantity = 10;
const generateIds = Array.from({ length: quantity }, (_, i) => i);
await nft.mintNFT(user.address, quantity, generateIds, []);
```

### 4. Price Calculation

Always check prices before transactions:

```javascript
// For bonding curve NFT
const [currentMintPrice] = await nft.getMintCostCurrent();
const [estimatedTotalPrice] = await nft.estimateCostMintNFT(quantity);

// Add 1% slippage tolerance
const maxPrice = (estimatedTotalPrice * 101n) / 100n;

if (userProvidedETH < maxPrice) {
  throw new Error('Insufficient ETH for minting');
}
```

### 5. Whitelist Verification

Verify whitelist eligibility before attempting to mint:

```javascript
// Check if address is whitelisted
const isWhitelisted = await nft.verifyClaimProof(userAddress, merkleProof);

if (!isWhitelisted) {
  console.error('User is not whitelisted');
  return;
}

// Check whitelist status
const wlConfig = await nft.wlConfig();
const currentTime = Math.floor(Date.now() / 1000);

if (currentTime < wlConfig.startTime) {
  console.error('Whitelist has not started');
  return;
}

if (currentTime > wlConfig.endTime) {
  console.log('Whitelist period ended, public minting available');
}

// Check user's remaining allocation
const userBuyCount = await nft.whitelistUserBuyCount(userAddress);
const remaining = wlConfig.maxPerWallet - userBuyCount;

console.log(`Whitelist allocation remaining: ${remaining}`);
```

### 6. Safe Refund Handling

When sending excess ETH, it will be automatically refunded:

```javascript
// Send extra ETH for safety (will be refunded)
const [estimatedCost] = await nft.estimateCostMintNFT(quantity);
const safetyBuffer = ethers.parseEther('0.01');

const tx = await nft.mintNFT(user.address, quantity, generateIds, [], { value: estimatedCost + safetyBuffer });

// Excess ETH is automatically refunded in the transaction
```

### 7. Collection ID Management

Ensure unique collection IDs:

```javascript
// Check if collection ID is already used
const existingContract = await factory.collectionIdToContract(collectionId);

if (existingContract !== ethers.ZeroAddress) {
  console.error(`Collection ID ${collectionId} already used`);
  // Generate new collection ID
  const newCollectionId = generateUniqueCollectionId();
}
```

### 8. Fee Structure Understanding

```javascript
// DopamintNFT fees breakdown
// Total mint cost = NFT Price + Protocol Fee + Creator Fee + AI Fee
// - NFT Price: Base price from bonding curve
// - Protocol Fee: protocolFee % of NFT Price
// - Creator Fee: creatorFee % of NFT Price
// - AI Fee: Per-model AI generation fee

// Example calculation
const [price, protocolFee, creatorFee] = await nft.getMintCostCurrent();
const aiFee = await factory.AIGenerationFee(modelId);
const totalCost = price + protocolFee + creatorFee;

console.log(`NFT Price: ${ethers.formatEther(price)} ETH`);
console.log(`Protocol Fee: ${ethers.formatEther(protocolFee)} ETH (includes AI: ${ethers.formatEther(aiFee)})`);
console.log(`Creator Fee: ${ethers.formatEther(creatorFee)} ETH`);
console.log(`Total Cost: ${ethers.formatEther(totalCost)} ETH`);
```

## Security Considerations

1. **Signature Verification**: Always verify operator signatures match expected parameters
2. **Reentrancy**: All state-changing functions use ReentrancyGuard
3. **Integer Overflow**: Solidity 0.8+ has built-in overflow protection
4. **Access Control**: Use `onlyOwner` modifier for administrative functions
5. **ETH Handling**: Use `call` instead of `transfer` for better gas compatibility

---

## Support and Resources

- **Test Files**: See `/test` directory for comprehensive examples
- **Contract Source**: See `/contracts` directory for implementation details
- **Hardhat Config**: See `hardhat.config.ts` for network configuration

---

## Version Information

- **Contract Version**: 2.0.1
- **Solidity Version**: ^0.8.27
- **OpenZeppelin Version**: 5.x
- **Hardhat Version**: Latest
