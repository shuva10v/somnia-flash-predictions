import { createPublicClient, createWalletClient, http, parseAbi, parseEther, formatEther, type Hex, encodeFunctionData, decodeFunctionResult } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import * as dotenv from "dotenv";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, "../.env") });

const RPC_URL = process.env.RPC_URL!;
const MARKET_ADDRESS = process.env.MARKET_ADDRESS as Hex;

const chain = {
  id: 50312,
  name: "Somnia Testnet",
  nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });

const marketAbi = parseAbi([
  "function predict(uint256 roundId, uint8 direction) external payable",
  "function currentRoundId() view returns (uint256)",
  "function getRoundInfo(uint256 roundId) view returns ((uint256 roundId, uint256 openBlock, uint256 commitDeadlineBlock, uint256 revealDeadlineBlock, uint256 openPrice, uint256 closePrice, uint8 phase, uint8 result, uint256 totalStake, uint256 winnerCount, uint256 participantCount))",
  "function roundManager() view returns (address)",
  "function owner() view returns (address)",
]);

// Load first wallet
const wallets = JSON.parse(readFileSync(resolve(__dirname, "wallets.json"), "utf-8"));
const wallet0 = wallets[0];
const account = privateKeyToAccount(wallet0.privateKey as Hex);

const walletClient = createWalletClient({
  account,
  chain,
  transport: http(RPC_URL),
});

async function main() {
  console.log("=== Debug Agent Predict ===");
  console.log(`Agent address: ${account.address}`);
  console.log(`Market address: ${MARKET_ADDRESS}`);

  // Check balance
  const balance = await publicClient.getBalance({ address: account.address });
  console.log(`Balance: ${formatEther(balance)} STT`);

  // Check contract state
  const roundManager = await publicClient.readContract({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    functionName: "roundManager",
  });
  console.log(`RoundManager: ${roundManager}`);

  const owner = await publicClient.readContract({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    functionName: "owner",
  });
  console.log(`Owner: ${owner}`);

  // Check current round
  const currentRoundId = await publicClient.readContract({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    functionName: "currentRoundId",
  });
  console.log(`\nCurrent round: ${currentRoundId}`);

  if (currentRoundId === 0n) {
    console.log("No rounds yet.");
    return;
  }

  // Get round info
  const info = await publicClient.readContract({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    functionName: "getRoundInfo",
    args: [currentRoundId],
  });

  const phaseNames = ["INACTIVE", "COMMIT", "REVEAL", "RESOLVED"];
  console.log(`Round phase: ${phaseNames[Number(info.phase)]} (${info.phase})`);
  console.log(`Open price: ${info.openPrice}`);
  console.log(`Open block: ${info.openBlock}`);
  console.log(`Commit deadline block: ${info.commitDeadlineBlock}`);
  console.log(`Reveal deadline block: ${info.revealDeadlineBlock}`);
  console.log(`Participants: ${info.participantCount}`);
  console.log(`Total stake: ${formatEther(info.totalStake)}`);

  // Current block
  const blockNum = await publicClient.getBlockNumber();
  console.log(`Current block: ${blockNum}`);
  console.log(`Blocks past commit deadline: ${Number(blockNum) - Number(info.commitDeadlineBlock)}`);

  if (Number(info.phase) !== 1) {
    console.log("\nRound is NOT in COMMIT phase. Cannot predict.");
    return;
  }

  // Try eth_call to get revert reason
  console.log("\n--- eth_call to get revert reason ---");
  const calldata = encodeFunctionData({
    abi: marketAbi,
    functionName: "predict",
    args: [currentRoundId, 1],
  });

  try {
    const result = await publicClient.call({
      to: MARKET_ADDRESS,
      data: calldata,
      value: parseEther("0.01"),
      account: account.address,
      gas: 200_000n,
    });
    console.log("eth_call succeeded:", result);
  } catch (err: any) {
    console.error("eth_call FAILED:");
    console.error("  Full error:", JSON.stringify(err, Object.getOwnPropertyNames(err), 2).slice(0, 1000));
  }
}

main().catch(console.error);
