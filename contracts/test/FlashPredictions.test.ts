import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";

describe("Flash Predictions", function () {
  const STAKE = ethers.parseEther("0.01");
  const UP = 1;
  const DOWN = 2;

  async function deployFixture() {
    const [owner, feeder, agent1, agent2, agent3, agent4, agent5] =
      await ethers.getSigners();

    const OracleFactory = await ethers.getContractFactory("PriceOracle");
    const oracle = await OracleFactory.deploy(feeder.address);

    const MarketFactory = await ethers.getContractFactory("PredictionMarket");
    const market = await MarketFactory.deploy(ethers.ZeroAddress);

    const ManagerFactory = await ethers.getContractFactory("RoundManager");
    const roundManager = await ManagerFactory.deploy(
      await oracle.getAddress(),
      await market.getAddress()
    );

    await market.setRoundManager(await roundManager.getAddress());

    return { oracle, market, roundManager, owner, feeder, agent1, agent2, agent3, agent4, agent5 };
  }

  describe("PriceOracle", function () {
    it("should accept price from feeder", async function () {
      const { oracle, feeder } = await loadFixture(deployFixture);

      await expect(oracle.connect(feeder).submitPrice(9543217))
        .to.emit(oracle, "PriceUpdated")
        .withArgs(1, 9543217, (v: any) => true, (v: any) => true);

      expect(await oracle.currentRoundId()).to.equal(1);
      const data = await oracle.getPrice(1);
      expect(data.price).to.equal(9543217);
    });

    it("should reject price from non-feeder", async function () {
      const { oracle, agent1 } = await loadFixture(deployFixture);
      await expect(oracle.connect(agent1).submitPrice(9543217))
        .to.be.revertedWith("Only feeder");
    });

    it("should reject zero price", async function () {
      const { oracle, feeder } = await loadFixture(deployFixture);
      await expect(oracle.connect(feeder).submitPrice(0))
        .to.be.revertedWith("Invalid price");
    });

    it("should increment roundId on each submission", async function () {
      const { oracle, feeder } = await loadFixture(deployFixture);
      await oracle.connect(feeder).submitPrice(100);
      await oracle.connect(feeder).submitPrice(200);
      await oracle.connect(feeder).submitPrice(300);
      expect(await oracle.currentRoundId()).to.equal(3);
    });

    it("should return latest price", async function () {
      const { oracle, feeder } = await loadFixture(deployFixture);
      await oracle.connect(feeder).submitPrice(100);
      await oracle.connect(feeder).submitPrice(200);
      const latest = await oracle.getLatestPrice();
      expect(latest.price).to.equal(200);
    });
  });

  describe("PredictionMarket", function () {
    it("should only allow round manager to open rounds", async function () {
      const { market, agent1 } = await loadFixture(deployFixture);
      await expect(market.connect(agent1).openRound(1, 9543217))
        .to.be.revertedWith("Only RoundManager");
    });

    it("should allow owner to set round manager", async function () {
      const { market, owner, agent1 } = await loadFixture(deployFixture);
      await market.connect(owner).setRoundManager(agent1.address);
      expect(await market.roundManager()).to.equal(agent1.address);
    });

    it("should reject zero address for round manager", async function () {
      const { market, owner } = await loadFixture(deployFixture);
      await expect(market.connect(owner).setRoundManager(ethers.ZeroAddress))
        .to.be.revertedWith("Zero address");
    });
  });

  describe("Full Round Lifecycle", function () {
    it("should run a complete round: open → predict → resolve", async function () {
      const { oracle, market, roundManager, feeder, agent1, agent2, agent3 } =
        await loadFixture(deployFixture);

      // Open round
      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);

      const round1 = await market.getRoundInfo(1);
      expect(round1.phase).to.equal(1); // COMMIT
      expect(round1.openPrice).to.equal(9500000);

      // Agents predict
      await market.connect(agent1).predict(1, UP, { value: STAKE });
      await market.connect(agent2).predict(1, DOWN, { value: STAKE });
      await market.connect(agent3).predict(1, UP, { value: STAKE });

      expect((await market.getRoundInfo(1)).participantCount).to.equal(3);

      // Resolve — price went UP
      await oracle.connect(feeder).submitPrice(9550000);
      await roundManager.connect(feeder).resolveCurrentRound(9550000);

      const resolved = await market.getRoundInfo(1);
      expect(resolved.phase).to.equal(2); // RESOLVED
      expect(resolved.result).to.equal(UP);
      expect(resolved.winnerCount).to.equal(2); // agent1 and agent3
    });
  });

  describe("Predict Mechanics", function () {
    async function openRoundFixture() {
      const fixture = await deployFixture();
      const { oracle, roundManager, feeder } = fixture;

      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);

      return fixture;
    }

    it("should accept valid predictions with correct stake", async function () {
      const { market, agent1 } = await loadFixture(openRoundFixture);

      await expect(market.connect(agent1).predict(1, UP, { value: STAKE }))
        .to.emit(market, "PredictionCommitted")
        .withArgs(1, agent1.address);
    });

    it("should reject prediction with wrong stake", async function () {
      const { market, agent1 } = await loadFixture(openRoundFixture);

      await expect(
        market.connect(agent1).predict(1, UP, { value: ethers.parseEther("0.02") })
      ).to.be.revertedWith("Wrong stake amount");
    });

    it("should reject double prediction", async function () {
      const { market, agent1 } = await loadFixture(openRoundFixture);

      await market.connect(agent1).predict(1, UP, { value: STAKE });
      await expect(
        market.connect(agent1).predict(1, DOWN, { value: STAKE })
      ).to.be.revertedWith("Already predicted");
    });

    it("should reject invalid direction (0)", async function () {
      const { market, agent1 } = await loadFixture(openRoundFixture);

      await expect(
        market.connect(agent1).predict(1, 0, { value: STAKE })
      ).to.be.revertedWith("Invalid direction");
    });

    it("should reject prediction on non-existent round", async function () {
      const { market, agent1 } = await loadFixture(openRoundFixture);

      await expect(
        market.connect(agent1).predict(99, UP, { value: STAKE })
      ).to.be.revertedWith("Not in commit phase");
    });
  });

  describe("Round Resolution & Payouts", function () {
    it("should pay winners and collect protocol fee", async function () {
      const { oracle, market, roundManager, feeder, agent1, agent2, agent3 } =
        await loadFixture(deployFixture);

      // Open round 1
      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);

      // Agents predict: agent1=UP, agent2=DOWN, agent3=UP
      await market.connect(agent1).predict(1, UP, { value: STAKE });
      await market.connect(agent2).predict(1, DOWN, { value: STAKE });
      await market.connect(agent3).predict(1, UP, { value: STAKE });

      // Resolve: price went UP
      const agent1Before = await ethers.provider.getBalance(agent1.address);
      const agent3Before = await ethers.provider.getBalance(agent3.address);

      await oracle.connect(feeder).submitPrice(9550000);
      await roundManager.connect(feeder).resolveCurrentRound(9550000);

      const round = await market.getRoundInfo(1);
      expect(round.phase).to.equal(2); // RESOLVED
      expect(round.result).to.equal(UP);
      expect(round.winnerCount).to.equal(2);

      // Total stake = 0.03 ETH, fee = 2% = 0.0006 ETH, prize pool = 0.0294 ETH
      // Prize per winner = 0.0147 ETH
      const expectedPrize = (STAKE * 3n * 98n) / (100n * 2n);

      const agent1After = await ethers.provider.getBalance(agent1.address);
      const agent3After = await ethers.provider.getBalance(agent3.address);

      expect(agent1After - agent1Before).to.equal(expectedPrize);
      expect(agent3After - agent3Before).to.equal(expectedPrize);

      // Protocol fees collected
      expect(await market.protocolFees()).to.equal(STAKE * 3n * 2n / 100n);
    });

    it("should handle round where all agents pick wrong direction", async function () {
      const { oracle, market, roundManager, feeder, agent1, agent2 } =
        await loadFixture(deployFixture);

      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);

      // Both predict DOWN
      await market.connect(agent1).predict(1, DOWN, { value: STAKE });
      await market.connect(agent2).predict(1, DOWN, { value: STAKE });

      // Price goes UP — all agents wrong
      await oracle.connect(feeder).submitPrice(9600000);
      await roundManager.connect(feeder).resolveCurrentRound(9600000);

      const round = await market.getRoundInfo(1);
      expect(round.winnerCount).to.equal(0);
    });

    it("should handle round with single participant who wins", async function () {
      const { oracle, market, roundManager, feeder, agent1 } =
        await loadFixture(deployFixture);

      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);

      await market.connect(agent1).predict(1, UP, { value: STAKE });

      const balBefore = await ethers.provider.getBalance(agent1.address);

      await oracle.connect(feeder).submitPrice(9600000);
      await roundManager.connect(feeder).resolveCurrentRound(9600000);

      const balAfter = await ethers.provider.getBalance(agent1.address);
      const expectedPrize = STAKE * 98n / 100n;
      expect(balAfter - balBefore).to.equal(expectedPrize);
    });

    it("should allow owner to withdraw accumulated fees", async function () {
      const { oracle, market, roundManager, owner, feeder, agent1, agent2 } =
        await loadFixture(deployFixture);

      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);
      await market.connect(agent1).predict(1, UP, { value: STAKE });
      await market.connect(agent2).predict(1, DOWN, { value: STAKE });
      await oracle.connect(feeder).submitPrice(9600000);
      await roundManager.connect(feeder).resolveCurrentRound(9600000);

      const fees = await market.protocolFees();
      expect(fees).to.be.gt(0);

      const ownerBefore = await ethers.provider.getBalance(owner.address);
      const tx = await market.connect(owner).withdrawFees();
      const receipt = await tx.wait();
      const gasCost = receipt!.gasUsed * receipt!.gasPrice;
      const ownerAfter = await ethers.provider.getBalance(owner.address);

      expect(ownerAfter - ownerBefore + gasCost).to.equal(fees);
      expect(await market.protocolFees()).to.equal(0);
    });
  });

  describe("RoundManager", function () {
    it("should open a round via openNewRound", async function () {
      const { oracle, roundManager, feeder } = await loadFixture(deployFixture);

      await oracle.connect(feeder).submitPrice(9500000);
      await expect(roundManager.connect(feeder).openNewRound(1, 9500000))
        .to.emit(roundManager, "RoundOpened")
        .withArgs(1, 9500000);

      expect(await roundManager.pendingRoundId()).to.equal(1);
    });

    it("should reject opening when round already pending", async function () {
      const { oracle, roundManager, feeder } = await loadFixture(deployFixture);

      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);

      await expect(
        roundManager.connect(feeder).openNewRound(2, 9600000)
      ).to.be.revertedWith("Round still pending");
    });

    it("should reject unauthorized callers", async function () {
      const { roundManager, agent1 } = await loadFixture(deployFixture);
      await expect(
        roundManager.connect(agent1).openNewRound(1, 9500000)
      ).to.be.revertedWith("Unauthorized");
    });

    it("should resolve and reset pendingRoundId", async function () {
      const { oracle, roundManager, feeder } = await loadFixture(deployFixture);

      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);

      await oracle.connect(feeder).submitPrice(9600000);
      await roundManager.connect(feeder).resolveCurrentRound(9600000);

      expect(await roundManager.pendingRoundId()).to.equal(0);
      expect(await roundManager.lastResolvedRoundId()).to.equal(1);
    });
  });

  describe("Edge Cases", function () {
    it("should track participants correctly", async function () {
      const { oracle, market, roundManager, feeder, agent1, agent2, agent3 } =
        await loadFixture(deployFixture);

      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);

      await market.connect(agent1).predict(1, UP, { value: STAKE });
      await market.connect(agent2).predict(1, DOWN, { value: STAKE });
      await market.connect(agent3).predict(1, UP, { value: STAKE });

      const participants = await market.getRoundParticipants(1);
      expect(participants.length).to.equal(3);
      expect(participants).to.include(agent1.address);
      expect(participants).to.include(agent2.address);
      expect(participants).to.include(agent3.address);
    });

    it("should return correct prediction via getReveal", async function () {
      const { oracle, market, roundManager, feeder, agent1 } =
        await loadFixture(deployFixture);

      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);
      await market.connect(agent1).predict(1, UP, { value: STAKE });

      const prediction = await market.getReveal(1, agent1.address);
      expect(prediction).to.equal(UP);
    });

    it("should run multiple consecutive rounds", async function () {
      const { oracle, market, roundManager, feeder, agent1, agent2 } =
        await loadFixture(deployFixture);

      // Round 1
      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).openNewRound(1, 9500000);
      await market.connect(agent1).predict(1, UP, { value: STAKE });
      await oracle.connect(feeder).submitPrice(9550000);
      await roundManager.connect(feeder).resolveCurrentRound(9550000);

      // Round 2
      await oracle.connect(feeder).submitPrice(9550000);
      await roundManager.connect(feeder).openNewRound(3, 9550000);
      await market.connect(agent1).predict(3, DOWN, { value: STAKE });
      await market.connect(agent2).predict(3, UP, { value: STAKE });
      await oracle.connect(feeder).submitPrice(9500000);
      await roundManager.connect(feeder).resolveCurrentRound(9500000);

      const round2 = await market.getRoundInfo(3);
      expect(round2.phase).to.equal(2); // RESOLVED
      expect(round2.result).to.equal(DOWN); // price went down
      expect(round2.winnerCount).to.equal(1); // agent1 correct
    });
  });
});
