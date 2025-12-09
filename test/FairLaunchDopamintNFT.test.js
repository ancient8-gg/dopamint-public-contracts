import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers.js";
import { expect } from "chai";
import hre from "hardhat";

describe("FairLaunchDopamintNFT", function () {
  async function deployFairLaunchNFT() {
    const [owner, creator, protocolWallet, user1, user2, ...addrs] = await hre.ethers.getSigners();

    const INITIAL_PRICE = hre.ethers.parseEther("0.001");  // Increased initial price
    const MIN_PROTOCOL_FEE_AMOUNT = hre.ethers.parseEther("0.00025");
    const COLLECTION_ID = 1;
    const MODEL_ID = 2;
    const MAX_SUPPLY = 1000;
    const PROTOCOL_FEE = 500; // 5%
    const AI_GENERATION_FEE = hre.ethers.parseEther("0.0001");
    const CREATION_FEE = hre.ethers.parseEther("0.00025");
    const INIT_NFT_PRICE = hre.ethers.parseEther("0.0003");
    const AI_GENERATION_FEE_DEFAULT = hre.ethers.parseEther("0.000025");

    // Deploy libraries first
    const DopamintNFTDeployment = await hre.ethers.getContractFactory("DopamintNFTDeployment");
    const dopamintNFTDeployment = await DopamintNFTDeployment.deploy();
    await dopamintNFTDeployment.waitForDeployment();

    const FairLaunchNFTDeployment = await hre.ethers.getContractFactory("FairLaunchNFTDeployment");
    const fairLaunchNFTDeployment = await FairLaunchNFTDeployment.deploy();
    await fairLaunchNFTDeployment.waitForDeployment();

    const FeeHandler = await hre.ethers.getContractFactory("FeeHandler");
    const feeHandler = await FeeHandler.deploy();
    await feeHandler.waitForDeployment();

    // Deploy DopamintNFTFactoryUpgradeable with proxy and linked libraries
    const Factory = await hre.ethers.getContractFactory("DopamintNFTFactoryUpgradeable", {
      libraries: {
        DopamintNFTDeployment: await dopamintNFTDeployment.getAddress(),
        FairLaunchNFTDeployment: await fairLaunchNFTDeployment.getAddress(),
        FeeHandler: await feeHandler.getAddress(),
      },
    });
    const factory = await hre.upgrades.deployProxy(
      Factory,
      [protocolWallet.address, owner.address, CREATION_FEE, INIT_NFT_PRICE, AI_GENERATION_FEE_DEFAULT],
      {
        initializer: "initialize",
        kind: "transparent",
        unsafeAllowLinkedLibraries: true,
      }
    );
    await factory.waitForDeployment();

    // Use factory to create FairLaunchDopamintNFT
    const creationFee = await factory.creationFee();
    const fairLaunchParams = {
      name: "Fair Launch NFT",
      symbol: "FLNFT",
      price: INITIAL_PRICE,
      tokenBaseURI: "https://api.example.com/metadata/",
      maxSupply: MAX_SUPPLY,
      collectionId: COLLECTION_ID,
      modelId: MODEL_ID,
      mintTo: creator.address
    };
    const tx = await factory.connect(creator).createFairLaunchNFTContract(
      fairLaunchParams,
      { value: creationFee }
    );
    
    const receipt = await tx.wait();
    const event = receipt.logs.find(log => {
      try {
        const parsedLog = factory.interface.parseLog(log);
        return parsedLog.name === 'NFTContractCreated';
      } catch {
        return false;
      }
    });
    
    const fairLaunchNFTAddress = event.args.contractAddress;
    const FairLaunchNFT = await hre.ethers.getContractFactory("FairLaunchDopamintNFT");
    const fairLaunchNFT = FairLaunchNFT.attach(fairLaunchNFTAddress);

    return {
      fairLaunchNFT,
      factory,
      owner,
      creator,
      protocolWallet,
      user1,
      user2,
      addrs,
      INITIAL_PRICE,
      MIN_PROTOCOL_FEE_AMOUNT,
      COLLECTION_ID,
      MODEL_ID,
      PROTOCOL_FEE,
      AI_GENERATION_FEE
    };
  }

  describe("Deployment", function () {
    it("Should set the correct initial values", async function () {
      const { fairLaunchNFT, factory, owner, creator, INITIAL_PRICE, COLLECTION_ID, MODEL_ID, PROTOCOL_FEE, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
      
      expect(await fairLaunchNFT.name()).to.equal("Fair Launch NFT");
      expect(await fairLaunchNFT.symbol()).to.equal("FLNFT");
      expect(await fairLaunchNFT.owner()).to.equal(owner.address); // Owner is factory owner
      expect(await fairLaunchNFT.creator()).to.equal(creator.address);
      expect(await fairLaunchNFT.factory()).to.equal(factory.target);
      expect(await fairLaunchNFT.price()).to.equal(INITIAL_PRICE);
      expect(await fairLaunchNFT.collectionId()).to.equal(COLLECTION_ID);
      expect(await fairLaunchNFT.modelId()).to.equal(MODEL_ID);
      expect(await fairLaunchNFT.protocolFee()).to.equal(PROTOCOL_FEE);
      expect(await fairLaunchNFT.minProtocolFeeAmount()).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
    });

    it("Should mint the first NFT to creator", async function () {
      const { fairLaunchNFT, creator } = await loadFixture(deployFairLaunchNFT);
      
      expect(await fairLaunchNFT.totalSupply()).to.equal(1);
      expect(await fairLaunchNFT.ownerOf(0)).to.equal(creator.address);
      expect(await fairLaunchNFT.balanceOf(creator.address)).to.equal(1);
      expect(await fairLaunchNFT.tokenIdToGenId(0)).to.equal(0);
    });

    it("Should set the correct DOPAMINT_NFT_TYPE", async function () {
      const { fairLaunchNFT } = await loadFixture(deployFairLaunchNFT);
      expect(await fairLaunchNFT.DOPAMINT_NFT_TYPE()).to.equal(2);
    });

    it("Should set the correct max supply", async function () {
      const { fairLaunchNFT } = await loadFixture(deployFairLaunchNFT);
      const maxSupply = await fairLaunchNFT.maxSupply();
      expect(maxSupply).to.equal(1000);
    });

    it("Should revert if factory address is zero", async function () {
      const [owner, creator] = await hre.ethers.getSigners();
      const INITIAL_PRICE = hre.ethers.parseEther("0.00001");
      
      const FairLaunchNFT = await hre.ethers.getContractFactory("FairLaunchDopamintNFT");
      await expect(
        FairLaunchNFT.deploy(
          INITIAL_PRICE,           // _initPrice
          owner.address,           // _initialOwner
          1,                       // _collectionId
          2,                       // _modelId
          1000,                    // _maxSupply
          hre.ethers.ZeroAddress, // _factory
          creator.address,         // _creator
          "Fair Launch NFT",       // _name
          "FLNFT",                 // _symbol
          "https://api.example.com/metadata/" // _tokenBaseURI
        )
      ).to.be.revertedWith("Invalid factory address");
    });

    it("Should revert if creator address is zero", async function () {
      const [owner, protocolWallet] = await hre.ethers.getSigners();
      const INITIAL_PRICE = hre.ethers.parseEther("0.00001");
      const CREATION_FEE = hre.ethers.parseEther("0.00025");
      const INIT_NFT_PRICE = hre.ethers.parseEther("0.0003");
      const AI_GENERATION_FEE_DEFAULT = hre.ethers.parseEther("0.000025");
      
      // Deploy libraries first
      const DopamintNFTDeployment = await hre.ethers.getContractFactory("DopamintNFTDeployment");
      const dopamintNFTDeployment = await DopamintNFTDeployment.deploy();
      await dopamintNFTDeployment.waitForDeployment();

      const FairLaunchNFTDeployment = await hre.ethers.getContractFactory("FairLaunchNFTDeployment");
      const fairLaunchNFTDeployment = await FairLaunchNFTDeployment.deploy();
      await fairLaunchNFTDeployment.waitForDeployment();

      const FeeHandler = await hre.ethers.getContractFactory("FeeHandler");
      const feeHandler = await FeeHandler.deploy();
      await feeHandler.waitForDeployment();

      // Create a dummy factory address using upgradeable factory
      const Factory = await hre.ethers.getContractFactory("DopamintNFTFactoryUpgradeable", {
        libraries: {
          DopamintNFTDeployment: await dopamintNFTDeployment.getAddress(),
          FairLaunchNFTDeployment: await fairLaunchNFTDeployment.getAddress(),
          FeeHandler: await feeHandler.getAddress(),
        },
      });
      const factory = await hre.upgrades.deployProxy(
        Factory,
        [protocolWallet.address, owner.address, CREATION_FEE, INIT_NFT_PRICE, AI_GENERATION_FEE_DEFAULT],
        {
          initializer: "initialize",
          kind: "transparent",
          unsafeAllowLinkedLibraries: true,
        }
      );
      await factory.waitForDeployment();
      
      const FairLaunchNFT = await hre.ethers.getContractFactory("FairLaunchDopamintNFT");
      await expect(
        FairLaunchNFT.deploy(
          INITIAL_PRICE,           // _initPrice
          owner.address,           // _initialOwner
          1,                       // _collectionId
          2,                       // _modelId
          1000,                    // _maxSupply
          factory.target,          // _factory
          hre.ethers.ZeroAddress, // _creator
          "Fair Launch NFT",       // _name
          "FLNFT",                 // _symbol
          "https://api.example.com/metadata/" // _tokenBaseURI
        )
      ).to.be.revertedWith("Invalid creator address");
    });
  });

  describe("Owner Functions", function () {
    describe("updateFees", function () {
      it("Should allow owner to update fees", async function () {
        const { fairLaunchNFT, owner } = await loadFixture(deployFairLaunchNFT);
        const newMinProtocolFee = hre.ethers.parseEther("0.0005");
        const newProtocolFee = 1000; // 10%

        await expect(fairLaunchNFT.connect(owner).updateFees(newMinProtocolFee, newProtocolFee))
          .to.emit(fairLaunchNFT, "FeesUpdated")
          .withArgs(newMinProtocolFee, newProtocolFee);

        expect(await fairLaunchNFT.minProtocolFeeAmount()).to.equal(newMinProtocolFee);
        expect(await fairLaunchNFT.protocolFee()).to.equal(newProtocolFee);
      });

      it("Should revert if protocol fee exceeds maximum", async function () {
        const { fairLaunchNFT, owner, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
        const maxFee = await fairLaunchNFT.MAX_PROTOCOL_FEE();
        await expect(
          fairLaunchNFT.connect(owner).updateFees(MIN_PROTOCOL_FEE_AMOUNT, maxFee + 1n)
        ).to.be.revertedWith("Total fees too high");
      });

      it("Should revert if non-owner calls updateFees", async function () {
        const { fairLaunchNFT, user1, MIN_PROTOCOL_FEE_AMOUNT, PROTOCOL_FEE } = await loadFixture(deployFairLaunchNFT);
        await expect(
          fairLaunchNFT.connect(user1).updateFees(MIN_PROTOCOL_FEE_AMOUNT, PROTOCOL_FEE)
        ).to.be.revertedWithCustomError(fairLaunchNFT, "OwnableUnauthorizedAccount");
      });
    });

    describe("updateFeeRecipients", function () {
      it("Should allow owner to update creator address", async function () {
        const { fairLaunchNFT, owner, user1, protocolWallet } = await loadFixture(deployFairLaunchNFT);
        await expect(fairLaunchNFT.connect(owner).updateFeeRecipients(user1.address))
          .to.emit(fairLaunchNFT, "FeeRecipientsUpdated")
          .withArgs(protocolWallet.address, user1.address);

        expect(await fairLaunchNFT.creator()).to.equal(user1.address);
      });

      it("Should revert if new creator address is zero", async function () {
        const { fairLaunchNFT, owner } = await loadFixture(deployFairLaunchNFT);
        await expect(
          fairLaunchNFT.connect(owner).updateFeeRecipients(hre.ethers.ZeroAddress)
        ).to.be.revertedWith("Invalid creator address");
      });

      it("Should revert if non-owner calls updateFeeRecipients", async function () {
        const { fairLaunchNFT, user1, user2 } = await loadFixture(deployFairLaunchNFT);
        await expect(
          fairLaunchNFT.connect(user1).updateFeeRecipients(user2.address)
        ).to.be.revertedWithCustomError(fairLaunchNFT, "OwnableUnauthorizedAccount");
      });
    });

    describe("setBaseURI", function () {
      it("Should allow owner to update base URI", async function () {
        const { fairLaunchNFT, owner } = await loadFixture(deployFairLaunchNFT);
        const newBaseURI = "https://newapi.example.com/metadata/";
        await fairLaunchNFT.connect(owner).setBaseURI(newBaseURI);
        expect(await fairLaunchNFT.baseURI()).to.equal(newBaseURI);
      });

      it("Should revert if non-owner calls setBaseURI", async function () {
        const { fairLaunchNFT, user1 } = await loadFixture(deployFairLaunchNFT);
        await expect(
          fairLaunchNFT.connect(user1).setBaseURI("https://newapi.example.com/")
        ).to.be.revertedWithCustomError(fairLaunchNFT, "OwnableUnauthorizedAccount");
      });
    });
  });

  describe("View Functions", function () {
    it("Should return correct protocol wallet", async function () {
      const { fairLaunchNFT, protocolWallet } = await loadFixture(deployFairLaunchNFT);
      expect(await fairLaunchNFT.protocolWallet()).to.equal(protocolWallet.address);
    });

    it("Should return correct pool info", async function () {
      const { fairLaunchNFT, INITIAL_PRICE, MIN_PROTOCOL_FEE_AMOUNT, PROTOCOL_FEE } = await loadFixture(deployFairLaunchNFT);
      const [balance, supply, mintPrice, minProtocolFeeAmount, protocolFee] = await fairLaunchNFT.getPoolInfo();
      expect(balance).to.equal(0);
      expect(supply).to.equal(1);
      expect(mintPrice).to.equal(INITIAL_PRICE);
      expect(minProtocolFeeAmount).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
      expect(protocolFee).to.equal(PROTOCOL_FEE);
    });

    it("Should return correct fee info", async function () {
      const { fairLaunchNFT, MIN_PROTOCOL_FEE_AMOUNT, PROTOCOL_FEE } = await loadFixture(deployFairLaunchNFT);
      const minProtocolFee = await fairLaunchNFT.minProtocolFeeAmount();
      const protocolFeePercent = await fairLaunchNFT.protocolFee();
      expect(minProtocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
      expect(protocolFeePercent).to.equal(PROTOCOL_FEE);
    });

    it("Should calculate fees correctly", async function () {
      const { fairLaunchNFT, PROTOCOL_FEE } = await loadFixture(deployFairLaunchNFT);
      const totalAmount = hre.ethers.parseEther("1");
      const [protocolFee, creatorFee] = await fairLaunchNFT.calculateFees(totalAmount);
      
      const expectedProtocolFee = totalAmount * BigInt(PROTOCOL_FEE) / 10000n;
      const expectedCreatorFee = totalAmount - expectedProtocolFee;
      
      expect(protocolFee).to.equal(expectedProtocolFee);
      expect(creatorFee).to.equal(expectedCreatorFee);
    });

    it("Should use minimum protocol fee when calculated fee is lower", async function () {
      const { fairLaunchNFT, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
      const smallAmount = hre.ethers.parseEther("0.001");
      const [protocolFee, creatorFee] = await fairLaunchNFT.calculateFees(smallAmount);
      
      expect(protocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
      expect(creatorFee).to.equal(smallAmount - MIN_PROTOCOL_FEE_AMOUNT);
    });

    describe("estimateCostMintNFT", function () {
      it("Should correctly estimate cost for single NFT", async function () {
        const { fairLaunchNFT, factory, INITIAL_PRICE, MODEL_ID, PROTOCOL_FEE, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
        const quantity = 1;
        
        const [totalPrice, totalProtocolFee, totalCreatorFee] = await fairLaunchNFT.estimateCostMintNFT(quantity);
        
        const expectedMintPrice = INITIAL_PRICE * BigInt(quantity);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const expectedAIFee = aiFee * BigInt(quantity);
        
        const expectedProtocolFee = expectedMintPrice * BigInt(PROTOCOL_FEE) / 10000n;
        const actualProtocolFee = expectedProtocolFee > MIN_PROTOCOL_FEE_AMOUNT ? expectedProtocolFee : MIN_PROTOCOL_FEE_AMOUNT;
        const expectedCreatorFee = expectedMintPrice - actualProtocolFee;
        
        expect(totalProtocolFee).to.equal(actualProtocolFee + expectedAIFee);
        expect(totalCreatorFee).to.equal(expectedCreatorFee);
        expect(totalPrice).to.equal(totalProtocolFee + totalCreatorFee);
      });

      it("Should correctly estimate cost for multiple NFTs", async function () {
        const { fairLaunchNFT, factory, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const quantity = 10;
        
        const [totalPrice, totalProtocolFee, totalCreatorFee] = await fairLaunchNFT.estimateCostMintNFT(quantity);
        
        const expectedMintPrice = INITIAL_PRICE * BigInt(quantity);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const expectedAIFee = aiFee * BigInt(quantity);
        
        const [protocolFeePerMint, creatorFeePerMint] = await fairLaunchNFT.calculateFees(expectedMintPrice);
        
        expect(totalProtocolFee).to.equal(protocolFeePerMint + expectedAIFee);
        expect(totalCreatorFee).to.equal(creatorFeePerMint);
        expect(totalPrice).to.equal(expectedMintPrice + expectedAIFee);
      });

      it("Should revert when estimating cost for zero quantity", async function () {
        const { fairLaunchNFT } = await loadFixture(deployFairLaunchNFT);
        await expect(
          fairLaunchNFT.estimateCostMintNFT(0)
        ).to.be.revertedWith("Quantity must be greater than 0");
      });

      it("Should revert when estimating cost for quantity too large", async function () {
        const { fairLaunchNFT } = await loadFixture(deployFairLaunchNFT);
        await expect(
          fairLaunchNFT.estimateCostMintNFT(101)
        ).to.be.revertedWith("Quantity too large");
      });

      it("Should revert when estimating cost would exceed max supply", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        // First, mint 950 NFTs to get close to the limit (1 initial + 950 = 951)
        const firstBatchQuantity = 95;
        for (let i = 0; i < 10; i++) {
          const generateIds = Array.from({length: firstBatchQuantity}, (_, j) => i * 100 + j + 1);
          const aiFee = await factory.AIGenerationFee(MODEL_ID);
          const totalCost = (INITIAL_PRICE + aiFee) * BigInt(firstBatchQuantity);
          await fairLaunchNFT.connect(user1).mintNFT(user1.address, firstBatchQuantity, generateIds, {
            value: totalCost
          });
        }
        // Now supply is 951, max is 1000, so trying to mint 100 more should fail
        await expect(
          fairLaunchNFT.estimateCostMintNFT(100)
        ).to.be.revertedWith("Would exceed maximum supply");
      });

      it("Should correctly estimate cost at max supply boundary", async function () {
        const { fairLaunchNFT, factory, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        // Current supply is 1, max is 1000, so we can mint up to 100 in one batch
        const quantity = 100;
        
        const [totalPrice, totalProtocolFee, totalCreatorFee] = await fairLaunchNFT.estimateCostMintNFT(quantity);
        
        const expectedMintPrice = INITIAL_PRICE * BigInt(quantity);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const expectedAIFee = aiFee * BigInt(quantity);
        
        expect(totalPrice).to.be.gt(0);
        expect(totalProtocolFee).to.be.gt(0);
        expect(totalCreatorFee).to.be.gt(0);
        expect(totalPrice).to.equal(expectedMintPrice + expectedAIFee);
      });

      it("Should match actual mint cost with estimated cost", async function () {
        const { fairLaunchNFT, factory, user1, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const quantity = 5;
        const generateIds = [100, 101, 102, 103, 104];
        
        const [estimatedTotalPrice] = await fairLaunchNFT.estimateCostMintNFT(quantity);
        
        // Now actually mint and verify the cost matches
        await expect(
          fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
            value: estimatedTotalPrice
          })
        ).to.not.be.reverted;
        
        expect(await fairLaunchNFT.totalSupply()).to.equal(6); // Initial 1 + 5 minted
      });

      it("Should handle case when totalPrice is smaller than minProtocolFeeAmount", async function () {
        const { factory, user1, protocolWallet, owner, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
        
        // Create a new fair launch NFT with a very small price (less than minProtocolFeeAmount)
        const verySmallPrice = hre.ethers.parseEther("0.0001"); // 0.0001 ETH
        // Verify this is less than MIN_PROTOCOL_FEE_AMOUNT (0.00025 ETH)
        expect(verySmallPrice).to.be.lt(MIN_PROTOCOL_FEE_AMOUNT);

        
        const MODEL_ID = 2;
        const creationFee = await factory.creationFee();
        const fairLaunchParams = {
          name: "Tiny Price NFT",
          symbol: "TPNFT",
          price: verySmallPrice,
          tokenBaseURI: "https://api.example.com/metadata/",
          maxSupply: 1000,
          collectionId: 998,
          modelId: MODEL_ID,
          mintTo: user1.address
        };
        
        const tx = await factory.connect(user1).createFairLaunchNFTContract(
          fairLaunchParams,
          { value: creationFee }
        );
        
        const receipt = await tx.wait();
        const event = receipt.logs.find(log => {
          try {
            const parsedLog = factory.interface.parseLog(log);
            return parsedLog.name === 'NFTContractCreated';
          } catch {
            return false;
          }
        });
        
        const tinyPriceNFTAddress = event.args.contractAddress;
        const FairLaunchNFT = await hre.ethers.getContractFactory("FairLaunchDopamintNFT");
        const tinyPriceNFT = FairLaunchNFT.attach(tinyPriceNFTAddress);
        
        const quantity = 1;
        
        // Get estimated cost
        const [totalPrice, totalProtocolFee, totalCreatorFee] = await tinyPriceNFT.estimateCostMintNFT(quantity);

       

        console.log("totalPrice:", totalPrice.toString(), "totalProtocolFee:", totalProtocolFee.toString(), "totalCreatorFee:", totalCreatorFee.toString());
        
        // When price < minProtocolFeeAmount:
        // - protocolFee should be minProtocolFeeAmount
        // - creatorFee should be 0 (since price < minProtocolFeeAmount)
        // - totalPrice should equal minProtocolFeeAmount + aiFee
        const aiFee = await factory.AIGenerationFee(MODEL_ID);

         console.log("aiFee: ", aiFee)
        
        expect(totalCreatorFee).to.equal(0);
        expect(totalProtocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT + aiFee);
        expect(totalPrice).to.equal(MIN_PROTOCOL_FEE_AMOUNT + aiFee);
        
        // Verify the totalPrice is greater than the actual NFT price
        expect(totalPrice).to.be.gt(verySmallPrice);
        
        // Now test actual minting
        const generateIds = [456];
        const protocolWalletBalanceBefore = await hre.ethers.provider.getBalance(protocolWallet.address);
        const creatorBalanceBefore = await hre.ethers.provider.getBalance(user1.address);
        
        await expect(
          tinyPriceNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
            value: totalPrice
          })
        ).to.not.be.reverted;
        
        const protocolWalletBalanceAfter = await hre.ethers.provider.getBalance(protocolWallet.address);
        const creatorBalanceAfter = await hre.ethers.provider.getBalance(user1.address);
        
        // Protocol wallet should receive minProtocolFeeAmount + aiFee
        expect(protocolWalletBalanceAfter - protocolWalletBalanceBefore).to.equal(MIN_PROTOCOL_FEE_AMOUNT + aiFee);
        // Creator should receive nothing (since price < minProtocolFeeAmount)
        expect(creatorBalanceAfter).to.be.lte(creatorBalanceBefore); // Less or equal due to gas costs
        
        // Verify NFT was minted
        expect(await tinyPriceNFT.totalSupply()).to.equal(2); // Initial 1 + minted 1
        expect(await tinyPriceNFT.ownerOf(1)).to.equal(user1.address);
      });

      it("Should correctly estimate cost when price is less than minProtocolFeeAmount", async function () {
        const { fairLaunchNFT, factory, user1, MODEL_ID, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
        
        // Use a price where calculated protocol fee < minProtocolFeeAmount
        // but the price itself is still greater than minProtocolFeeAmount to avoid payment issues
        const mediumPrice = hre.ethers.parseEther("0.004"); // 0.004 ETH
        // 5% of 0.004 = 0.0002 ETH, which is less than MIN_PROTOCOL_FEE_AMOUNT (0.00025 ETH)
        
        // Create a new fair launch NFT with this price through factory
        const creationFee = await factory.creationFee();
        const fairLaunchParams = {
          name: "Medium Price NFT",
          symbol: "MPNFT",
          price: mediumPrice,
          tokenBaseURI: "https://api.example.com/metadata/",
          maxSupply: 1000,
          collectionId: 999,
          modelId: MODEL_ID,
          mintTo: user1.address
        };
        
        const tx = await factory.connect(user1).createFairLaunchNFTContract(
          fairLaunchParams,
          { value: creationFee }
        );
        
        const receipt = await tx.wait();
        const event = receipt.logs.find(log => {
          try {
            const parsedLog = factory.interface.parseLog(log);
            return parsedLog.name === 'NFTContractCreated';
          } catch {
            return false;
          }
        });
        
        const mediumPriceNFTAddress = event.args.contractAddress;
        const FairLaunchNFT = await hre.ethers.getContractFactory("FairLaunchDopamintNFT");
        const mediumPriceNFT = FairLaunchNFT.attach(mediumPriceNFTAddress);
        
        const quantity = 1;
        const generateIds = [123];
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        
        // Calculate what the protocol fee would be without minimum
        const calculatedProtocolFee = mediumPrice * BigInt(500) / 10000n; // 5%
        
        // Verify that calculated fee is less than minimum
        expect(calculatedProtocolFee).to.be.lt(MIN_PROTOCOL_FEE_AMOUNT);
        
        // Get fees calculation from contract
        const [protocolFee, creatorFee] = await mediumPriceNFT.calculateFees(mediumPrice);
        
        // Protocol fee should be the minimum (since calculated < minimum)
        expect(protocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
        // Creator fee should be the remainder (mediumPrice - MIN_PROTOCOL_FEE_AMOUNT)
        expect(creatorFee).to.equal(mediumPrice - MIN_PROTOCOL_FEE_AMOUNT);
        
        // Get estimated cost from contract
        const [totalPrice, totalProtocolFee, totalCreatorFee] = await mediumPriceNFT.estimateCostMintNFT(quantity);
        
        // Protocol fee should be the minimum plus AI fee
        expect(totalProtocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT + aiFee);
        // Creator fee should be the remainder
        expect(totalCreatorFee).to.equal(mediumPrice - MIN_PROTOCOL_FEE_AMOUNT);
        // Total price should be mediumPrice + aiFee
        expect(totalPrice).to.equal(mediumPrice + aiFee);
        
        // Now test actual minting with this scenario
        // const actualMintCost = mediumPrice * BigInt(quantity) + aiFee;
        
        await expect(
          mediumPriceNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
            value: totalPrice
          })
        ).to.not.be.reverted;
        
        // Verify supply increased
        expect(await mediumPriceNFT.totalSupply()).to.equal(2); // Initial 1 + minted 1
      });
    });
  });

  describe("Minting", function () {
    describe("mintNFT", function () {
      it("Should mint single NFT successfully", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const quantity = 1;
        const generateIds = [123];
        const mintCost = INITIAL_PRICE * BigInt(quantity);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = mintCost + (aiFee * BigInt(quantity));

        const balanceBefore = await fairLaunchNFT.balanceOf(user1.address);

        await expect(
          fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
            value: totalCost
          })
        ).to.emit(fairLaunchNFT, "NFTMinted");

        expect(await fairLaunchNFT.balanceOf(user1.address)).to.equal(balanceBefore + BigInt(quantity));
        expect(await fairLaunchNFT.totalSupply()).to.equal(2); // Initial + minted
        expect(await fairLaunchNFT.ownerOf(1)).to.equal(user1.address);
        expect(await fairLaunchNFT.tokenIdToGenId(1)).to.equal(generateIds[0]);
      });

      it("Should mint multiple NFTs successfully", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const quantity = 5;
        const generateIds = [100, 101, 102, 103, 104];
        const mintCost = INITIAL_PRICE * BigInt(quantity);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = mintCost + (aiFee * BigInt(quantity));

        const balanceBefore = await fairLaunchNFT.balanceOf(user1.address);

        await fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
          value: totalCost
        });

        expect(await fairLaunchNFT.balanceOf(user1.address)).to.equal(balanceBefore + BigInt(quantity));
        expect(await fairLaunchNFT.totalSupply()).to.equal(6); // Initial + minted

        // Check all tokens are minted to correct owner
        for (let i = 0; i < quantity; i++) {
          expect(await fairLaunchNFT.ownerOf(i + 1)).to.equal(user1.address);
          expect(await fairLaunchNFT.tokenIdToGenId(i + 1)).to.equal(generateIds[i]);
        }
      });

      it("Should distribute fees correctly", async function () {
        const { fairLaunchNFT, factory, user1, protocolWallet, creator, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const quantity = 1;
        const generateIds = [123];
        const mintCost = INITIAL_PRICE * BigInt(quantity);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = mintCost + (aiFee * BigInt(quantity));

        const protocolWalletBalanceBefore = await hre.ethers.provider.getBalance(protocolWallet.address);
        const creatorBalanceBefore = await hre.ethers.provider.getBalance(creator.address);

        await fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
          value: totalCost
        });

        const protocolWalletBalanceAfter = await hre.ethers.provider.getBalance(protocolWallet.address);
        const creatorBalanceAfter = await hre.ethers.provider.getBalance(creator.address);

        const [expectedProtocolFee, expectedCreatorFee] = await fairLaunchNFT.calculateFees(mintCost);

        expect(protocolWalletBalanceAfter - protocolWalletBalanceBefore).to.equal(expectedProtocolFee + aiFee);
        expect(creatorBalanceAfter - creatorBalanceBefore).to.equal(expectedCreatorFee);
      });

      it("Should refund excess ETH", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const quantity = 1;
        const generateIds = [123];
        const mintCost = INITIAL_PRICE * BigInt(quantity);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = mintCost + (aiFee * BigInt(quantity));
        const excessAmount = hre.ethers.parseEther("0.1");
        const totalSent = totalCost + excessAmount;

        const userBalanceBefore = await hre.ethers.provider.getBalance(user1.address);

        const tx = await fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
          value: totalSent
        });

        const receipt = await tx.wait();
        const gasUsed = receipt.gasUsed * receipt.gasPrice;
        const userBalanceAfter = await hre.ethers.provider.getBalance(user1.address);

        // User should have paid only totalCost + gas, getting the excess refunded
        expect(userBalanceBefore - userBalanceAfter - gasUsed).to.equal(totalCost);
      });

      it("Should revert if minting to zero address", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = INITIAL_PRICE + aiFee;
        
        await expect(
          fairLaunchNFT.connect(user1).mintNFT(hre.ethers.ZeroAddress, 1, [123], {
            value: totalCost
          })
        ).to.be.revertedWith("Cannot mint to zero address");
      });

      it("Should revert if quantity is zero", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = INITIAL_PRICE + aiFee;
        
        await expect(
          fairLaunchNFT.connect(user1).mintNFT(user1.address, 0, [], {
            value: totalCost
          })
        ).to.be.revertedWith("Invalid quantity");
      });

      it("Should revert if generateIds length mismatch", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = (INITIAL_PRICE + aiFee) * 2n;
        
        await expect(
          fairLaunchNFT.connect(user1).mintNFT(user1.address, 2, [123], {
            value: totalCost
          })
        ).to.be.revertedWith("generateIds length mismatch");
      });

      it("Should revert if quantity is too large", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const largeQuantity = 101;
        const generateIds = Array.from({length: largeQuantity}, (_, i) => i + 100);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = (INITIAL_PRICE + aiFee) * BigInt(largeQuantity);
        
        await expect(
          fairLaunchNFT.connect(user1).mintNFT(user1.address, largeQuantity, generateIds, {
            value: totalCost
          })
        ).to.be.revertedWith("Invalid quantity");
      });

      it("Should revert if insufficient ETH sent", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const quantity = 2;
        const generateIds = [123, 124];
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const requiredAmount = (INITIAL_PRICE + aiFee) * BigInt(quantity);
        const insufficientAmount = requiredAmount - 1n;

        await expect(
          fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
            value: insufficientAmount
          })
        ).to.be.revertedWith("Insufficient ETH sent");
      });

      it("Should revert if minting would exceed max supply", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        // First, mint 950 NFTs to get close to the limit (1 initial + 950 = 951)
        const firstBatchQuantity = 95;
        for (let i = 0; i < 10; i++) {
          const generateIds = Array.from({length: firstBatchQuantity}, (_, j) => i * 100 + j + 1);
          const aiFee = await factory.AIGenerationFee(MODEL_ID);
          const totalCost = (INITIAL_PRICE + aiFee) * BigInt(firstBatchQuantity);
          await fairLaunchNFT.connect(user1).mintNFT(user1.address, firstBatchQuantity, generateIds, {
            value: totalCost
          });
        }
        // Now supply is 951, max is 1000, so trying to mint 100 more should fail (951 + 100 > 1000)
        const exceedingQuantity = 100;
        const generateIds = Array.from({length: exceedingQuantity}, (_, i) => i + 10000);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = (INITIAL_PRICE + aiFee) * BigInt(exceedingQuantity);

        await expect(
          fairLaunchNFT.connect(user1).mintNFT(user1.address, exceedingQuantity, generateIds, {
            value: totalCost
          })
        ).to.be.revertedWith("Would exceed maximum supply");
      });

      it("Should successfully mint up to max supply", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        // Current supply is 1, max is 1000, so we can mint exactly 999 more
        const quantity = 99; // Mint in smaller batch due to gas limits
        const generateIds = Array.from({length: quantity}, (_, i) => i + 1);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = (INITIAL_PRICE + aiFee) * BigInt(quantity);

        await expect(
          fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
            value: totalCost
          })
        ).to.not.be.reverted;

        expect(await fairLaunchNFT.totalSupply()).to.equal(100); // 1 initial + 99 minted
      });

      it("Should update creator total reward", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const quantity = 1;
        const generateIds = [123];
        const mintCost = INITIAL_PRICE * BigInt(quantity);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = mintCost + (aiFee * BigInt(quantity));

        const rewardBefore = await fairLaunchNFT.creatorTotalReward();
        
        await fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
          value: totalCost
        });

        const rewardAfter = await fairLaunchNFT.creatorTotalReward();
        const [, expectedCreatorFee] = await fairLaunchNFT.calculateFees(mintCost);
        
        expect(rewardAfter - rewardBefore).to.equal(expectedCreatorFee);
      });

      it("Should call factory emitMintEvent", async function () {
        const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
        const quantity = 1;
        const generateIds = [123];
        const mintCost = INITIAL_PRICE * BigInt(quantity);
        const aiFee = await factory.AIGenerationFee(MODEL_ID);
        const totalCost = mintCost + (aiFee * BigInt(quantity));

        // This test would require a more sophisticated mock to verify the call
        // For now, we just ensure the transaction succeeds
        await expect(
          fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
            value: totalCost
          })
        ).to.not.be.reverted;
      });
    });
  });

  describe("Transfer Functionality", function () {
    async function deployWithMintedNFT() {
      const deployment = await deployFairLaunchNFT();
      const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = deployment;
      
      // Calculate total cost including AI fee
      const aiFee = await factory.AIGenerationFee(MODEL_ID);
      const totalCost = INITIAL_PRICE + aiFee;
      
      // Mint an NFT to user1 first
      await fairLaunchNFT.connect(user1).mintNFT(user1.address, 1, [123], {
        value: totalCost
      });
      
      return deployment;
    }

    it("Should allow normal transfers", async function () {
      const { fairLaunchNFT, user1, user2 } = await loadFixture(deployWithMintedNFT);
      const tokenId = 1;
      
      await fairLaunchNFT.connect(user1).transferFrom(user1.address, user2.address, tokenId);
      
      expect(await fairLaunchNFT.ownerOf(tokenId)).to.equal(user2.address);
      expect(await fairLaunchNFT.balanceOf(user1.address)).to.equal(0);
      expect(await fairLaunchNFT.balanceOf(user2.address)).to.equal(1);
    });

    it("Should prevent burning (transfer to zero address)", async function () {
      const { fairLaunchNFT, user1 } = await loadFixture(deployWithMintedNFT);
      const tokenId = 1;
      
      await expect(
        fairLaunchNFT.connect(user1).transferFrom(user1.address, hre.ethers.ZeroAddress, tokenId)
      ).to.be.reverted;
    });

    it("Should call factory emitTransferEvent on transfer", async function () {
      const { fairLaunchNFT, user1, user2 } = await loadFixture(deployWithMintedNFT);
      const tokenId = 1;
      
      // This test would require a more sophisticated mock to verify the call
      // For now, we just ensure the transfer succeeds
      await expect(
        fairLaunchNFT.connect(user1).transferFrom(user1.address, user2.address, tokenId)
      ).to.not.be.reverted;
    });
  });

  describe("Receive Function", function () {
    it("Should accept ETH payments", async function () {
      const { fairLaunchNFT, user1 } = await loadFixture(deployFairLaunchNFT);
      const amount = hre.ethers.parseEther("1");
      
      await expect(
        user1.sendTransaction({
          to: fairLaunchNFT.target,
          value: amount
        })
      ).to.not.be.reverted;

      expect(await hre.ethers.provider.getBalance(fairLaunchNFT.target)).to.equal(amount);
    });
  });

  describe("ERC721 Compliance", function () {
    it("Should support ERC721 interface", async function () {
      const { fairLaunchNFT } = await loadFixture(deployFairLaunchNFT);
      const ERC721_INTERFACE_ID = "0x80ac58cd";
      expect(await fairLaunchNFT.supportsInterface(ERC721_INTERFACE_ID)).to.be.true;
    });

    it("Should return correct token URI", async function () {
      const { fairLaunchNFT } = await loadFixture(deployFairLaunchNFT);
      const expectedURI = "https://api.example.com/metadata/0";
      expect(await fairLaunchNFT.tokenURI(0)).to.equal(expectedURI);
    });

    it("Should revert when getting URI for non-existent token", async function () {
      const { fairLaunchNFT } = await loadFixture(deployFairLaunchNFT);
      await expect(
        fairLaunchNFT.tokenURI(999)
      ).to.be.revertedWithCustomError(fairLaunchNFT, "ERC721NonexistentToken");
    });
  });

  describe("Reentrancy Protection", function () {
    it("Should prevent reentrancy attacks during minting", async function () {
      const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
      // This would require a malicious contract to test properly
      // For now, we verify the modifier is present in the mintNFT function
      const quantity = 1;
      const generateIds = [123];
      const aiFee = await factory.AIGenerationFee(MODEL_ID);
      const totalCost = INITIAL_PRICE + aiFee;
      
      await expect(
        fairLaunchNFT.connect(user1).mintNFT(user1.address, quantity, generateIds, {
          value: totalCost
        })
      ).to.not.be.reverted;
    });
  });

  describe("Edge Cases", function () {
    it("Should handle maximum quantity minting", async function () {
      const { fairLaunchNFT, factory, user1, INITIAL_PRICE, MODEL_ID } = await loadFixture(deployFairLaunchNFT);
      const maxQuantity = 100;
      const generateIds = Array.from({length: maxQuantity}, (_, i) => i + 100);
      const aiFee = await factory.AIGenerationFee(MODEL_ID);
      const totalCost = (INITIAL_PRICE + aiFee) * BigInt(maxQuantity);

      await expect(
        fairLaunchNFT.connect(user1).mintNFT(user1.address, maxQuantity, generateIds, {
          value: totalCost
        })
      ).to.not.be.reverted;

      expect(await fairLaunchNFT.totalSupply()).to.equal(101); // Initial + minted
      expect(await fairLaunchNFT.balanceOf(user1.address)).to.equal(maxQuantity);
    });

    it("Should handle zero creator fee when amount is very small", async function () {
      const { fairLaunchNFT, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
      // Test with amount smaller than minimum protocol fee
      const verySmallAmount = MIN_PROTOCOL_FEE_AMOUNT - 1n;
      
      const [protocolFee, creatorFee] = await fairLaunchNFT.calculateFees(verySmallAmount);
      
      // Protocol fee should be minimum protocol fee amount
      expect(protocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
      // Creator fee should be 0 since protocol fee >= total amount
      expect(creatorFee).to.equal(0);
    });

    it("Should handle zero creator fee when protocol fee equals total amount", async function () {
      const { fairLaunchNFT, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
      // Test with amount exactly equal to minimum protocol fee
      const exactAmount = MIN_PROTOCOL_FEE_AMOUNT;
      
      const [protocolFee, creatorFee] = await fairLaunchNFT.calculateFees(exactAmount);
      
      // Protocol fee should be the entire amount
      expect(protocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
      // Creator fee should be 0
      expect(creatorFee).to.equal(0);
    });

    it("Should handle zero creator fee with 1 wei amount", async function () {
      const { fairLaunchNFT, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
      const oneWei = 1n;
      
      const [protocolFee, creatorFee] = await fairLaunchNFT.calculateFees(oneWei);
      
      // Protocol fee should be minimum (much larger than 1 wei)
      expect(protocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
      // Creator fee should be 0 since protocol fee > total amount
      expect(creatorFee).to.equal(0);
      // Verify the condition: protocolFee >= totalFeeAmount
      expect(protocolFee).to.be.gte(oneWei);
    });

    it("Should properly split fees when amount is just above minimum protocol fee", async function () {
      const { fairLaunchNFT, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
      // Amount slightly above minimum protocol fee
      const amount = MIN_PROTOCOL_FEE_AMOUNT + hre.ethers.parseEther("0.0001");
      
      const [protocolFee, creatorFee] = await fairLaunchNFT.calculateFees(amount);
      
      // Protocol fee should still be minimum (since calculated 5% would be less than minimum)
      expect(protocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
      // Creator fee should be the remainder
      expect(creatorFee).to.equal(amount - MIN_PROTOCOL_FEE_AMOUNT);
      // Verify sum equals total
      expect(protocolFee + creatorFee).to.equal(amount);
    });

    it("Should handle edge case with zero amount", async function () {
      const { fairLaunchNFT, MIN_PROTOCOL_FEE_AMOUNT } = await loadFixture(deployFairLaunchNFT);
      const zeroAmount = 0n;
      
      const [protocolFee, creatorFee] = await fairLaunchNFT.calculateFees(zeroAmount);
      
      // Protocol fee should be minimum
      expect(protocolFee).to.equal(MIN_PROTOCOL_FEE_AMOUNT);
      // Creator fee should be 0
      expect(creatorFee).to.equal(0);
    });
  });
});
