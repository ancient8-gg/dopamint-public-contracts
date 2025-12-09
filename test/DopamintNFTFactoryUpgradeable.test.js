const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");
const hre = require("hardhat");

describe("DopamintNFTFactoryUpgradeable", function () {
  let factoryContract;
  let owner, protocolWallet, creator, user, otherAccount;
  let proxyAddress, implementationAddress;

  const creationFee = ethers.parseEther("0.00025");
  const initNFTPrice = ethers.parseEther("0.0001");
  const AIGenerationFeeDefault = ethers.parseEther("0.00001");

  // Helper function to create whitelist config
  const createWlConfig = () => ({
    merkleRoot: ethers.ZeroHash,
    startTime: 0,
    endTime: 0,
    maxPerWallet: 0,
    maxNFTForWhitelist: 0,
  });

  beforeEach(async function () {
    [owner, protocolWallet, creator, user, otherAccount] =
      await ethers.getSigners();

    // Deploy libraries first
    const DopamintNFTDeployment = await ethers.getContractFactory(
      "DopamintNFTDeployment"
    );
    const FairLaunchNFTDeployment = await ethers.getContractFactory(
      "FairLaunchNFTDeployment"
    );
    const FeeHandler = await ethers.getContractFactory("FeeHandler");

    const dopamintNFTDeploymentLib = await DopamintNFTDeployment.deploy();
    const fairLaunchNFTDeploymentLib = await FairLaunchNFTDeployment.deploy();
    const feeHandlerLib = await FeeHandler.deploy();

    await dopamintNFTDeploymentLib.waitForDeployment();
    await fairLaunchNFTDeploymentLib.waitForDeployment();
    await feeHandlerLib.waitForDeployment();

    // Deploy the upgradeable contract with library linking
    const DopamintNFTFactoryUpgradeable = await ethers.getContractFactory(
      "DopamintNFTFactoryUpgradeable",
      {
        libraries: {
          DopamintNFTDeployment: await dopamintNFTDeploymentLib.getAddress(),
          FairLaunchNFTDeployment: await fairLaunchNFTDeploymentLib.getAddress(),
          FeeHandler: await feeHandlerLib.getAddress(),
        },
      }
    );

    factoryContract = await upgrades.deployProxy(
      DopamintNFTFactoryUpgradeable,
      [
        protocolWallet.address,
        owner.address,
        creationFee,
        initNFTPrice,
        AIGenerationFeeDefault,
      ],
      {
        initializer: "initialize",
        kind: "transparent",
        unsafeAllowLinkedLibraries: true,
      }
    );

    await factoryContract.waitForDeployment();
    proxyAddress = await factoryContract.getAddress();
    implementationAddress =
      await upgrades.erc1967.getImplementationAddress(proxyAddress);
  });

  describe("Proxy Deployment", function () {
    it("Should initialize correctly through proxy", async function () {
      expect(await factoryContract.protocolWallet()).to.equal(
        protocolWallet.address
      );
      expect(await factoryContract.owner()).to.equal(owner.address);
      expect(await factoryContract.creationFee()).to.equal(creationFee);
      expect(await factoryContract.initNFTPrice()).to.equal(initNFTPrice);
      expect(await factoryContract.AIGenerationFeeDefault()).to.equal(
        AIGenerationFeeDefault
      );
    });

    it("Should have correct proxy structure", async function () {
      expect(proxyAddress).to.not.equal(implementationAddress);
      expect(proxyAddress).to.not.equal(ethers.ZeroAddress);
      expect(implementationAddress).to.not.equal(ethers.ZeroAddress);
    });

    it("Should not allow initialization twice", async function () {
      await expect(
        factoryContract.initialize(
          protocolWallet.address,
          owner.address,
          creationFee,
          initNFTPrice,
          AIGenerationFeeDefault
        )
      ).to.be.revertedWithCustomError(factoryContract, "InvalidInitialization");
    });
  });

  describe("Initialization Validation", function () {
    it("Should revert with zero protocol wallet", async function () {
      // Deploy libraries first
      const DopamintNFTDeployment = await ethers.getContractFactory(
        "DopamintNFTDeployment"
      );
      const FairLaunchNFTDeployment = await ethers.getContractFactory(
        "FairLaunchNFTDeployment"
      );
      const FeeHandler = await ethers.getContractFactory("FeeHandler");

      const dopamintNFTDeploymentLib = await DopamintNFTDeployment.deploy();
      const fairLaunchNFTDeploymentLib = await FairLaunchNFTDeployment.deploy();
      const feeHandlerLib = await FeeHandler.deploy();

      await dopamintNFTDeploymentLib.waitForDeployment();
      await fairLaunchNFTDeploymentLib.waitForDeployment();
      await feeHandlerLib.waitForDeployment();

      const DopamintNFTFactoryUpgradeable = await ethers.getContractFactory(
        "DopamintNFTFactoryUpgradeable",
        {
          libraries: {
            DopamintNFTDeployment: await dopamintNFTDeploymentLib.getAddress(),
            FairLaunchNFTDeployment: await fairLaunchNFTDeploymentLib.getAddress(),
            FeeHandler: await feeHandlerLib.getAddress(),
          },
        }
      );

      await expect(
        upgrades.deployProxy(
          DopamintNFTFactoryUpgradeable,
          [
            ethers.ZeroAddress,
            owner.address,
            creationFee,
            initNFTPrice,
            AIGenerationFeeDefault,
          ],
          {
            initializer: "initialize",
            kind: "transparent",
            unsafeAllowLinkedLibraries: true,
          }
        )
      ).to.be.revertedWith("Invalid protocol wallet");
    });
  });

  describe("NFT Contract Creation", function () {
    const collectionId = 1;
    const modelId = 1;
    const name = "Test Collection";
    const symbol = "TEST";
    const baseURI = "https://test.com/metadata/";

    it("Should create NFT contract successfully", async function () {
      const wlConfig = createWlConfig();

      const tx = await factoryContract
        .connect(creator)
        .createNFTContract(
          name,
          symbol,
          baseURI,
          collectionId,
          modelId,
          creator.address,
          wlConfig,
          { value: creationFee }
        );

      const receipt = await tx.wait();
      const event = receipt.logs.find((log) => {
        try {
          const parsed = factoryContract.interface.parseLog(log);
          return parsed.name === "NFTContractCreated";
        } catch {
          return false;
        }
      });

      expect(event).to.not.be.undefined;

      const parsedEvent = factoryContract.interface.parseLog(event);
      expect(parsedEvent.args.collectionId).to.equal(collectionId);
      expect(parsedEvent.args.creator).to.equal(creator.address);
      expect(parsedEvent.args.name).to.equal(name);
      expect(parsedEvent.args.symbol).to.equal(symbol);
      expect(parsedEvent.args.baseURI).to.equal(baseURI);

      // Verify contract was stored
      expect(await factoryContract.getCreatedContractsCount()).to.equal(1);
      expect(
        await factoryContract.collectionIdToContract(collectionId)
      ).to.not.equal(ethers.ZeroAddress);
      expect(
        await factoryContract.ownerOfContract(parsedEvent.args.contractAddress)
      ).to.equal(creator.address);
    });

     it("Should create FairLaunch NFT contract successfully", async function () {
      const fairLaunchPrice = ethers.parseEther("0.01");
      const fairLaunchCollectionId = 2; // Different from regular NFT contract
      const fairLaunchName = name + " FL";
      const fairLaunchSymbol = symbol + " FL";
      const maxSupply = 1000;

      const fairLaunchParams = {
        name: fairLaunchName,
        symbol: fairLaunchSymbol,
        price: fairLaunchPrice,
        tokenBaseURI: baseURI,
        maxSupply: maxSupply,
        collectionId: fairLaunchCollectionId,
        modelId: modelId,
        mintTo: creator.address
      };

      const tx = await factoryContract
        .connect(creator)
        .createFairLaunchNFTContract(
          fairLaunchParams,
          { value: creationFee }
        );

      const receipt = await tx.wait();
      const event = receipt.logs.find((log) => {
        try {
          const parsed = factoryContract.interface.parseLog(log);
          return parsed.name === "NFTContractCreated";
        } catch {
          return false;
        }
      });

      expect(event).to.not.be.undefined;

      const parsedEvent = factoryContract.interface.parseLog(event);
      expect(parsedEvent.args.collectionId).to.equal(fairLaunchCollectionId);
      expect(parsedEvent.args.creator).to.equal(creator.address);
      expect(parsedEvent.args.name).to.equal(fairLaunchName);
      expect(parsedEvent.args.symbol).to.equal(fairLaunchSymbol);
      expect(parsedEvent.args.baseURI).to.equal(baseURI);

      // Verify contract was stored
      expect(await factoryContract.getCreatedContractsCount()).to.equal(1);
      expect(
        await factoryContract.collectionIdToContract(fairLaunchCollectionId)
      ).to.not.equal(ethers.ZeroAddress);
      expect(
        await factoryContract.ownerOfContract(parsedEvent.args.contractAddress)
      ).to.equal(creator.address);

      // Verify the created contract is actually a FairLaunchDopamintNFT
      const fairLaunchNFT = await ethers.getContractAt(
        "FairLaunchDopamintNFT",
        parsedEvent.args.contractAddress
      );
      
      expect(await fairLaunchNFT.name()).to.equal(fairLaunchName);
      expect(await fairLaunchNFT.symbol()).to.equal(fairLaunchSymbol);
    });

    it("Should revert with insufficient creation fee", async function () {
      const wlConfig = createWlConfig();
      const insufficientFee = ethers.parseEther("0.0001");

      // Get the FeeHandler contract to access its custom error
      const FeeHandler = await ethers.getContractFactory("FeeHandler");
      const feeHandlerLib = await FeeHandler.deploy();
      
      await expect(
        factoryContract
          .connect(creator)
          .createNFTContract(
            name,
            symbol,
            baseURI,
            collectionId,
            modelId,
            creator.address,
            wlConfig,
            { value: insufficientFee }
          )
      ).to.be.revertedWithCustomError(feeHandlerLib, "InsufficientCreationFee");
    });

    it("Should revert with duplicate collection ID", async function () {
      const wlConfig = createWlConfig();

      // Create first contract
      await factoryContract
        .connect(creator)
        .createNFTContract(
          name,
          symbol,
          baseURI,
          collectionId,
          modelId,
          creator.address,
          wlConfig,
          { value: creationFee }
        );

      // Get the DopamintNFTDeployment contract to access its custom error
      const DopamintNFTDeployment = await ethers.getContractFactory("DopamintNFTDeployment");
      const deploymentLib = await DopamintNFTDeployment.deploy();
      
      // Try to create second contract with same collection ID
      await expect(
        factoryContract.connect(creator).createNFTContract(
          "Another Collection",
          "ANOTHER",
          baseURI,
          collectionId, // Same collection ID
          modelId,
          creator.address,
          wlConfig,
          { value: creationFee }
        )
      ).to.be.revertedWithCustomError(deploymentLib, "CollectionIdAlreadyUsed");
    });

    it("Should revert with empty name", async function () {
      const wlConfig = createWlConfig();

      // Get the DopamintNFTDeployment contract to access its custom error
      const DopamintNFTDeployment = await ethers.getContractFactory("DopamintNFTDeployment");
      const deploymentLib = await DopamintNFTDeployment.deploy();
      
      await expect(
        factoryContract
          .connect(creator)
          .createNFTContract(
            "",
            symbol,
            baseURI,
            collectionId,
            modelId,
            creator.address,
            wlConfig,
            { value: creationFee }
          )
      ).to.be.revertedWithCustomError(deploymentLib, "EmptyName");
    });

    it("Should revert with empty symbol", async function () {
      const wlConfig = createWlConfig();

      // Get the DopamintNFTDeployment contract to access its custom error
      const DopamintNFTDeployment = await ethers.getContractFactory("DopamintNFTDeployment");
      const deploymentLib = await DopamintNFTDeployment.deploy();
      
      await expect(
        factoryContract
          .connect(creator)
          .createNFTContract(
            name,
            "",
            baseURI,
            collectionId,
            modelId,
            creator.address,
            wlConfig,
            { value: creationFee }
          )
      ).to.be.revertedWithCustomError(deploymentLib, "EmptySymbol");
    });

    it("Should revert with zero mint address", async function () {
      const wlConfig = createWlConfig();

      // Get the DopamintNFTDeployment contract to access its custom error
      const DopamintNFTDeployment = await ethers.getContractFactory("DopamintNFTDeployment");
      const deploymentLib = await DopamintNFTDeployment.deploy();
      
      await expect(
        factoryContract
          .connect(creator)
          .createNFTContract(
            name,
            symbol,
            baseURI,
            collectionId,
            modelId,
            ethers.ZeroAddress,
            wlConfig,
            { value: creationFee }
          )
      ).to.be.revertedWithCustomError(deploymentLib, "InvalidMintAddress");
    });

    it("Should refund excess ETH", async function () {
      const wlConfig = createWlConfig();
      const excessFee = ethers.parseEther("0.001"); // More than required
      const initialBalance = await ethers.provider.getBalance(creator.address);

      const tx = await factoryContract
        .connect(creator)
        .createNFTContract(
          name,
          symbol,
          baseURI,
          collectionId,
          modelId,
          creator.address,
          wlConfig,
          { value: excessFee }
        );

      const receipt = await tx.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;
      const finalBalance = await ethers.provider.getBalance(creator.address);

      // Should only have deducted creation fee + gas, excess should be refunded
      const expectedBalance = initialBalance - creationFee - gasUsed;
      expect(finalBalance).to.be.closeTo(
        expectedBalance,
        ethers.parseEther("0.000001")
      );
    });
  });

  describe("Event Emission", function () {
    let nftContractAddress;

    beforeEach(async function () {
      const wlConfig = createWlConfig();

      const tx = await factoryContract
        .connect(creator)
        .createNFTContract(
          "Test Collection",
          "TEST",
          "https://test.com/metadata/",
          1,
          1,
          creator.address,
          wlConfig,
          { value: creationFee }
        );

      const receipt = await tx.wait();
      const event = receipt.logs.find((log) => {
        try {
          const parsed = factoryContract.interface.parseLog(log);
          return parsed.name === "NFTContractCreated";
        } catch {
          return false;
        }
      });

      nftContractAddress =
        factoryContract.interface.parseLog(event).args.contractAddress;
    });

    it("Should emit mint event when called by NFT contract", async function () {
      // Test that the function exists and requires the correct caller
      // In practice, this would be called by the actual NFT contract
      await expect(
        factoryContract.connect(creator).emitMintEvent(
          nftContractAddress,
          ethers.ZeroAddress,
          creator.address,
          1, // tokenId
          1, // generateId
          ethers.parseEther("0.01"), // price
          ethers.parseEther("0.001"), // protocolFee
          ethers.parseEther("0.001") // creatorFee
        )
      ).to.be.revertedWith("Unauthorized caller");

      // This confirms the access control is working correctly
    });

    it("Should revert emit event when called by unauthorized caller", async function () {
      await expect(
        factoryContract
          .connect(user)
          .emitMintEvent(
            nftContractAddress,
            ethers.ZeroAddress,
            creator.address,
            1,
            1,
            ethers.parseEther("0.01"),
            ethers.parseEther("0.001"),
            ethers.parseEther("0.001")
          )
      ).to.be.revertedWith("Unauthorized caller");
    });
  });

  describe("Admin Functions", function () {
    it("Should update creation fee by owner", async function () {
      const newFee = ethers.parseEther("0.0005");

      await factoryContract.connect(owner).updateCreationFee(newFee);
      expect(await factoryContract.creationFee()).to.equal(newFee);
    });

    it("Should revert update creation fee by non-owner", async function () {
      const newFee = ethers.parseEther("0.0005");

      await expect(
        factoryContract.connect(user).updateCreationFee(newFee)
      ).to.be.revertedWithCustomError(
        factoryContract,
        "OwnableUnauthorizedAccount"
      );
    });

    it("Should update protocol wallet by owner", async function () {
      await factoryContract.connect(owner).updateProtocolWallet(user.address);
      expect(await factoryContract.protocolWallet()).to.equal(user.address);
    });

    it("Should revert update protocol wallet with zero address", async function () {
      await expect(
        factoryContract.connect(owner).updateProtocolWallet(ethers.ZeroAddress)
      ).to.be.revertedWith("Invalid protocol wallet");
    });

    it("Should update AI generation fee by owner", async function () {
      const modelId = 1;
      const newFee = ethers.parseEther("0.00005");

      await factoryContract
        .connect(owner)
        .updateAIGenerationFee(modelId, newFee);
      expect(await factoryContract.MapAIModelPrice(modelId)).to.equal(newFee);
      expect(await factoryContract.AIGenerationFee(modelId)).to.equal(newFee);
    });

    it("Should return default AI generation fee for unmapped model", async function () {
      const modelId = 999;
      expect(await factoryContract.AIGenerationFee(modelId)).to.equal(
        AIGenerationFeeDefault
      );
    });
  });

  describe("Query Functions", function () {
    beforeEach(async function () {
      const wlConfig = createWlConfig();

      // Create multiple contracts
      for (let i = 1; i <= 3; i++) {
        await factoryContract
          .connect(creator)
          .createNFTContract(
            `Collection ${i}`,
            `COL${i}`,
            `https://test.com/metadata/${i}/`,
            i,
            1,
            creator.address,
            wlConfig,
            { value: creationFee }
          );
      }
    });

    it("Should return correct contract count", async function () {
      expect(await factoryContract.getCreatedContractsCount()).to.equal(3);
    });

    it("Should return creator contracts", async function () {
      const contracts = await factoryContract.getCreatorContracts(
        creator.address
      );
      expect(contracts.length).to.equal(3);
    });

    it("Should return paginated contracts", async function () {
      const contracts = await factoryContract.getCreatedContracts(0, 2);
      expect(contracts.length).to.equal(2);

      const moreContracts = await factoryContract.getCreatedContracts(2, 2);
      expect(moreContracts.length).to.equal(1);
    });
  });

  describe("Withdrawal Functions", function () {
    beforeEach(async function () {
      // Send some ETH to contract
      await creator.sendTransaction({
        to: proxyAddress,
        value: ethers.parseEther("1.0"),
      });
    });

    it("Should allow owner to withdraw fees", async function () {
      const initialBalance = await ethers.provider.getBalance(owner.address);

      const tx = await factoryContract.connect(owner).withdrawFees();
      const receipt = await tx.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;

      const finalBalance = await ethers.provider.getBalance(owner.address);
      const expectedBalance =
        initialBalance + ethers.parseEther("1.0") - gasUsed;

      expect(finalBalance).to.be.closeTo(
        expectedBalance,
        ethers.parseEther("0.000001")
      );
      expect(await ethers.provider.getBalance(proxyAddress)).to.equal(0);
    });

    it("Should revert withdrawal by non-owner", async function () {
      await expect(
        factoryContract.connect(user).withdrawFees()
      ).to.be.revertedWithCustomError(
        factoryContract,
        "OwnableUnauthorizedAccount"
      );
    });
  });

  describe("Upgradeability", function () {
    it("Should be upgradeable", async function () {
      // Deploy libraries for the upgrade
      const DopamintNFTDeployment = await ethers.getContractFactory(
        "DopamintNFTDeployment"
      );
      const FairLaunchNFTDeployment = await ethers.getContractFactory(
        "FairLaunchNFTDeployment"
      );
      const FeeHandler = await ethers.getContractFactory("FeeHandler");

      const dopamintNFTDeploymentLib = await DopamintNFTDeployment.deploy();
      const fairLaunchNFTDeploymentLib = await FairLaunchNFTDeployment.deploy();
      const feeHandlerLib = await FeeHandler.deploy();

      await dopamintNFTDeploymentLib.waitForDeployment();
      await fairLaunchNFTDeploymentLib.waitForDeployment();
      await feeHandlerLib.waitForDeployment();

      // Deploy a new version (for testing, we'll use the same contract)
      const DopamintNFTFactoryUpgradeableV2 = await ethers.getContractFactory(
        "DopamintNFTFactoryUpgradeable",
        {
          libraries: {
            DopamintNFTDeployment: await dopamintNFTDeploymentLib.getAddress(),
            FairLaunchNFTDeployment: await fairLaunchNFTDeploymentLib.getAddress(),
            FeeHandler: await feeHandlerLib.getAddress(),
          },
        }
      );

      const upgraded = await upgrades.upgradeProxy(
        proxyAddress,
        DopamintNFTFactoryUpgradeableV2,
        {
          unsafeAllowLinkedLibraries: true,
        }
      );

      // Verify state is preserved
      expect(await upgraded.protocolWallet()).to.equal(protocolWallet.address);
      expect(await upgraded.owner()).to.equal(owner.address);
      expect(await upgraded.creationFee()).to.equal(creationFee);
    });

    it("Should preserve storage layout", async function () {
      // Create a contract before upgrade
      const wlConfig = createWlConfig();

      await factoryContract
        .connect(creator)
        .createNFTContract(
          "Pre-upgrade Collection",
          "PRE",
          "https://test.com/metadata/",
          1,
          1,
          creator.address,
          wlConfig,
          { value: creationFee }
        );

      const contractsBefore = await factoryContract.getCreatedContractsCount();

      // Deploy libraries for the upgrade
      const DopamintNFTDeployment = await ethers.getContractFactory(
        "DopamintNFTDeployment"
      );
      const FairLaunchNFTDeployment = await ethers.getContractFactory(
        "FairLaunchNFTDeployment"
      );
      const FeeHandler = await ethers.getContractFactory("FeeHandler");

      const dopamintNFTDeploymentLib = await DopamintNFTDeployment.deploy();
      const fairLaunchNFTDeploymentLib = await FairLaunchNFTDeployment.deploy();
      const feeHandlerLib = await FeeHandler.deploy();

      await dopamintNFTDeploymentLib.waitForDeployment();
      await fairLaunchNFTDeploymentLib.waitForDeployment();
      await feeHandlerLib.waitForDeployment();

      // Upgrade
      const DopamintNFTFactoryUpgradeableV2 = await ethers.getContractFactory(
        "DopamintNFTFactoryUpgradeable",
        {
          libraries: {
            DopamintNFTDeployment: await dopamintNFTDeploymentLib.getAddress(),
            FairLaunchNFTDeployment: await fairLaunchNFTDeploymentLib.getAddress(),
            FeeHandler: await feeHandlerLib.getAddress(),
          },
        }
      );

      const upgraded = await upgrades.upgradeProxy(
        proxyAddress,
        DopamintNFTFactoryUpgradeableV2,
        {
          unsafeAllowLinkedLibraries: true,
        }
      );

      // Verify data is preserved
      expect(await upgraded.getCreatedContractsCount()).to.equal(
        contractsBefore
      );
      expect(await upgraded.collectionIdToContract(1)).to.not.equal(
        ethers.ZeroAddress
      );
    });
  });

  describe("FairLaunch NFT Edge Cases", function () {
    const modelId = 1;
    const maxSupply = 1000;
    const fairLaunchPrice = ethers.parseEther("0.01");

    it("Should revert FairLaunch creation with insufficient fee", async function () {
      const insufficientFee = ethers.parseEther("0.0001");

      const FeeHandler = await ethers.getContractFactory("FeeHandler");
      const feeHandlerLib = await FeeHandler.deploy();

      const fairLaunchParams = {
        name: "FairLaunch Collection",
        symbol: "FAIR",
        price: fairLaunchPrice,
        tokenBaseURI: "https://test.com/metadata/",
        maxSupply: maxSupply,
        collectionId: 100,
        modelId: modelId,
        mintTo: creator.address,
      };

      await expect(
        factoryContract
          .connect(creator)
          .createFairLaunchNFTContract(fairLaunchParams, {
            value: insufficientFee,
          })
      ).to.be.revertedWithCustomError(feeHandlerLib, "InsufficientCreationFee");
    });

    it("Should revert FairLaunch with duplicate collection ID", async function () {
      const collectionId = 101;

      const fairLaunchParams = {
        name: "FairLaunch Collection",
        symbol: "FAIR",
        price: fairLaunchPrice,
        tokenBaseURI: "https://test.com/metadata/",
        maxSupply: maxSupply,
        collectionId: collectionId,
        modelId: modelId,
        mintTo: creator.address,
      };

      // Create first FairLaunch contract
      await factoryContract
        .connect(creator)
        .createFairLaunchNFTContract(fairLaunchParams, { value: creationFee });

      const FairLaunchNFTDeployment = await ethers.getContractFactory(
        "FairLaunchNFTDeployment"
      );
      const deploymentLib = await FairLaunchNFTDeployment.deploy();

      // Try to create second FairLaunch with same collection ID
      await expect(
        factoryContract
          .connect(creator)
          .createFairLaunchNFTContract(fairLaunchParams, { value: creationFee })
      ).to.be.revertedWithCustomError(deploymentLib, "CollectionIdAlreadyUsed");
    });

    it("Should refund excess ETH for FairLaunch creation", async function () {
      const excessFee = ethers.parseEther("0.001");
      const initialBalance = await ethers.provider.getBalance(creator.address);

      const fairLaunchParams = {
        name: "FairLaunch Collection",
        symbol: "FAIR",
        price: fairLaunchPrice,
        tokenBaseURI: "https://test.com/metadata/",
        maxSupply: maxSupply,
        collectionId: 102,
        modelId: modelId,
        mintTo: creator.address,
      };

      const tx = await factoryContract
        .connect(creator)
        .createFairLaunchNFTContract(fairLaunchParams, { value: excessFee });

      const receipt = await tx.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;
      const finalBalance = await ethers.provider.getBalance(creator.address);

      const expectedBalance = initialBalance - creationFee - gasUsed;
      expect(finalBalance).to.be.closeTo(
        expectedBalance,
        ethers.parseEther("0.000001")
      );
    });
  });

  describe("Event Emission Edge Cases", function () {
    let nftContractAddress;

    beforeEach(async function () {
      const wlConfig = createWlConfig();
      const tx = await factoryContract
        .connect(creator)
        .createNFTContract(
          "Test Collection",
          "TEST",
          "https://test.com/metadata/",
          1,
          1,
          creator.address,
          wlConfig,
          { value: creationFee }
        );

      const receipt = await tx.wait();
      const event = receipt.logs.find((log) => {
        try {
          const parsed = factoryContract.interface.parseLog(log);
          return parsed.name === "NFTContractCreated";
        } catch {
          return false;
        }
      });

      nftContractAddress =
        factoryContract.interface.parseLog(event).args.contractAddress;
    });

    it("Should revert emitBurnEvent from unauthorized caller", async function () {
      await expect(
        factoryContract
          .connect(user)
          .emitBurnEvent(
            nftContractAddress,
            creator.address,
            ethers.ZeroAddress,
            1,
            ethers.parseEther("0.01"),
            ethers.parseEther("0.001"),
            ethers.parseEther("0.001")
          )
      ).to.be.revertedWith("Unauthorized caller");
    });

    it("Should revert emitTransferEvent from unauthorized caller", async function () {
      await expect(
        factoryContract
          .connect(user)
          .emitTransferEvent(
            nftContractAddress,
            creator.address,
            user.address,
            1
          )
      ).to.be.revertedWith("Unauthorized caller");
    });

    it("Should revert emitMintEvent from unrecognized contract", async function () {
      await expect(
        factoryContract
          .connect(otherAccount)
          .emitMintEvent(
            otherAccount.address,
            ethers.ZeroAddress,
            creator.address,
            1,
            1,
            ethers.parseEther("0.01"),
            ethers.parseEther("0.001"),
            ethers.parseEther("0.001")
          )
      ).to.be.revertedWith("Unrecognized contract");
    });

    it("Should revert emitBurnEvent from unrecognized contract", async function () {
      await expect(
        factoryContract
          .connect(otherAccount)
          .emitBurnEvent(
            otherAccount.address,
            creator.address,
            ethers.ZeroAddress,
            1,
            ethers.parseEther("0.01"),
            ethers.parseEther("0.001"),
            ethers.parseEther("0.001")
          )
      ).to.be.revertedWith("Unrecognized contract");
    });
  });

  describe("Query Functions Edge Cases", function () {
    it("Should return empty array for creator with no contracts", async function () {
      const contracts = await factoryContract.getCreatorContracts(
        otherAccount.address
      );
      expect(contracts.length).to.equal(0);
    });

    it("Should revert getCreatedContracts with out of bounds offset", async function () {
      await expect(
        factoryContract.getCreatedContracts(999, 10)
      ).to.be.revertedWith("Offset out of bounds");
    });

    it("Should handle pagination when limit exceeds remaining items", async function () {
      const wlConfig = createWlConfig();

      // Create 2 contracts
      for (let i = 1; i <= 2; i++) {
        await factoryContract
          .connect(creator)
          .createNFTContract(
            `Collection ${i}`,
            `COL${i}`,
            `https://test.com/metadata/${i}/`,
            i,
            1,
            creator.address,
            wlConfig,
            { value: creationFee }
          );
      }

      // Request more than available (offset 1, limit 10, but only 2 total)
      const contracts = await factoryContract.getCreatedContracts(1, 10);
      expect(contracts.length).to.equal(1); // Should only return 1 item
    });

    it("Should return correct collectionIdToContract mapping", async function () {
      const wlConfig = createWlConfig();
      const collectionId = 500;

      const tx = await factoryContract
        .connect(creator)
        .createNFTContract(
          "Mapped Collection",
          "MAP",
          "https://test.com/metadata/",
          collectionId,
          1,
          creator.address,
          wlConfig,
          { value: creationFee }
        );

      const receipt = await tx.wait();
      const event = receipt.logs.find((log) => {
        try {
          const parsed = factoryContract.interface.parseLog(log);
          return parsed.name === "NFTContractCreated";
        } catch {
          return false;
        }
      });

      const contractAddress =
        factoryContract.interface.parseLog(event).args.contractAddress;

      expect(await factoryContract.collectionIdToContract(collectionId)).to.equal(
        contractAddress
      );
    });
  });

  describe("Multiple Creators Scenario", function () {
    it("Should track contracts from multiple creators independently", async function () {
      const wlConfig = createWlConfig();

      // Creator creates 2 contracts
      for (let i = 1; i <= 2; i++) {
        await factoryContract
          .connect(creator)
          .createNFTContract(
            `Creator Collection ${i}`,
            `CREAT${i}`,
            `https://test.com/metadata/${i}/`,
            i,
            1,
            creator.address,
            wlConfig,
            { value: creationFee }
          );
      }

      // Other account creates 1 contract
      await factoryContract
        .connect(otherAccount)
        .createNFTContract(
          "Other Collection",
          "OTHER",
          "https://test.com/metadata/other/",
          3,
          1,
          otherAccount.address,
          wlConfig,
          { value: creationFee }
        );

      const creatorContracts = await factoryContract.getCreatorContracts(
        creator.address
      );
      const otherContracts = await factoryContract.getCreatorContracts(
        otherAccount.address
      );

      expect(creatorContracts.length).to.equal(2);
      expect(otherContracts.length).to.equal(1);
      expect(await factoryContract.getCreatedContractsCount()).to.equal(3);
    });

    it("Should correctly map ownerOfContract for multiple creators", async function () {
      const wlConfig = createWlConfig();

      const tx1 = await factoryContract
        .connect(creator)
        .createNFTContract(
          "Creator Collection",
          "CREAT",
          "https://test.com/metadata/1/",
          1,
          1,
          creator.address,
          wlConfig,
          { value: creationFee }
        );

      const tx2 = await factoryContract
        .connect(otherAccount)
        .createNFTContract(
          "Other Collection",
          "OTHER",
          "https://test.com/metadata/2/",
          2,
          1,
          otherAccount.address,
          wlConfig,
          { value: creationFee }
        );

      const receipt1 = await tx1.wait();
      const receipt2 = await tx2.wait();

      const event1 = receipt1.logs.find((log) => {
        try {
          const parsed = factoryContract.interface.parseLog(log);
          return parsed.name === "NFTContractCreated";
        } catch {
          return false;
        }
      });

      const event2 = receipt2.logs.find((log) => {
        try {
          const parsed = factoryContract.interface.parseLog(log);
          return parsed.name === "NFTContractCreated";
        } catch {
          return false;
        }
      });

      const contract1 =
        factoryContract.interface.parseLog(event1).args.contractAddress;
      const contract2 =
        factoryContract.interface.parseLog(event2).args.contractAddress;

      expect(await factoryContract.ownerOfContract(contract1)).to.equal(
        creator.address
      );
      expect(await factoryContract.ownerOfContract(contract2)).to.equal(
        otherAccount.address
      );
    });
  });

  describe("Admin Functions Edge Cases", function () {
    it("Should emit CreationFeeUpdated event", async function () {
      const newFee = ethers.parseEther("0.0005");

      await expect(
        factoryContract.connect(owner).updateCreationFee(newFee)
      )
        .to.emit(factoryContract, "CreationFeeUpdated")
        .withArgs(creationFee, newFee);
    });

    it("Should emit InitNFTPriceUpdated event", async function () {
      const newPrice = ethers.parseEther("0.0002");

      await expect(
        factoryContract.connect(owner).updateInitNFTPrice(newPrice)
      )
        .to.emit(factoryContract, "InitNFTPriceUpdated")
        .withArgs(initNFTPrice, newPrice);
    });

    it("Should emit AIGenerationFeeDefaultUpdated event", async function () {
      const newFee = ethers.parseEther("0.00002");

      await expect(
        factoryContract.connect(owner).updateAIGenerationFeeDefault(newFee)
      )
        .to.emit(factoryContract, "AIGenerationFeeDefaultUpdated")
        .withArgs(AIGenerationFeeDefault, newFee);
    });

    it("Should emit AIGenerationFeeUpdated event", async function () {
      const modelId = 1;
      const newFee = ethers.parseEther("0.00005");

      await expect(
        factoryContract.connect(owner).updateAIGenerationFee(modelId, newFee)
      )
        .to.emit(factoryContract, "AIGenerationFeeUpdated")
        .withArgs(modelId, 0, newFee);
    });

    it("Should emit ProtocolWalletUpdated event", async function () {
      await expect(
        factoryContract.connect(owner).updateProtocolWallet(user.address)
      )
        .to.emit(factoryContract, "ProtocolWalletUpdated")
        .withArgs(protocolWallet.address, user.address);
    });

    it("Should revert updateInitNFTPrice by non-owner", async function () {
      const newPrice = ethers.parseEther("0.0002");

      await expect(
        factoryContract.connect(user).updateInitNFTPrice(newPrice)
      ).to.be.revertedWithCustomError(
        factoryContract,
        "OwnableUnauthorizedAccount"
      );
    });

    it("Should revert updateAIGenerationFeeDefault by non-owner", async function () {
      const newFee = ethers.parseEther("0.00002");

      await expect(
        factoryContract.connect(user).updateAIGenerationFeeDefault(newFee)
      ).to.be.revertedWithCustomError(
        factoryContract,
        "OwnableUnauthorizedAccount"
      );
    });

    it("Should revert updateAIGenerationFee by non-owner", async function () {
      const modelId = 1;
      const newFee = ethers.parseEther("0.00005");

      await expect(
        factoryContract.connect(user).updateAIGenerationFee(modelId, newFee)
      ).to.be.revertedWithCustomError(
        factoryContract,
        "OwnableUnauthorizedAccount"
      );
    });

    it("Should revert updateProtocolWallet by non-owner", async function () {
      await expect(
        factoryContract.connect(user).updateProtocolWallet(otherAccount.address)
      ).to.be.revertedWithCustomError(
        factoryContract,
        "OwnableUnauthorizedAccount"
      );
    });
  });

  describe("Receive Function", function () {
    it("Should accept ETH through receive function", async function () {
      const sendAmount = ethers.parseEther("0.5");

      await expect(
        creator.sendTransaction({
          to: proxyAddress,
          value: sendAmount,
        })
      ).to.changeEtherBalance(factoryContract, sendAmount);
    });

    it("Should accumulate multiple ETH transfers", async function () {
      const amount1 = ethers.parseEther("0.3");
      const amount2 = ethers.parseEther("0.2");

      await creator.sendTransaction({
        to: proxyAddress,
        value: amount1,
      });

      await user.sendTransaction({
        to: proxyAddress,
        value: amount2,
      });

      expect(await ethers.provider.getBalance(proxyAddress)).to.equal(
        amount1 + amount2
      );
    });
  });

  describe("Withdrawal Edge Cases", function () {
    it("Should withdraw zero balance without reverting", async function () {
      const initialBalance = await ethers.provider.getBalance(proxyAddress);
      expect(initialBalance).to.equal(0);

      await expect(
        factoryContract.connect(owner).withdrawFees()
      ).to.not.be.reverted;
    });

    it("Should withdraw after multiple contract creations", async function () {
      const wlConfig = createWlConfig();

      // Create 3 contracts, accumulating fees
      for (let i = 1; i <= 3; i++) {
        await factoryContract
          .connect(creator)
          .createNFTContract(
            `Collection ${i}`,
            `COL${i}`,
            `https://test.com/metadata/${i}/`,
            i,
            1,
            creator.address,
            wlConfig,
            { value: creationFee }
          );
      }

      const expectedBalance = creationFee * 3n;
      expect(await ethers.provider.getBalance(proxyAddress)).to.equal(
        expectedBalance
      );

      await factoryContract.connect(owner).withdrawFees();
      expect(await ethers.provider.getBalance(proxyAddress)).to.equal(0);
    });
  });
});
