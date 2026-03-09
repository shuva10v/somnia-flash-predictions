import { createPublicClient, http, webSocket, parseAbi, formatEther, type Hex, type Log } from "viem";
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
const WS_URL = process.env.WS_URL || "wss://dream-rpc.somnia.network/ws";
const MARKET_ADDRESS = process.env.MARKET_ADDRESS as Hex;
const AGENT_COUNT = Number(process.env.AGENT_COUNT) || 50;
const CHAIN_ID = 50312;

if (!MARKET_ADDRESS) throw new Error("MARKET_ADDRESS not set in .env");

const marketAbi = parseAbi([
  "function currentRoundId() view returns (uint256)",
  "function getRoundInfo(uint256 roundId) view returns ((uint256 roundId, uint256 openBlock, uint256 commitDeadlineBlock, uint256 revealDeadlineBlock, uint256 openPrice, uint256 closePrice, uint8 phase, uint8 result, uint256 totalStake, uint256 winnerCount, uint256 participantCount))",
  "event RoundOpened(uint256 indexed roundId, uint256 openPrice, uint256 openBlock)",
  "event RoundResolved(uint256 indexed roundId, uint8 result, uint256 winnerCount, uint256 prizePerWinner)",
  "event PredictionCommitted(uint256 indexed roundId, address indexed agent)",
]);

const somniaTestnet = {
  id: CHAIN_ID,
  name: "Somnia Testnet",
  nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

// HTTP client for RPC calls
const httpClient = createPublicClient({ chain: somniaTestnet, transport: http(RPC_URL) });

// --- State ---
let agents: Agent[] = [];
let roundsProcessed = 0;
let wsConnected = false;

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

async function onRoundOpened(roundId: number, openPrice: number): Promise<void> {
  roundsProcessed++;
  const priceStr = (openPrice / 100).toFixed(2);
  console.log(`\n⚡ [Round #${roundId}] OPENED via event | BTC $${priceStr} | ${agents.length} agents reacting...`);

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

  console.log(`  [Round #${roundId}] All ${agents.length} agents submitted`);
}

function onRoundResolved(roundId: number, result: number, winnerCount: number, prizePerWinner: bigint): void {
  const dir = result === Direction.UP ? "UP" : "DOWN";
  console.log(`⚡ [Round #${roundId}] RESOLVED via event → ${dir} | winners: ${winnerCount}`);

  // Fetch full round info to notify agents with prices
  httpClient.readContract({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    functionName: "getRoundInfo",
    args: [BigInt(roundId)],
  }).then((info) => {
    const openPrice = Number(info.openPrice);
    const closePrice = Number(info.closePrice);
    for (const agent of agents) {
      agent.onRoundResolved(roundId, result, openPrice, closePrice, winnerCount);
    }
  }).catch(() => {});
}

function subscribeToEvents(): void {
  console.log(`\n[WS] Connecting to ${WS_URL}...`);

  const wsClient = createPublicClient({
    chain: somniaTestnet,
    transport: webSocket(WS_URL, {
      reconnect: { delay: 2000 },
      keepAlive: { interval: 10_000 },
    }),
  });

  // Subscribe to RoundOpened events
  wsClient.watchContractEvent({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    eventName: "RoundOpened",
    onLogs: (logs) => {
      for (const log of logs) {
        const args = log.args as { roundId?: bigint; openPrice?: bigint };
        if (args.roundId !== undefined && args.openPrice !== undefined) {
          onRoundOpened(Number(args.roundId), Number(args.openPrice));
        }
      }
    },
    onError: (err) => {
      console.error(`[WS] RoundOpened subscription error: ${err.message?.slice(0, 100)}`);
    },
  });

  // Subscribe to RoundResolved events
  wsClient.watchContractEvent({
    address: MARKET_ADDRESS,
    abi: marketAbi,
    eventName: "RoundResolved",
    onLogs: (logs) => {
      for (const log of logs) {
        const args = log.args as { roundId?: bigint; result?: number; winnerCount?: bigint; prizePerWinner?: bigint };
        if (args.roundId !== undefined) {
          onRoundResolved(
            Number(args.roundId),
            Number(args.result),
            Number(args.winnerCount || 0),
            args.prizePerWinner || 0n,
          );
        }
      }
    },
    onError: (err) => {
      console.error(`[WS] RoundResolved subscription error: ${err.message?.slice(0, 100)}`);
    },
  });

  wsConnected = true;
  console.log("[WS] Subscribed to RoundOpened + RoundResolved events");
  console.log("[WS] Agents will react to on-chain events — no polling needed\n");
}

function printStats(): void {
  console.log(`\n=== Agent Stats (${roundsProcessed} rounds) | mode: event-driven ===`);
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
  console.log(`Mode:      EVENT-DRIVEN (WebSocket)`);
  console.log(`Market:    ${MARKET_ADDRESS}`);
  console.log(`RPC:       ${RPC_URL}`);
  console.log(`WS:        ${WS_URL}`);
  console.log(`Agents:    ${AGENT_COUNT}\n`);

  agents = await loadAgents();
  console.log(`Loaded ${agents.length} agents:`);

  // Print first few agents and strategy distribution
  for (const agent of agents.slice(0, 5)) {
    const balance = await httpClient.getBalance({ address: agent.address as `0x${string}` });
    console.log(`  ${agent.tag} — ${formatEther(balance)} STT`);
  }
  if (agents.length > 5) console.log(`  ... and ${agents.length - 5} more`);

  // Subscribe to contract events via WebSocket
  subscribeToEvents();

  // Print stats every 30 seconds
  setInterval(printStats, 30000);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
