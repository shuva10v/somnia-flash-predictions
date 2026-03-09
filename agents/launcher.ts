import { createPublicClient, http, parseAbi, formatEther, type Hex } from "viem";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import * as dotenv from "dotenv";
import { Agent } from "./agent.js";
import { createStrategy, getStrategyForIndex, Direction } from "./strategies/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, "../.env") });

// --- Config ---
const RPC_URL = process.env.RPC_URL || "https://dream-rpc.somnia.network";
const MARKET_ADDRESS = process.env.MARKET_ADDRESS as Hex;
const AGENT_COUNT = Number(process.env.AGENT_COUNT) || 50;
const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS) || 500;
const CHAIN_ID = 50312;

if (!MARKET_ADDRESS) throw new Error("MARKET_ADDRESS not set in .env");

const marketAbi = parseAbi([
  "function currentRoundId() view returns (uint256)",
  "function getRoundInfo(uint256 roundId) view returns ((uint256 roundId, uint256 openBlock, uint256 commitDeadlineBlock, uint256 revealDeadlineBlock, uint256 openPrice, uint256 closePrice, uint8 phase, uint8 result, uint256 totalStake, uint256 winnerCount, uint256 participantCount))",
]);

// Phase enum matches contract
const Phase = { INACTIVE: 0, COMMIT: 1, REVEAL: 2, RESOLVED: 3 } as const;

const somniaTestnet = {
  id: CHAIN_ID,
  name: "Somnia Testnet",
  nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

const publicClient = createPublicClient({ chain: somniaTestnet, transport: http(RPC_URL) });

// --- State ---
let agents: Agent[] = [];
let lastSeenRoundId = 0;
let lastSeenPhase = 0;
let roundsProcessed = 0;

async function loadAgents(): Promise<Agent[]> {
  const walletsPath = resolve(__dirname, "wallets.json");
  const wallets = JSON.parse(readFileSync(walletsPath, "utf-8")) as {
    index: number;
    privateKey: string;
    address: string;
  }[];

  const count = Math.min(AGENT_COUNT, wallets.length);
  const loaded: Agent[] = [];

  for (let i = 0; i < count; i++) {
    const strategyType = getStrategyForIndex(i);
    const strategy = createStrategy(strategyType);
    const agent = new Agent(
      wallets[i].privateKey as Hex,
      strategy,
      MARKET_ADDRESS,
      RPC_URL,
      CHAIN_ID
    );
    loaded.push(agent);
  }

  return loaded;
}

async function pollLoop(): Promise<void> {
  try {
    const currentRoundId = await publicClient.readContract({
      address: MARKET_ADDRESS,
      abi: marketAbi,
      functionName: "currentRoundId",
    });

    const roundId = Number(currentRoundId);
    if (roundId === 0) return;

    const roundInfo = await publicClient.readContract({
      address: MARKET_ADDRESS,
      abi: marketAbi,
      functionName: "getRoundInfo",
      args: [currentRoundId],
    });

    const phase = Number(roundInfo.phase);
    const openPrice = Number(roundInfo.openPrice);

    // New round opened → commit phase
    if (roundId !== lastSeenRoundId && phase === Phase.COMMIT) {
      lastSeenRoundId = roundId;
      lastSeenPhase = phase;
      roundsProcessed++;

      const priceStr = (openPrice / 100).toFixed(2);
      console.log(`\n[Round #${roundId}] COMMIT phase | BTC $${priceStr} | ${agents.length} agents committing...`);

      // Stagger commits to avoid nonce collisions
      const commitPromises = agents.map((agent, i) =>
        new Promise<void>((resolve) =>
          setTimeout(async () => {
            await agent.onRoundOpened(roundId, openPrice);
            resolve();
          }, i * 20) // 20ms stagger
        )
      );
      await Promise.all(commitPromises);

      console.log(`[Round #${roundId}] Commits submitted`);
    }

    // Round resolved
    if (phase === Phase.RESOLVED && lastSeenPhase !== Phase.RESOLVED) {
      lastSeenPhase = phase;
      const result = Number(roundInfo.result);
      const closePrice = Number(roundInfo.closePrice);
      const dir = result === Direction.UP ? "UP" : "DOWN";
      console.log(`[Round #${roundId}] RESOLVED → ${dir} | winners: ${Number(roundInfo.winnerCount)}/${Number(roundInfo.participantCount)}`);

      // Notify agents
      for (const agent of agents) {
        agent.onRoundResolved(roundId, result, openPrice, closePrice, Number(roundInfo.winnerCount));
      }
    }

    // If new round detected (roundId changed and we already saw this round as resolved)
    if (roundId > lastSeenRoundId) {
      lastSeenPhase = 0; // reset to catch the new round
    }

  } catch (err: any) {
    // Suppress noisy RPC errors during polling
    if (!err.message?.includes("fetch")) {
      console.error(`[Poll] Error: ${err.message?.slice(0, 100)}`);
    }
  }
}

function printStats(): void {
  console.log(`\n=== Agent Stats (${roundsProcessed} rounds) ===`);
  const sorted = [...agents].sort((a, b) => b.stats.wins - a.stats.wins);
  for (const agent of sorted.slice(0, 10)) {
    console.log(`  ${agent.getStatsString()}`);
  }
  if (agents.length > 10) {
    console.log(`  ... and ${agents.length - 10} more agents`);
  }
  console.log("");
}

async function main(): Promise<void> {
  console.log("=== Flash Predictions Agent Launcher ===");
  console.log(`Market:    ${MARKET_ADDRESS}`);
  console.log(`RPC:       ${RPC_URL}`);
  console.log(`Agents:    ${AGENT_COUNT}`);
  console.log(`Poll:      ${POLL_INTERVAL_MS}ms\n`);

  agents = await loadAgents();
  console.log(`Loaded ${agents.length} agents:`);

  const strategyCounts: Record<string, number> = {};
  for (const agent of agents) {
    const name = agent["strategy" as any]?.name || "unknown";
    strategyCounts[name] = (strategyCounts[name] || 0) + 1;
  }

  // Print first few agents and strategy distribution
  for (const agent of agents.slice(0, 5)) {
    const balance = await publicClient.getBalance({ address: agent.address as `0x${string}` });
    console.log(`  ${agent.tag} — ${formatEther(balance)} STT`);
  }
  if (agents.length > 5) console.log(`  ... and ${agents.length - 5} more`);

  console.log(`\nStarting poll loop (${POLL_INTERVAL_MS}ms interval)...`);
  console.log("Waiting for oracle to start rounds...\n");

  // Poll for round state changes
  setInterval(pollLoop, POLL_INTERVAL_MS);

  // Print stats every 30 seconds
  setInterval(printStats, 30000);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
