import { createPublicClient, createWalletClient, http, parseAbi, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { WebSocket } from "ws";
import * as dotenv from "dotenv";

dotenv.config({ path: "../.env" });

// --- Config ---
const RPC_URL = process.env.RPC_URL || "https://dream-rpc.somnia.network";
const PRIVATE_KEY = process.env.PRIVATE_KEY as `0x${string}`;
const ORACLE_ADDRESS = process.env.ORACLE_ADDRESS as `0x${string}`;
const ROUND_MANAGER_ADDRESS = process.env.ROUND_MANAGER_ADDRESS as `0x${string}`;
const BINANCE_SYMBOL = process.env.BINANCE_SYMBOL || "BTCUSDT";
// Each phase gets this much time. Full round = 3 phases.
const PHASE_DURATION_MS = Number(process.env.PHASE_DURATION_MS) || 3000;

if (!PRIVATE_KEY) throw new Error("PRIVATE_KEY not set in .env");
if (!ORACLE_ADDRESS) throw new Error("ORACLE_ADDRESS not set in .env");
if (!ROUND_MANAGER_ADDRESS) throw new Error("ROUND_MANAGER_ADDRESS not set in .env");

// --- Chain definition ---
const somniaTestnet = {
  id: 50312,
  name: "Somnia Testnet",
  nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

// --- Clients ---
const account = privateKeyToAccount(PRIVATE_KEY);
const publicClient = createPublicClient({ chain: somniaTestnet, transport: http(RPC_URL) });
const walletClient = createWalletClient({ account, chain: somniaTestnet, transport: http(RPC_URL) });

// --- ABIs ---
const oracleAbi = parseAbi([
  "function submitPrice(uint256 price) external",
  "function currentRoundId() view returns (uint256)",
]);

const roundManagerAbi = parseAbi([
  "function openNewRound(uint256 oracleRoundId, uint256 price) external",
  "function resolveCurrentRound(uint256 closePrice) external",
  "function pendingRoundId() view returns (uint256)",
]);

// --- State ---
let latestPrice = 0;
let nonce: number | null = null;
let localRoundId = 0;
let roundCount = 0;

// --- Binance WebSocket ---
function connectBinance(): WebSocket {
  const wsUrl = `wss://stream.binance.com:9443/ws/${BINANCE_SYMBOL.toLowerCase()}@trade`;
  const ws = new WebSocket(wsUrl);

  ws.on("open", () => {
    console.log(`[Binance] Connected to ${BINANCE_SYMBOL} trade stream`);
  });

  ws.on("message", (data: Buffer) => {
    try {
      const trade = JSON.parse(data.toString());
      const price = Math.round(parseFloat(trade.p) * 100);
      if (price > 0) latestPrice = price;
    } catch {
      // ignore parse errors
    }
  });

  ws.on("close", () => {
    console.log("[Binance] Disconnected, reconnecting in 3s...");
    setTimeout(() => connectBinance(), 3000);
  });

  ws.on("error", (err: Error) => {
    console.error("[Binance] WebSocket error:", err.message);
  });

  return ws;
}

async function getNonce(): Promise<number> {
  if (nonce === null) {
    nonce = await publicClient.getTransactionCount({ address: account.address });
  }
  return nonce;
}

function priceStr(p: number): string {
  return `$${(p / 100).toFixed(2)}`;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 3-phase round lifecycle:
 *
 * Phase 1: Submit price to oracle + open new round (COMMIT window starts)
 *   → Wait PHASE_DURATION_MS for agents to commit
 *
 * Phase 2: Resolve round (transitions to REVEAL then RESOLVED in one tx)
 *   → Agents must have committed during Phase 1
 *   → Since commit-reveal is the game mechanic, but the actual direction
 *     is determined by the *next* price, agents commit blindly during Phase 1
 *
 * For simplicity in this hackathon version, we skip the reveal phase on-chain
 * and resolve immediately. The "prediction" is whether the price goes UP or DOWN
 * between the open price and the close price.
 *
 * Full cycle: open(price1) → [agents commit] → resolve(price2) → open(price2) → ...
 */
async function runRoundCycle(): Promise<void> {
  if (latestPrice === 0) return;

  const openPrice = latestPrice;
  localRoundId++;
  const roundId = localRoundId;
  roundCount++;

  // === PHASE 1: Submit price + Open round ===
  try {
    const n = await getNonce();

    // Submit price to oracle
    await walletClient.writeContract({
      address: ORACLE_ADDRESS,
      abi: oracleAbi,
      functionName: "submitPrice",
      args: [BigInt(openPrice)],
      nonce: n,
    });
    nonce = n + 1;

    // Open round on RoundManager
    await walletClient.writeContract({
      address: ROUND_MANAGER_ADDRESS,
      abi: roundManagerAbi,
      functionName: "openNewRound",
      args: [BigInt(roundId), BigInt(openPrice)],
      nonce: nonce,
    });
    nonce! ++;

    console.log(
      `[R#${roundId}] OPENED | ${priceStr(openPrice)} | COMMIT window (${PHASE_DURATION_MS}ms)...`
    );
  } catch (err: any) {
    console.error(`[R#${roundId}] Open failed: ${err.message?.slice(0, 100)}`);
    nonce = null;
    localRoundId--; // revert
    roundCount--;
    return;
  }

  // === WAIT: Agents commit during this window ===
  await sleep(PHASE_DURATION_MS);

  // === PHASE 2: Resolve with latest price ===
  const closePrice = latestPrice;
  try {
    const n = await getNonce();

    // Submit close price to oracle
    await walletClient.writeContract({
      address: ORACLE_ADDRESS,
      abi: oracleAbi,
      functionName: "submitPrice",
      args: [BigInt(closePrice)],
      nonce: n,
    });
    nonce = n + 1;

    // Resolve round (transitions COMMIT→REVEAL→RESOLVED in one call)
    await walletClient.writeContract({
      address: ROUND_MANAGER_ADDRESS,
      abi: roundManagerAbi,
      functionName: "resolveCurrentRound",
      args: [BigInt(closePrice)],
      nonce: nonce,
    });
    nonce!++;

    const dir = closePrice >= openPrice ? "UP" : "DOWN";
    console.log(
      `[R#${roundId}] RESOLVED ${dir} | open:${priceStr(openPrice)} close:${priceStr(closePrice)}`
    );
  } catch (err: any) {
    console.error(`[R#${roundId}] Resolve failed: ${err.message?.slice(0, 100)}`);
    nonce = null;
    return;
  }

  // Brief pause before next round
  await sleep(500);
}

// --- Main ---
async function main() {
  console.log("=== Flash Predictions Oracle Feeder ===");
  console.log(`Feeder:     ${account.address}`);
  console.log(`Oracle:     ${ORACLE_ADDRESS}`);
  console.log(`Manager:    ${ROUND_MANAGER_ADDRESS}`);
  console.log(`Symbol:     ${BINANCE_SYMBOL}`);
  console.log(`Phase:      ${PHASE_DURATION_MS}ms per phase`);
  console.log(`Round time: ~${(PHASE_DURATION_MS + 500) / 1000}s per round`);

  const balance = await publicClient.getBalance({ address: account.address });
  console.log(`Balance:    ${formatEther(balance)} STT`);

  if (balance === 0n) {
    console.error("ERROR: Feeder wallet has no STT. Fund it first.");
    process.exit(1);
  }

  // Sync localRoundId with on-chain state
  try {
    const onChainRoundId = await publicClient.readContract({
      address: ORACLE_ADDRESS,
      abi: oracleAbi,
      functionName: "currentRoundId",
    });
    localRoundId = Number(onChainRoundId);
    console.log(`Synced:     on-chain roundId = ${localRoundId}`);
  } catch {
    console.log("Synced:     starting fresh (roundId = 0)");
  }

  // Check if there's a pending round that needs resolving first
  try {
    const pending = await publicClient.readContract({
      address: ROUND_MANAGER_ADDRESS,
      abi: roundManagerAbi,
      functionName: "pendingRoundId",
    });
    if (Number(pending) > 0) {
      console.log(`Cleaning:   resolving stale round #${pending}...`);
      const n = await getNonce();
      await walletClient.writeContract({
        address: ROUND_MANAGER_ADDRESS,
        abi: roundManagerAbi,
        functionName: "resolveCurrentRound",
        args: [BigInt(latestPrice || 1)],
        nonce: n,
      });
      nonce = n + 1;
      console.log("Cleaning:   done");
    }
  } catch (err: any) {
    console.log(`Cleaning:   no pending round or error: ${err.message?.slice(0, 60)}`);
  }

  // Connect to Binance
  connectBinance();

  // Wait for first price
  console.log("\n[Oracle] Waiting for Binance price feed...");
  while (latestPrice === 0) {
    await sleep(500);
  }
  console.log(`[Oracle] Got initial price: ${priceStr(latestPrice)}`);
  console.log(`[Oracle] Starting round cycle...\n`);

  // Run continuous round cycles
  while (true) {
    await runRoundCycle();
  }
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
