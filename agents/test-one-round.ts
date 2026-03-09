/**
 * One-shot test: opens a round, one agent predicts, resolves round.
 * Validates the entire flow end-to-end with minimal gas.
 */
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  parseEther,
  formatEther,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import * as dotenv from "dotenv";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, "../.env") });

const RPC_URL = process.env.RPC_URL!;
const PRIVATE_KEY = process.env.PRIVATE_KEY as Hex; // feeder/deployer
const ORACLE_ADDRESS = process.env.ORACLE_ADDRESS as Hex;
const MARKET_ADDRESS = process.env.MARKET_ADDRESS as Hex;
const ROUND_MANAGER_ADDRESS = process.env.ROUND_MANAGER_ADDRESS as Hex;

const chain = {
  id: 50312,
  name: "Somnia Testnet",
  nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });

// Feeder wallet (opens/resolves rounds)
const feederAccount = privateKeyToAccount(PRIVATE_KEY);
const feederWallet = createWalletClient({ account: feederAccount, chain, transport: http(RPC_URL) });

// Agent wallet (predicts)
const wallets = JSON.parse(readFileSync(resolve(__dirname, "wallets.json"), "utf-8"));
const agentAccount = privateKeyToAccount(wallets[0].privateKey as Hex);
const agentWallet = createWalletClient({ account: agentAccount, chain, transport: http(RPC_URL) });

const oracleAbi = parseAbi([
  "function submitPrice(uint256 price) external",
  "function currentRoundId() view returns (uint256)",
]);

const roundManagerAbi = parseAbi([
  "function openNewRound(uint256 oracleRoundId, uint256 price) external",
  "function resolveCurrentRound(uint256 closePrice) external",
  "function pendingRoundId() view returns (uint256)",
]);

const marketAbi = parseAbi([
  "function predict(uint256 roundId, uint8 direction) external payable",
  "function currentRoundId() view returns (uint256)",
  "function getRoundInfo(uint256 roundId) view returns ((uint256 roundId, uint256 openBlock, uint256 commitDeadlineBlock, uint256 revealDeadlineBlock, uint256 openPrice, uint256 closePrice, uint8 phase, uint8 result, uint256 totalStake, uint256 winnerCount, uint256 participantCount))",
]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log("=== One-Shot Round Test ===\n");
  console.log(`Feeder:  ${feederAccount.address}`);
  console.log(`Agent:   ${agentAccount.address}`);
  console.log(`Oracle:  ${ORACLE_ADDRESS}`);
  console.log(`Market:  ${MARKET_ADDRESS}`);
  console.log(`Manager: ${ROUND_MANAGER_ADDRESS}\n`);

  const feederBal = await publicClient.getBalance({ address: feederAccount.address });
  const agentBal = await publicClient.getBalance({ address: agentAccount.address });
  console.log(`Feeder balance: ${formatEther(feederBal)} STT`);
  console.log(`Agent balance:  ${formatEther(agentBal)} STT\n`);

  // Clean up any pending round
  try {
    const pending = await publicClient.readContract({
      address: ROUND_MANAGER_ADDRESS,
      abi: roundManagerAbi,
      functionName: "pendingRoundId",
    });
    if (Number(pending) > 0) {
      console.log(`Cleaning stale round #${pending}...`);
      const hash = await feederWallet.writeContract({
        address: ROUND_MANAGER_ADDRESS,
        abi: roundManagerAbi,
        functionName: "resolveCurrentRound",
        args: [BigInt(1)],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      console.log("Cleaned.\n");
    }
  } catch (err: any) {
    console.log(`No pending round: ${err.shortMessage || err.message?.slice(0, 60)}\n`);
  }

  // Determine next roundId
  const oracleRoundId = await publicClient.readContract({
    address: ORACLE_ADDRESS,
    abi: oracleAbi,
    functionName: "currentRoundId",
  });
  const roundId = Number(oracleRoundId) + 1;
  const openPrice = 8500000; // fake BTC price: $85,000.00

  // === STEP 1: Submit price + open round ===
  console.log(`--- Step 1: Open round #${roundId} ---`);
  try {
    let hash = await feederWallet.writeContract({
      address: ORACLE_ADDRESS,
      abi: oracleAbi,
      functionName: "submitPrice",
      args: [BigInt(openPrice)],
    });
    let receipt = await publicClient.waitForTransactionReceipt({ hash });
    console.log(`  submitPrice: ${receipt.status} (gas: ${receipt.gasUsed})`);

    hash = await feederWallet.writeContract({
      address: ROUND_MANAGER_ADDRESS,
      abi: roundManagerAbi,
      functionName: "openNewRound",
      args: [BigInt(roundId), BigInt(openPrice)],
    });
    receipt = await publicClient.waitForTransactionReceipt({ hash });
    console.log(`  openNewRound: ${receipt.status} (gas: ${receipt.gasUsed})`);
  } catch (err: any) {
    console.error(`  FAILED: ${err.shortMessage || err.message?.slice(0, 200)}`);
    return;
  }

  // Verify round state
  const info1 = await publicClient.readContract({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    functionName: "getRoundInfo",
    args: [BigInt(roundId)],
  });
  const phaseNames = ["INACTIVE", "COMMIT", "REVEAL", "RESOLVED"];
  console.log(`  Round phase: ${phaseNames[Number(info1.phase)]}`);
  console.log(`  Open price: ${info1.openPrice}\n`);

  // === STEP 2: Agent predicts ===
  console.log(`--- Step 2: Agent predicts UP ---`);
  try {
    const hash = await agentWallet.writeContract({
      address: MARKET_ADDRESS,
      abi: marketAbi,
      functionName: "predict",
      args: [BigInt(roundId), 1], // UP
      value: parseEther("0.01"),
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    console.log(`  predict: ${receipt.status} (gas: ${receipt.gasUsed})`);
  } catch (err: any) {
    console.error(`  FAILED: ${err.shortMessage || err.message?.slice(0, 200)}`);
    return;
  }

  // Verify participants
  const info2 = await publicClient.readContract({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    functionName: "getRoundInfo",
    args: [BigInt(roundId)],
  });
  console.log(`  Participants: ${info2.participantCount}`);
  console.log(`  Total stake: ${formatEther(info2.totalStake)} STT\n`);

  // === STEP 3: Resolve round ===
  const closePrice = openPrice + 100; // price went UP by $1
  console.log(`--- Step 3: Resolve round (close=${closePrice}, UP) ---`);
  try {
    let hash = await feederWallet.writeContract({
      address: ORACLE_ADDRESS,
      abi: oracleAbi,
      functionName: "submitPrice",
      args: [BigInt(closePrice)],
    });
    await publicClient.waitForTransactionReceipt({ hash });

    hash = await feederWallet.writeContract({
      address: ROUND_MANAGER_ADDRESS,
      abi: roundManagerAbi,
      functionName: "resolveCurrentRound",
      args: [BigInt(closePrice)],
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    console.log(`  resolveCurrentRound: ${receipt.status} (gas: ${receipt.gasUsed})`);
  } catch (err: any) {
    console.error(`  FAILED: ${err.shortMessage || err.message?.slice(0, 200)}`);
    return;
  }

  // Final state
  const info3 = await publicClient.readContract({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    functionName: "getRoundInfo",
    args: [BigInt(roundId)],
  });
  const resultDir = Number(info3.result) === 1 ? "UP" : "DOWN";
  console.log(`  Result: ${resultDir}`);
  console.log(`  Winners: ${info3.winnerCount}/${info3.participantCount}`);
  console.log(`  Close price: ${info3.closePrice}\n`);

  // Check agent balance after payout
  const agentBalAfter = await publicClient.getBalance({ address: agentAccount.address });
  const diff = agentBalAfter - agentBal;
  console.log(`Agent balance after: ${formatEther(agentBalAfter)} STT (${diff >= 0n ? "+" : ""}${formatEther(diff)} STT)`);
  console.log("\n=== TEST COMPLETE ===");
}

main().catch(console.error);
