import { ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with:", deployer.address);
  console.log("Balance:", ethers.formatEther(await ethers.provider.getBalance(deployer.address)), "STT");

  // 1. Deploy PriceOracle (feeder = deployer)
  const Oracle = await ethers.getContractFactory("PriceOracle");
  const oracle = await Oracle.deploy(deployer.address);
  await oracle.waitForDeployment();
  const oracleAddr = await oracle.getAddress();
  console.log("PriceOracle deployed:", oracleAddr);

  // 2. Deploy PredictionMarket (roundManager set later)
  const Market = await ethers.getContractFactory("PredictionMarket");
  const market = await Market.deploy(ethers.ZeroAddress);
  await market.waitForDeployment();
  const marketAddr = await market.getAddress();
  console.log("PredictionMarket deployed:", marketAddr);

  // 3. Deploy RoundManager
  const Manager = await ethers.getContractFactory("RoundManager");
  const roundManager = await Manager.deploy(oracleAddr, marketAddr);
  await roundManager.waitForDeployment();
  const managerAddr = await roundManager.getAddress();
  console.log("RoundManager deployed:", managerAddr);

  // 4. Wire RoundManager into PredictionMarket
  const tx = await market.setRoundManager(managerAddr);
  await tx.wait();
  console.log("RoundManager set on PredictionMarket");

  console.log("\n--- Deployed Addresses ---");
  console.log(`ORACLE_ADDRESS=${oracleAddr}`);
  console.log(`MARKET_ADDRESS=${marketAddr}`);
  console.log(`ROUND_MANAGER_ADDRESS=${managerAddr}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
