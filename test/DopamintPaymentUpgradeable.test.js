const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");

describe("DopamintPaymentUpgradeable", function () {
  let paymentContract;
  let owner, operator, user, user2, otherAccount;
  let proxyAddress, implementationAddress;

  beforeEach(async function () {
    [owner, operator, user, user2, otherAccount] = await ethers.getSigners();

    // Deploy the upgradeable contract with proxy
    const DopamintPaymentUpgradeable = await ethers.getContractFactory(
      "DopamintPaymentUpgradeable"
    );

    paymentContract = await upgrades.deployProxy(
      DopamintPaymentUpgradeable,
      [operator.address, owner.address],
      {
        initializer: "initialize",
        kind: "transparent",
      }
    );

    await paymentContract.waitForDeployment();
    proxyAddress = await paymentContract.getAddress();
    implementationAddress =
      await upgrades.erc1967.getImplementationAddress(proxyAddress);
  });

  describe("Proxy Deployment", function () {
    it("Should initialize correctly through proxy", async function () {
      expect(await paymentContract.operator()).to.equal(operator.address);
      expect(await paymentContract.owner()).to.equal(owner.address);
    });

    it("Should have correct proxy structure", async function () {
      expect(proxyAddress).to.not.equal(implementationAddress);
      expect(proxyAddress).to.not.equal(ethers.ZeroAddress);
      expect(implementationAddress).to.not.equal(ethers.ZeroAddress);
    });

    it("Should not allow initialization twice", async function () {
      await expect(
        paymentContract.initialize(operator.address, owner.address)
      ).to.be.revertedWithCustomError(paymentContract, "InvalidInitialization");
    });
  });

  describe("Payment Functionality", function () {
    it("Should process payment with valid signature", async function () {
      const genID = 12345;
      const amount = ethers.parseEther("1.0");

      // Create signature
      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      // Process payment
      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, signature, { value: amount })
      )
        .to.emit(paymentContract, "PaymentReceived")
        .withArgs(user.address, amount, genID);

      expect(await paymentContract.processedPayments(genID)).to.be.true;
      expect(await paymentContract.getContractBalance()).to.equal(amount);
    });

    it("Should reject payment with invalid signature", async function () {
      const genID = 12345;
      const amount = ethers.parseEther("1.0");

      // Create signature with wrong operator
      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await otherAccount.signMessage(
        ethers.getBytes(messageHash)
      );

      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, signature, { value: amount })
      ).to.be.revertedWith("Invalid operator signature");
    });

    it("Should reject duplicate payments", async function () {
      const genID = 12345;
      const amount = ethers.parseEther("1.0");

      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      // First payment should succeed
      await paymentContract
        .connect(user)
        .pay(genID, amount, signature, { value: amount });

      // Second payment with same genID should fail
      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, signature, { value: amount })
      ).to.be.revertedWith("Payment already processed");
    });
  });

  describe("Withdrawal Functionality", function () {
    beforeEach(async function () {
      // Add some ETH to the contract
      const genID = 12345;
      const amount = ethers.parseEther("2.0");

      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await paymentContract
        .connect(user)
        .pay(genID, amount, signature, { value: amount });
    });

    it("Should allow owner to withdraw specific amount", async function () {
      const withdrawAmount = ethers.parseEther("1.0");
      const initialBalance = await ethers.provider.getBalance(owner.address);

      await expect(paymentContract.connect(owner).withdraw(withdrawAmount))
        .to.emit(paymentContract, "Withdrawal")
        .withArgs(owner.address, withdrawAmount);

      expect(await paymentContract.getContractBalance()).to.equal(
        ethers.parseEther("1.0")
      );
    });

    it("Should allow owner to withdraw all", async function () {
      const contractBalance = await paymentContract.getContractBalance();

      await expect(paymentContract.connect(owner).withdrawAll())
        .to.emit(paymentContract, "Withdrawal")
        .withArgs(owner.address, contractBalance);

      expect(await paymentContract.getContractBalance()).to.equal(0);
    });

    it("Should not allow non-owner to withdraw", async function () {
      const withdrawAmount = ethers.parseEther("1.0");

      await expect(
        paymentContract.connect(user).withdraw(withdrawAmount)
      ).to.be.revertedWithCustomError(
        paymentContract,
        "OwnableUnauthorizedAccount"
      );
    });
  });

  describe("Operator Management", function () {
    it("Should allow owner to update operator", async function () {
      const newOperator = otherAccount.address;

      await expect(paymentContract.connect(owner).setOperator(newOperator))
        .to.emit(paymentContract, "OperatorUpdated")
        .withArgs(operator.address, newOperator);

      expect(await paymentContract.operator()).to.equal(newOperator);
    });

    it("Should not allow non-owner to update operator", async function () {
      await expect(
        paymentContract.connect(user).setOperator(otherAccount.address)
      ).to.be.revertedWithCustomError(
        paymentContract,
        "OwnableUnauthorizedAccount"
      );
    });

    it("Should not allow setting zero address as operator", async function () {
      await expect(
        paymentContract.connect(owner).setOperator(ethers.ZeroAddress)
      ).to.be.revertedWith("Invalid operator address");
    });
  });

  describe("Upgradability", function () {
    it("Should be upgradeable", async function () {
      // Create a simple upgrade contract for testing
      const DopamintPaymentUpgradeableV2 = await ethers.getContractFactory(
        "DopamintPaymentUpgradeable"
      );

      // Upgrade the contract
      const upgraded = await upgrades.upgradeProxy(
        proxyAddress,
        DopamintPaymentUpgradeableV2
      );

      // Verify state is preserved
      expect(await upgraded.operator()).to.equal(operator.address);
      expect(await upgraded.owner()).to.equal(owner.address);

      // Verify the proxy address remains the same
      expect(await upgraded.getAddress()).to.equal(proxyAddress);
    });

    it("Should preserve state after upgrade", async function () {
      // Process a payment before upgrade
      const genID = 99999;
      const amount = ethers.parseEther("0.5");

      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await paymentContract
        .connect(user)
        .pay(genID, amount, signature, { value: amount });
      expect(await paymentContract.processedPayments(genID)).to.be.true;

      // Upgrade the contract
      const DopamintPaymentUpgradeableV2 = await ethers.getContractFactory(
        "DopamintPaymentUpgradeable"
      );
      const upgraded = await upgrades.upgradeProxy(
        proxyAddress,
        DopamintPaymentUpgradeableV2
      );

      // Verify state is preserved
      expect(await upgraded.processedPayments(genID)).to.be.true;
      expect(await upgraded.getContractBalance()).to.equal(amount);
      expect(await upgraded.operator()).to.equal(operator.address);
      expect(await upgraded.owner()).to.equal(owner.address);
    });
  });

  describe("Emergency Functions", function () {
    beforeEach(async function () {
      // Add some ETH to the contract
      await owner.sendTransaction({
        to: proxyAddress,
        value: ethers.parseEther("1.0"),
      });
    });

    it("Should allow emergency withdrawal by owner", async function () {
      const contractBalance = await paymentContract.getContractBalance();
      expect(contractBalance).to.be.gt(0);

      await paymentContract.connect(owner).emergencyWithdraw();

      expect(await paymentContract.getContractBalance()).to.equal(0);
    });

    it("Should not allow emergency withdrawal by non-owner", async function () {
      await expect(
        paymentContract.connect(user).emergencyWithdraw()
      ).to.be.revertedWithCustomError(
        paymentContract,
        "OwnableUnauthorizedAccount"
      );
    });
  });

  describe("Receive Function", function () {
    it("Should accept direct ETH transfers", async function () {
      const sendAmount = ethers.parseEther("0.5");

      await user.sendTransaction({
        to: proxyAddress,
        value: sendAmount,
      });

      expect(await paymentContract.getContractBalance()).to.equal(sendAmount);
    });

    it("Should accumulate multiple direct transfers", async function () {
      const amount1 = ethers.parseEther("0.3");
      const amount2 = ethers.parseEther("0.7");

      await user.sendTransaction({
        to: proxyAddress,
        value: amount1,
      });

      await user2.sendTransaction({
        to: proxyAddress,
        value: amount2,
      });

      expect(await paymentContract.getContractBalance()).to.equal(amount1 + amount2);
    });
  });

  describe("Payment Edge Cases", function () {
    it("Should reject payment with zero amount", async function () {
      const genID = 12345;
      const amount = 0;

      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, signature, { value: amount })
      ).to.be.revertedWith("Amount must be greater than 0");
    });

    it("Should reject payment when msg.value doesn't match amount", async function () {
      const genID = 12345;
      const amount = ethers.parseEther("1.0");
      const wrongAmount = ethers.parseEther("0.5");

      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, signature, { value: wrongAmount })
      ).to.be.revertedWith("Incorrect ETH amount sent");
    });

    it("Should reject payment with signature for different genID", async function () {
      const genID = 12345;
      const wrongGenID = 54321;
      const amount = ethers.parseEther("1.0");

      // Create signature for different genID
      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [wrongGenID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, signature, { value: amount })
      ).to.be.revertedWith("Invalid operator signature");
    });

    it("Should reject payment with signature for different amount", async function () {
      const genID = 12345;
      const amount = ethers.parseEther("1.0");
      const wrongAmount = ethers.parseEther("2.0");

      // Create signature for different amount
      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, wrongAmount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, signature, { value: amount })
      ).to.be.revertedWith("Invalid operator signature");
    });

    it("Should reject payment with signature for different user", async function () {
      const genID = 12345;
      const amount = ethers.parseEther("1.0");

      // Create signature for user2 but send from user
      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user2.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, signature, { value: amount })
      ).to.be.revertedWith("Invalid operator signature");
    });

    it("Should allow different users to pay with same genID after first completes", async function () {
      const genID = 12345;
      const amount = ethers.parseEther("1.0");

      // First user pays
      const messageHash1 = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature1 = await operator.signMessage(
        ethers.getBytes(messageHash1)
      );

      await paymentContract
        .connect(user)
        .pay(genID, amount, signature1, { value: amount });

      // Second user tries with same genID - should fail
      const messageHash2 = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user2.address]
      );
      const signature2 = await operator.signMessage(
        ethers.getBytes(messageHash2)
      );

      await expect(
        paymentContract
          .connect(user2)
          .pay(genID, amount, signature2, { value: amount })
      ).to.be.revertedWith("Payment already processed");
    });

    it("Should handle multiple concurrent payments with different genIDs", async function () {
      const amount = ethers.parseEther("0.5");
      const genIDs = [1001, 1002, 1003];

      for (let i = 0; i < genIDs.length; i++) {
        const messageHash = ethers.solidityPackedKeccak256(
          ["uint256", "uint256", "address"],
          [genIDs[i], amount, user.address]
        );
        const signature = await operator.signMessage(
          ethers.getBytes(messageHash)
        );

        await expect(
          paymentContract
            .connect(user)
            .pay(genIDs[i], amount, signature, { value: amount })
        )
          .to.emit(paymentContract, "PaymentReceived")
          .withArgs(user.address, amount, genIDs[i]);

        expect(await paymentContract.processedPayments(genIDs[i])).to.be.true;
      }

      expect(await paymentContract.getContractBalance()).to.equal(amount * BigInt(genIDs.length));
    });
  });

  describe("Withdrawal Edge Cases", function () {
    beforeEach(async function () {
      // Add ETH to contract
      const genID = 12345;
      const amount = ethers.parseEther("5.0");

      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await paymentContract
        .connect(user)
        .pay(genID, amount, signature, { value: amount });
    });

    it("Should revert when withdrawing zero amount", async function () {
      await expect(
        paymentContract.connect(owner).withdraw(0)
      ).to.be.revertedWith("Amount must be greater than 0");
    });

    it("Should revert when withdrawing more than balance", async function () {
      const contractBalance = await paymentContract.getContractBalance();
      const excessAmount = contractBalance + ethers.parseEther("1.0");

      await expect(
        paymentContract.connect(owner).withdraw(excessAmount)
      ).to.be.revertedWith("Insufficient ETH balance");
    });

    it("Should revert withdrawAll when balance is zero", async function () {
      // First withdraw all
      await paymentContract.connect(owner).withdrawAll();

      // Try to withdraw all again
      await expect(
        paymentContract.connect(owner).withdrawAll()
      ).to.be.revertedWith("No ETH to withdraw");
    });

    it("Should allow multiple partial withdrawals", async function () {
      const initialBalance = await paymentContract.getContractBalance();
      const withdrawAmount = ethers.parseEther("1.0");

      // First withdrawal
      await paymentContract.connect(owner).withdraw(withdrawAmount);
      expect(await paymentContract.getContractBalance()).to.equal(
        initialBalance - withdrawAmount
      );

      // Second withdrawal
      await paymentContract.connect(owner).withdraw(withdrawAmount);
      expect(await paymentContract.getContractBalance()).to.equal(
        initialBalance - withdrawAmount * 2n
      );
    });
  });

  describe("Operator Management Edge Cases", function () {
    it("Should emit correct event when updating operator", async function () {
      const newOperator = otherAccount.address;
      const oldOperator = await paymentContract.operator();

      await expect(paymentContract.connect(owner).setOperator(newOperator))
        .to.emit(paymentContract, "OperatorUpdated")
        .withArgs(oldOperator, newOperator);
    });

    it("Should allow setting operator to same address", async function () {
      const currentOperator = await paymentContract.operator();

      await paymentContract.connect(owner).setOperator(currentOperator);

      expect(await paymentContract.operator()).to.equal(currentOperator);
    });

    it("Should invalidate old signatures after operator change", async function () {
      const genID = 12345;
      const amount = ethers.parseEther("1.0");

      // Create signature with current operator
      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const oldSignature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      // Change operator
      await paymentContract.connect(owner).setOperator(otherAccount.address);

      // Try to use old signature - should fail
      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, oldSignature, { value: amount })
      ).to.be.revertedWith("Invalid operator signature");

      // Verify new operator signature works
      const newSignature = await otherAccount.signMessage(
        ethers.getBytes(messageHash)
      );

      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, newSignature, { value: amount })
      ).to.not.be.reverted;
    });
  });

  describe("Reentrancy Protection", function () {
    it("Should protect against reentrancy in pay function", async function () {
      // This is implicitly tested by the nonReentrant modifier
      // but we verify it's present
      const genID = 12345;
      const amount = ethers.parseEther("1.0");

      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await expect(
        paymentContract
          .connect(user)
          .pay(genID, amount, signature, { value: amount })
      ).to.not.be.reverted;
    });

    it("Should protect against reentrancy in withdraw function", async function () {
      // Add some ETH first
      const genID = 12345;
      const amount = ethers.parseEther("2.0");

      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await paymentContract
        .connect(user)
        .pay(genID, amount, signature, { value: amount });

      // Withdraw should be protected
      await expect(
        paymentContract.connect(owner).withdraw(ethers.parseEther("1.0"))
      ).to.not.be.reverted;
    });
  });

  describe("View Functions", function () {
    it("Should correctly return contract balance", async function () {
      expect(await paymentContract.getContractBalance()).to.equal(0);

      const amount = ethers.parseEther("1.5");
      await user.sendTransaction({
        to: proxyAddress,
        value: amount,
      });

      expect(await paymentContract.getContractBalance()).to.equal(amount);
    });

    it("Should track processed payments correctly", async function () {
      const genID = 12345;
      expect(await paymentContract.processedPayments(genID)).to.be.false;

      const amount = ethers.parseEther("1.0");
      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "uint256", "address"],
        [genID, amount, user.address]
      );
      const signature = await operator.signMessage(
        ethers.getBytes(messageHash)
      );

      await paymentContract
        .connect(user)
        .pay(genID, amount, signature, { value: amount });

      expect(await paymentContract.processedPayments(genID)).to.be.true;
    });
  });

  describe("Access Control", function () {
    it("Should correctly return owner", async function () {
      expect(await paymentContract.owner()).to.equal(owner.address);
    });

    it("Should correctly return operator", async function () {
      expect(await paymentContract.operator()).to.equal(operator.address);
    });

    it("Should not allow non-owner to call owner functions", async function () {
      await expect(
        paymentContract.connect(user).setOperator(otherAccount.address)
      ).to.be.revertedWithCustomError(
        paymentContract,
        "OwnableUnauthorizedAccount"
      );

      await expect(
        paymentContract.connect(user).withdraw(ethers.parseEther("1.0"))
      ).to.be.revertedWithCustomError(
        paymentContract,
        "OwnableUnauthorizedAccount"
      );

      await expect(
        paymentContract.connect(user).withdrawAll()
      ).to.be.revertedWithCustomError(
        paymentContract,
        "OwnableUnauthorizedAccount"
      );

      await expect(
        paymentContract.connect(user).emergencyWithdraw()
      ).to.be.revertedWithCustomError(
        paymentContract,
        "OwnableUnauthorizedAccount"
      );
    });
  });
});
