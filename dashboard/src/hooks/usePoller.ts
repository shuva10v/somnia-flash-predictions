import { useEffect, useRef } from "react";
import { createPublicClient, http, webSocket } from "viem";
import { RPC_URL, WS_URL, MARKET_ADDRESS, POLL_INTERVAL } from "../lib/constants";
import { marketAbi } from "../lib/contracts";
import { useGameStore } from "../store/gameStore";
import type { Hex } from "viem";

const httpClient = createPublicClient({
  transport: http(RPC_URL),
});

// Dedup sets — prevent processing the same event twice (React StrictMode / WS reconnects)
const processedOpens = new Set<number>();
const processedResolves = new Set<number>();

export function usePoller() {
  const lastRoundId = useRef(0);
  const store = useGameStore();

  useEffect(() => {
    let active = true;
    let unwatchOpen: (() => void) | undefined;
    let unwatchResolved: (() => void) | undefined;
    let unwatchCommitted: (() => void) | undefined;

    // --- Helper: fetch agent results for a resolved round ---
    async function fetchAgentResults(roundIdBigInt: bigint, roundId: number, result: number) {
      try {
        const participants = await httpClient.readContract({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          functionName: "getRoundParticipants",
          args: [roundIdBigInt],
        });

        for (const addr of participants) {
          try {
            const reveal = await httpClient.readContract({
              address: MARKET_ADDRESS as Hex,
              abi: marketAbi,
              functionName: "getReveal",
              args: [roundIdBigInt, addr],
            });
            const agentDir = Number(reveal);
            const won = agentDir === result;
            const dir = agentDir === 1 ? "UP" : "DOWN";

            // Use set() with state callback to get fresh state for incrementing
            useGameStore.setState((state) => {
              const agents = new Map(state.agents);
              const existing = agents.get(addr) || {
                address: addr,
                wins: 0,
                losses: 0,
                predictions: 0,
                totalPnl: 0,
                lastAction: "",
              };
              agents.set(addr, {
                ...existing,
                predictions: existing.predictions + 1,
                wins: existing.wins + (won ? 1 : 0),
                losses: existing.losses + (won ? 0 : 1),
                lastAction: `R#${roundId} ${dir} ${won ? "✓" : "✗"}`,
              });
              return { agents };
            });
          } catch {}
        }
      } catch {}
    }

    // --- Helper: fetch and update round info ---
    async function refreshRoundInfo() {
      try {
        const currentRoundId = await httpClient.readContract({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          functionName: "currentRoundId",
        });

        const roundId = Number(currentRoundId);
        if (roundId === 0) return;

        const info = await httpClient.readContract({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          functionName: "getRoundInfo",
          args: [currentRoundId],
        });

        const phaseNames = ["INACTIVE", "COMMIT", "REVEAL", "RESOLVED"] as const;
        store.setCurrentRound({
          roundId,
          phase: phaseNames[Number(info.phase)],
          openPrice: Number(info.openPrice),
          closePrice: Number(info.closePrice),
          participantCount: Number(info.participantCount),
          winnerCount: Number(info.winnerCount),
          result: Number(info.result),
          totalStake: Number(info.totalStake),
        });
      } catch {}
    }

    // --- WebSocket event subscriptions ---
    function setupWebSocket() {
      try {
        const wsClient = createPublicClient({
          transport: webSocket(WS_URL, {
            reconnect: { delay: 2000 },
            keepAlive: { interval: 10_000 },
          }),
        });

        // Subscribe to RoundOpened events
        unwatchOpen = wsClient.watchContractEvent({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          eventName: "RoundOpened",
          onLogs: (logs) => {
            for (const log of logs) {
              const args = log.args as { roundId?: bigint; openPrice?: bigint };
              if (args.roundId === undefined || args.openPrice === undefined) continue;

              const roundId = Number(args.roundId);
              const openPrice = Number(args.openPrice);

              // Dedup
              if (processedOpens.has(roundId)) continue;
              processedOpens.add(roundId);

              lastRoundId.current = roundId;

              store.incrementRounds();
              store.addPrice({ time: Date.now(), price: openPrice, roundId });
              store.addFeedItem({
                id: `open-${roundId}`,
                timestamp: Date.now(),
                type: "OPEN",
                message: `⚡ Round #${roundId} opened | BTC $${(openPrice / 100).toFixed(2)}`,
              });
              store.recordTxs(2);
              refreshRoundInfo();
            }
          },
          onError: () => {},
        });

        // Subscribe to RoundResolved events
        unwatchResolved = wsClient.watchContractEvent({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          eventName: "RoundResolved",
          onLogs: async (logs) => {
            for (const log of logs) {
              const args = log.args as { roundId?: bigint; result?: number; winnerCount?: bigint; prizePerWinner?: bigint };
              if (args.roundId === undefined) continue;

              const roundId = Number(args.roundId);

              // Dedup
              if (processedResolves.has(roundId)) continue;
              processedResolves.add(roundId);

              const result = Number(args.result);
              const winnerCount = Number(args.winnerCount || 0);

              const info = await httpClient.readContract({
                address: MARKET_ADDRESS as Hex,
                abi: marketAbi,
                functionName: "getRoundInfo",
                args: [args.roundId],
              }).catch(() => null);

              const openPrice = info ? Number(info.openPrice) : 0;
              const closePrice = info ? Number(info.closePrice) : 0;
              const participantCount = info ? Number(info.participantCount) : 0;
              const totalStake = info ? Number(info.totalStake) : 0;

              const dir = result === 1 ? "UP" : "DOWN";
              const dirSymbol = result === 1 ? "▲" : "▼";

              if (closePrice > 0) {
                store.addPrice({ time: Date.now(), price: closePrice, roundId });
              }

              store.addFeedItem({
                id: `resolve-${roundId}`,
                timestamp: Date.now(),
                type: "RESOLVE",
                message: `⚡ Round #${roundId} → ${dirSymbol} ${dir} | ${winnerCount}/${participantCount} winners`,
              });

              store.addPayout({
                roundId,
                direction: dir,
                winnerCount,
                participantCount,
                totalStake,
                openPrice,
                closePrice,
              });

              store.recordTxs(2);

              if (participantCount > 0) {
                await fetchAgentResults(args.roundId, roundId, result);
              }

              refreshRoundInfo();
            }
          },
          onError: () => {},
        });

        // Subscribe to PredictionCommitted events
        unwatchCommitted = wsClient.watchContractEvent({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          eventName: "PredictionCommitted",
          onLogs: (logs) => {
            for (const log of logs) {
              const args = log.args as { roundId?: bigint; agent?: string };
              if (args.agent && args.roundId) {
                store.updateAgent(args.agent, {
                  lastAction: `committed R#${Number(args.roundId)}`,
                });
                store.recordTxs(1);
              }
            }
            refreshRoundInfo();
          },
          onError: () => {},
        });

        store.setConnected(true);
        store.addFeedItem({
          id: "ws-connected",
          timestamp: Date.now(),
          type: "PRICE",
          message: "WebSocket connected — event-driven mode active",
        });

      } catch {
        store.setConnected(false);
      }
    }

    // --- Light polling for block number ---
    let failCount = 0;
    async function pollBlockNumber() {
      if (!active) return;
      try {
        const block = await httpClient.getBlockNumber();
        store.setBlockNumber(Number(block));
        store.setConnected(true);
        failCount = 0;
      } catch {
        failCount++;
        // Only show offline after 3 consecutive failures
        if (failCount >= 3) {
          store.setConnected(false);
        }
      }
    }

    // --- Initial catch-up: load current round state ---
    async function catchUp() {
      try {
        const currentRoundId = await httpClient.readContract({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          functionName: "currentRoundId",
        });

        const roundId = Number(currentRoundId);
        if (roundId === 0) return;
        lastRoundId.current = roundId;
        // Mark as processed so WS doesn't duplicate
        processedOpens.add(roundId);

        const info = await httpClient.readContract({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          functionName: "getRoundInfo",
          args: [currentRoundId],
        });

        const phaseNames = ["INACTIVE", "COMMIT", "REVEAL", "RESOLVED"] as const;
        const phase = Number(info.phase);
        const result = Number(info.result);
        const participantCount = Number(info.participantCount);
        const winnerCount = Number(info.winnerCount);
        const totalStake = Number(info.totalStake);
        const openPrice = Number(info.openPrice);
        const closePrice = Number(info.closePrice);

        store.setCurrentRound({
          roundId,
          phase: phaseNames[phase],
          openPrice,
          closePrice,
          participantCount,
          winnerCount,
          result,
          totalStake,
        });

        if (phase === 3 && participantCount > 0) {
          processedResolves.add(roundId);
          await fetchAgentResults(currentRoundId, roundId, result);
          store.addPayout({
            roundId,
            direction: result === 1 ? "UP" : "DOWN",
            winnerCount,
            participantCount,
            totalStake,
            openPrice,
            closePrice,
          });
        }
      } catch {}
    }

    // Start everything
    catchUp();
    setupWebSocket();
    pollBlockNumber();
    const blockInterval = setInterval(pollBlockNumber, POLL_INTERVAL);

    return () => {
      active = false;
      clearInterval(blockInterval);
      // Clean up WebSocket subscriptions
      unwatchOpen?.();
      unwatchResolved?.();
      unwatchCommitted?.();
    };
  }, []);
}
