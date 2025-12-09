import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers.js";
import { expect } from "chai";
import hre from "hardhat";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";

describe("DopamintNFT", function () {
  // Mock factory contract for testing
  async function deployMockFactory() {
    const [owner] = await hre.ethers.getSigners();
    
    const MockFactoryContract = await hre.ethers.getContractFactory("MockFactory");
    const mockFactory = await MockFactoryContract.deploy(owner.address);
    await mockFactory.waitForDeployment();
    
    return mockFactory;
  }

  async function deployDopamintNFT() {
    const [owner, creator, user1, user2, user3, user4, user5, user6] =
      await hre.ethers.getSigners();
    const users = [user1, user2, user3, user4, user5, user6];

    const INITIAL_PRICE = hre.ethers.parseEther("0.0003");
    const COLLECTION_ID = 1;
    const MODEL_ID = 1;

    // Deploy mock factory
    const mockFactory = await deployMockFactory();
    await mockFactory.setAIGenerationFee(MODEL_ID, hre.ethers.parseEther("0.000025"));

    // Deploy DopamintNFT without whitelist
    const DopamintNFT = await hre.ethers.getContractFactory("DopamintNFT");
    const whitelistConfig = {
      merkleRoot: hre.ethers.ZeroHash,
      startTime: 0,
      endTime: 0,
      maxPerWallet: 0,
      maxNFTForWhitelist: 0,
    };

    const nft = await DopamintNFT.deploy(
      INITIAL_PRICE,
      owner.address,
      COLLECTION_ID,
      MODEL_ID,
      await mockFactory.getAddress(),
      creator.address,
      "Dopamint NFT",
      "DNFT",
      "https://api.dopamint.io/metadata/",
      whitelistConfig
    );
    await nft.waitForDeployment();

    return { nft, mockFactory, owner, creator, user1, user2, users, INITIAL_PRICE, COLLECTION_ID, MODEL_ID };
  }

  async function deployDopamintNFTWithWhitelist() {
    const [owner, creator, user1, user2, user3, user4, user5, user6] =
      await hre.ethers.getSigners();
    const users = [user1, user2, user3, user4, user5, user6];

    const INITIAL_PRICE = hre.ethers.parseEther("0.0003");
    const COLLECTION_ID = 1;
    const MODEL_ID = 1;

    // Deploy mock factory
    const mockFactory = await deployMockFactory();
    await mockFactory.setAIGenerationFee(MODEL_ID, hre.ethers.parseEther("0.000025"));

    const whitelistConfig = {
      startTime: 0,
      endTime: Math.round(Date.now() / 1000) + 86400,
      maxPerWallet: 10,
      maxNFTForWhitelist: 300,
      collectionId: COLLECTION_ID,
    };

    // Create merkle tree for whitelist
    const treeData = users.map((user) => [
      whitelistConfig.collectionId,
      user.address,
      whitelistConfig.maxPerWallet,
      whitelistConfig.maxNFTForWhitelist,
      whitelistConfig.startTime,
      whitelistConfig.endTime,
    ]);

    const standardTree = StandardMerkleTree.of(
      treeData,
      ["uint256", "address", "uint256", "uint256", "uint256", "uint256"],
      { sortLeaves: true }
    );

    const proofs = {};
    users.forEach((user) => {
      proofs[user.address] = standardTree.getProof([
        whitelistConfig.collectionId,
        user.address,
        whitelistConfig.maxPerWallet,
        whitelistConfig.maxNFTForWhitelist,
        whitelistConfig.startTime,
        whitelistConfig.endTime,
      ]);
    });

    // Deploy DopamintNFT with whitelist
    const DopamintNFT = await hre.ethers.getContractFactory("DopamintNFT");
    const nft = await DopamintNFT.deploy(
      INITIAL_PRICE,
      owner.address,
      COLLECTION_ID,
      MODEL_ID,
      await mockFactory.getAddress(),
      creator.address,
      "Dopamint NFT",
      "DNFT",
      "https://api.dopamint.io/metadata/",
      {
        merkleRoot: standardTree.root,
        startTime: whitelistConfig.startTime,
        endTime: whitelistConfig.endTime,
        maxPerWallet: whitelistConfig.maxPerWallet,
        maxNFTForWhitelist: whitelistConfig.maxNFTForWhitelist,
      }
    );
    await nft.waitForDeployment();

    return { 
      nft, 
      mockFactory, 
      owner, 
      creator, 
      user1, 
      user2, 
      users, 
      INITIAL_PRICE, 
      COLLECTION_ID, 
      MODEL_ID,
      whitelistConfig,
      proofs,
      merkleTree: standardTree
    };
  }

  describe("Deployment", function () {
    it("Should deploy with correct initial values", async function () {
      const { nft, owner, creator, INITIAL_PRICE, COLLECTION_ID, MODEL_ID } = await loadFixture(deployDopamintNFT);

      expect(await nft.name()).to.equal("Dopamint NFT");
      expect(await nft.symbol()).to.equal("DNFT");
      expect(await nft.owner()).to.equal(owner.address);
      expect(await nft.creator()).to.equal(creator.address);
      expect(await nft.INITIAL_PRICE()).to.equal(INITIAL_PRICE);
      expect(await nft.collectionId()).to.equal(COLLECTION_ID);
      expect(await nft.modelId()).to.equal(MODEL_ID);
      expect(await nft.DOPAMINT_NFT_TYPE()).to.equal(1);
    });

    it("Should mint first NFT to creator", async function () {
      const { nft, creator } = await loadFixture(deployDopamintNFT);

      expect(await nft.totalSupply()).to.equal(1);
      expect(await nft.ownerOf(0)).to.equal(creator.address);
      expect(await nft.balanceOf(creator.address)).to.equal(1);
    });

    it("Should revert if factory address is zero", async function () {
      const [owner, creator] = await hre.ethers.getSigners();
      const DopamintNFT = await hre.ethers.getContractFactory("DopamintNFT");

      await expect(
        DopamintNFT.deploy(
          hre.ethers.parseEther("0.0003"),
          owner.address,
          1,
          1,
          hre.ethers.ZeroAddress,
          creator.address,
          "Test NFT",
          "TNFT",
          "https://api.test.io/",
          {
            merkleRoot: hre.ethers.ZeroHash,
            startTime: 0,
            endTime: 0,
            maxPerWallet: 0,
            maxNFTForWhitelist: 0,
          }
        )
      ).to.be.revertedWith("Invalid factory address");
    });

    it("Should revert if creator address is zero", async function () {
      const [owner] = await hre.ethers.getSigners();
      const mockFactory = await deployMockFactory();
      const DopamintNFT = await hre.ethers.getContractFactory("DopamintNFT");

      await expect(
        DopamintNFT.deploy(
          hre.ethers.parseEther("0.0003"),
          owner.address,
          1,
          1,
          await mockFactory.getAddress(),
          hre.ethers.ZeroAddress,
          "Test NFT",
          "TNFT",
          "https://api.test.io/",
          {
            merkleRoot: hre.ethers.ZeroHash,
            startTime: 0,
            endTime: 0,
            maxPerWallet: 0,
            maxNFTForWhitelist: 0,
          }
        )
      ).to.be.revertedWith("Invalid creator address");
    });
  });

  describe("Minting", function () {
    it("Should mint single NFT successfully", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = totalPrice + protocolFee + creatorFee;
      
      await expect(
        nft.connect(user1).mintNFT(user1.address, 1, [100], [], {
          value: totalCost,
        })
      ).to.emit(nft, "NFTMinted");

      expect(await nft.totalSupply()).to.equal(2);
      expect(await nft.balanceOf(user1.address)).to.equal(1);
      expect(await nft.ownerOf(1)).to.equal(user1.address);
    });

    it("Should mint multiple NFTs successfully", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      const quantity = 5;
      const generateIds = [100, 101, 102, 103, 104];
      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(quantity);
      const totalCost = totalPrice + protocolFee + creatorFee;

      await nft.connect(user1).mintNFT(user1.address, quantity, generateIds, [], {
        value: totalCost,
      });

      expect(await nft.totalSupply()).to.equal(6);
      expect(await nft.balanceOf(user1.address)).to.equal(quantity);
    });

    it("Should calculate correct mint costs with bonding curve", async function () {
      const { nft } = await loadFixture(deployDopamintNFT);

      // Check that price increases with supply
      const [price1] = await nft.getMintCost(2);
      const [price2] = await nft.getMintCost(10);
      const [price3] = await nft.getMintCost(100);

      expect(price2).to.be.gt(price1);
      expect(price3).to.be.gt(price2);
    });

    it("Should refund excess ETH", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = totalPrice + protocolFee + creatorFee;
      const excessAmount = hre.ethers.parseEther("1");
      const balanceBefore = await hre.ethers.provider.getBalance(user1.address);

      const tx = await nft.connect(user1).mintNFT(user1.address, 1, [100], [], {
        value: totalCost + excessAmount,
      });

      const receipt = await tx.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;
      const balanceAfter = await hre.ethers.provider.getBalance(user1.address);

      expect(balanceBefore - balanceAfter - gasUsed).to.equal(totalCost);
    });

    it("Should revert if minting to zero address", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = totalPrice + protocolFee + creatorFee;

      await expect(
        nft.connect(user1).mintNFT(hre.ethers.ZeroAddress, 1, [100], [], {
          value: totalCost,
        })
      ).to.be.revertedWith("Cannot mint to zero address");
    });

    it("Should revert if quantity is zero", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      await expect(
        nft.connect(user1).mintNFT(user1.address, 0, [], [], {
          value: 0,
        })
      ).to.be.revertedWith("Quantity must be greater than 0");
    });

    it("Should revert if generateIds length mismatch", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(2);
      const totalCost = totalPrice + protocolFee + creatorFee;

      await expect(
        nft.connect(user1).mintNFT(user1.address, 2, [100], [], {
          value: totalCost,
        })
      ).to.be.revertedWith("generateIds length mismatch");
    });

    it("Should revert if insufficient ETH sent", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = totalPrice + protocolFee + creatorFee;

      await expect(
        nft.connect(user1).mintNFT(user1.address, 1, [100], [], {
          value: totalCost - 1n,
        })
      ).to.be.revertedWith("Insufficient ETH sent");
    });

    it("Should revert if quantity exceeds 100", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      const generateIds = Array.from({ length: 101 }, (_, i) => i + 100);

      await expect(
        nft.connect(user1).mintNFT(user1.address, 101, generateIds, [], {
          value: hre.ethers.parseEther("10"),
        })
      ).to.be.revertedWith("Quantity too large");
    });
  });

  describe("Whitelist", function () {
    it("Should mint with valid whitelist proof", async function () {
      const { nft, user1, proofs } = await loadFixture(deployDopamintNFTWithWhitelist);

      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = totalPrice + protocolFee + creatorFee;

      await expect(
        nft.connect(user1).mintNFT(user1.address, 1, [100], proofs[user1.address], {
          value: totalCost,
        })
      ).to.not.be.reverted;

      expect(await nft.totalSupply()).to.equal(2);
    });

    it("Should revert with invalid whitelist proof", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFTWithWhitelist);

      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = totalPrice + protocolFee + creatorFee;

      await expect(
        nft.connect(user1).mintNFT(user1.address, 1, [100], [], {
          value: totalCost,
        })
      ).to.be.revertedWith("Not whitelisted");
    });

    it("Should enforce max per wallet during whitelist", async function () {
      const { nft, user1, proofs, whitelistConfig } = await loadFixture(deployDopamintNFTWithWhitelist);

      const quantity = whitelistConfig.maxPerWallet + 1;
      const generateIds = Array.from({ length: quantity }, (_, i) => i + 100);
      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(quantity);
      const totalCost = totalPrice + protocolFee + creatorFee;

      await expect(
        nft.connect(user1).mintNFT(user1.address, quantity, generateIds, proofs[user1.address], {
          value: totalCost,
        })
      ).to.be.revertedWith("Exceeds max per wallet");
    });
  });

  describe("Burning", function () {
    it("Should burn NFT and receive refund", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      // Mint first
      const [mintPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = mintPrice + protocolFee + creatorFee;
      await nft.connect(user1).mintNFT(user1.address, 1, [100], [], {
        value: totalCost,
      });

      const tokenId = 1;
      const balanceBefore = await hre.ethers.provider.getBalance(user1.address);

      // Burn
      const tx = await nft.connect(user1).burnNFT([tokenId]);
      const receipt = await tx.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;

      const balanceAfter = await hre.ethers.provider.getBalance(user1.address);

      expect(await nft.totalSupply()).to.equal(1);
      expect(balanceAfter).to.be.gt(balanceBefore - gasUsed);
    });

    it("Should revert if not token owner", async function () {
      const { nft, user1, user2 } = await loadFixture(deployDopamintNFT);

      // Mint to user1
      const [mintPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = mintPrice + protocolFee + creatorFee;
      await nft.connect(user1).mintNFT(user1.address, 1, [100], [], {
        value: totalCost,
      });

      const tokenId = 1;

      // Try to burn from user2
      await expect(
        nft.connect(user2).burnNFT([tokenId])
      ).to.be.revertedWith("Not token owner");
    });

    it("Should revert if burning during whitelist period", async function () {
      const { nft, user1, proofs } = await loadFixture(deployDopamintNFTWithWhitelist);

      // Mint during whitelist
      const [mintPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = mintPrice + protocolFee + creatorFee;
      await nft.connect(user1).mintNFT(user1.address, 1, [100], proofs[user1.address], {
        value: totalCost,
      });

      // Try to burn during whitelist period
      await expect(
        nft.connect(user1).burnNFT([1])
      ).to.be.revertedWith("Cannot burn during whitelist period");
    });
  });

  describe("Owner Functions", function () {
    it("Should allow owner to update fees", async function () {
      const { nft, owner } = await loadFixture(deployDopamintNFT);

      const newProtocolFee = 400;
      const newCreatorFee = 300;

      await expect(nft.connect(owner).updateFees(newProtocolFee, newCreatorFee))
        .to.emit(nft, "FeesUpdated")
        .withArgs(newProtocolFee, newCreatorFee);

      expect(await nft.protocolFee()).to.equal(newProtocolFee);
      expect(await nft.creatorFee()).to.equal(newCreatorFee);
    });

    it("Should revert if fees exceed maximum", async function () {
      const { nft, owner } = await loadFixture(deployDopamintNFT);

      await expect(
        nft.connect(owner).updateFees(1500, 600)
      ).to.be.revertedWith("Total fees too high");
    });

    it("Should allow owner to update creator", async function () {
      const { nft, owner, user1 } = await loadFixture(deployDopamintNFT);

      await nft.connect(owner).updateFeeRecipients(user1.address);

      expect(await nft.creator()).to.equal(user1.address);
    });

    it("Should allow owner to update base URI", async function () {
      const { nft, owner } = await loadFixture(deployDopamintNFT);

      const newURI = "https://new-api.dopamint.io/";
      await nft.connect(owner).setBaseURI(newURI);

      expect(await nft.baseURI()).to.equal(newURI);
    });

    it("Should revert if non-owner tries to update fees", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      await expect(
        nft.connect(user1).updateFees(400, 300)
      ).to.be.revertedWithCustomError(nft, "OwnableUnauthorizedAccount");
    });

    it("Should allow owner to update whitelist config", async function () {
      const { nft, owner } = await loadFixture(deployDopamintNFT);

      const newWlConfig = {
        merkleRoot: ethers.ZeroHash,
        startTime: 0,
        endTime: 0,
        maxNFTForWhitelist: 0,
        maxPerWallet: 0
      };

      await nft.connect(owner).updateWhitelist(newWlConfig);
      
      const wlConfig = await nft.wlConfig();
      expect(wlConfig.merkleRoot).to.equal(ethers.ZeroHash);
    });

    it("Should allow owner to update modelId", async function () {
      const { nft, owner } = await loadFixture(deployDopamintNFT);

      const newModelId = 999;
      await nft.connect(owner).updateModelId(newModelId);

      expect(await nft.modelId()).to.equal(newModelId);
    });

    it("Should revert if non-owner tries to update whitelist", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      const newWlConfig = {
        merkleRoot: ethers.ZeroHash,
        startTime: 0,
        endTime: 0,
        maxNFTForWhitelist: 0,
        maxPerWallet: 0
      };

      await expect(
        nft.connect(user1).updateWhitelist(newWlConfig)
      ).to.be.revertedWithCustomError(nft, "OwnableUnauthorizedAccount");
    });

    it("Should revert if non-owner tries to update modelId", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      await expect(
        nft.connect(user1).updateModelId(999)
      ).to.be.revertedWithCustomError(nft, "OwnableUnauthorizedAccount");
    });
  });

  describe("View Functions", function () {
    it("Should return correct pool info", async function () {
      const { nft } = await loadFixture(deployDopamintNFT);

      const [balance, supply, mintPrice, burnRefund] = await nft.getPoolInfo();

      expect(supply).to.equal(1);
      expect(mintPrice).to.be.gt(0);
      expect(balance).to.equal(0);
    });

    it("Should return correct fee info", async function () {
      const { nft } = await loadFixture(deployDopamintNFT);

      const [protocolFee, creatorFee] = await nft.getFeeInfo();

      expect(protocolFee).to.equal(350);
      expect(creatorFee).to.equal(250);
    });

    it("Should estimate cost for multiple NFTs", async function () {
      const { nft } = await loadFixture(deployDopamintNFT);

      const [totalPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(5);

      expect(totalPrice).to.be.gt(0);
      expect(protocolFee).to.be.gt(0);
      expect(creatorFee).to.be.gt(0);
    });
  });

  describe("Transfer", function () {
    it("Should allow normal transfers", async function () {
      const { nft, user1, user2 } = await loadFixture(deployDopamintNFT);

      // Mint first
      const [mintPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = mintPrice + protocolFee + creatorFee;
      await nft.connect(user1).mintNFT(user1.address, 1, [100], [], {
        value: totalCost,
      });

      const tokenId = 1;
      await nft.connect(user1).transferFrom(user1.address, user2.address, tokenId);

      expect(await nft.ownerOf(tokenId)).to.equal(user2.address);
    });
  });

  describe("ERC721 Compliance", function () {
    it("Should return correct token URI", async function () {
      const { nft, creator } = await loadFixture(deployDopamintNFT);

      const tokenURI = await nft.tokenURI(0);
      expect(tokenURI).to.equal("https://api.dopamint.io/metadata/0");
    });

    it("Should support ERC721 interface", async function () {
      const { nft } = await loadFixture(deployDopamintNFT);

      const ERC721_INTERFACE_ID = "0x80ac58cd";
      expect(await nft.supportsInterface(ERC721_INTERFACE_ID)).to.be.true;
    });
  });

  describe("Additional View Functions Coverage", function () {
    it("Should return correct getMintCostCurrent for next mint", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      // Get cost using getMintCostCurrent (backward compatibility function)
      const [price1, protocolFee1, creatorFee1] = await nft.getMintCostCurrent();
      
      // Get cost using getMintCost with totalSupply + 1
      const totalSupply = await nft.totalSupply();
      const [price2, protocolFee2, creatorFee2] = await nft.getMintCost(totalSupply + 1n);

      // Both should return the same values
      expect(price1).to.equal(price2);
      expect(protocolFee1).to.equal(protocolFee2);
      expect(creatorFee1).to.equal(creatorFee2);
    });

    it("Should calculate estimateRefundBurnNFT correctly", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      // Mint additional NFTs
      const [mintPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(3);
      const totalCost = mintPrice + protocolFee + creatorFee;
      await nft.connect(user1).mintNFT(user1.address, 3, [100, 101, 102], [], {
        value: totalCost,
      });

      // Estimate refund for burning tokens
      const tokenIds = [1, 2];
      const [totalRefund, totalProtocolFee, totalCreatorFee] = 
        await nft.estimateRefundBurnNFT(tokenIds);

      expect(totalRefund).to.be.gt(0);
      expect(totalProtocolFee).to.be.gte(0);
      expect(totalCreatorFee).to.be.gte(0);
    });

    it("Should revert estimateRefundBurnNFT with no tokens", async function () {
      const { nft } = await loadFixture(deployDopamintNFT);

      await expect(nft.estimateRefundBurnNFT([])).to.be.revertedWith("No tokens to burn");
    });

    it("Should revert estimateRefundBurnNFT with insufficient supply", async function () {
      const { nft } = await loadFixture(deployDopamintNFT);

      // Try to estimate burning more tokens than exist
      const tokenIds = [0, 1, 2, 3, 4]; // Only 1 token exists (minted in constructor)
      await expect(nft.estimateRefundBurnNFT(tokenIds)).to.be.revertedWith("Insufficient NFTs to burn");
    });

    it("Should return correct getPoolInfo with supply > 1", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      // Mint additional NFT to ensure supply > 1
      const [mintPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = mintPrice + protocolFee + creatorFee;
      await nft.connect(user1).mintNFT(user1.address, 1, [100], [], {
        value: totalCost,
      });

      const [balance, supply, nextMintPrice, burnRefund] = await nft.getPoolInfo();
      
      expect(supply).to.equal(2);
      expect(burnRefund).to.be.gt(0); // Should have burn refund when supply > 1
    });

    it("Should return zero burnRefund in getPoolInfo when supply = 1", async function () {
      const { nft } = await loadFixture(deployDopamintNFT);

      const [balance, supply, mintPrice, burnRefund] = await nft.getPoolInfo();
      
      expect(supply).to.equal(1);
      expect(burnRefund).to.equal(0); // No burn refund when supply = 1
    });

    it("Should return correct getBurnRefundCurrent for current supply", async function () {
      const { nft, user1 } = await loadFixture(deployDopamintNFT);

      // Mint additional NFT to ensure supply > 1
      const [mintPrice, protocolFee, creatorFee] = await nft.estimateCostMintNFT(1);
      const totalCost = mintPrice + protocolFee + creatorFee;
      await nft.connect(user1).mintNFT(user1.address, 1, [100], [], {
        value: totalCost,
      });

      // Get burn refund using getBurnRefundCurrent
      const [refund1, protocolFee1, creatorFee1] = await nft.getBurnRefundCurrent();
      
      // Get burn refund using getBurnRefund with totalSupply - 1
      const totalSupply = await nft.totalSupply();
      const [refund2, protocolFee2, creatorFee2] = await nft.getBurnRefund(totalSupply - 1n);

      // Both should return the same values
      expect(refund1).to.equal(refund2);
      expect(protocolFee1).to.equal(protocolFee2);
      expect(creatorFee1).to.equal(creatorFee2);
    });

    it("Should return zero for getBurnRefundCurrent when supply <= 1", async function () {
      const { nft } = await loadFixture(deployDopamintNFT);

      const [refund, protocolFee, creatorFee] = await nft.getBurnRefundCurrent();
      
      expect(refund).to.equal(0);
      expect(protocolFee).to.equal(0);
      expect(creatorFee).to.equal(0);
    });
  });
});
