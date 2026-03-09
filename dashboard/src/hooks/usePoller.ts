import { useEffect, useRef } from "react";
import { createPublicClient, http } from "viem";
import { RPC_URL, MARKET_ADDRESS, POLL_INTERVAL } from "../lib/constants";
import { marketAbi } from "../lib/contracts";
import { useGameStore } from "../store/gameStore";
import type { Hex } from "viem";

const client = createPublicClient({
  transport: http(RPC_URL),
});

const phaseNames = ["INACTIVE", "COMMIT", "REVEAL", "RESOLVED"] as const;

export function usePoller() {
  const lastRoundId = useRef(0);
  const lastPhase = useRef(0);
  const lastParticipantCount = useRef(0);
  const store = useGameStore();

  useEffect(() => {
    let active = true;

    async function fetchAgentResults(roundIdBigInt: bigint, roundId: number, result: number) {
      try {
        const participants = await client.readContract({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          functionName: "getRoundParticipants",
          args: [roundIdBigInt],
        });

        for (const addr of participants) {
          try {
            const reveal = await client.readContract({
              address: MARKET_ADDRESS as Hex,
              abi: marketAbi,
              functionName: "getReveal",
              args: [roundIdBigInt, addr],
            });
            const agentDir = Number(reveal);
            const won = agentDir === result;
            const dir = agentDir === 1 ? "UP" : "DOWN";
            store.updateAgent(addr, {
              predictions: (store.agents.get(addr)?.predictions || 0) + 1,
              wins: (store.agents.get(addr)?.wins || 0) + (won ? 1 : 0),
              losses: (store.agents.get(addr)?.losses || 0) + (won ? 0 : 1),
              lastAction: `R#${roundId} ${dir} ${won ? "✓" : "✗"}`,
            });
          } catch {}
        }
      } catch {}
    }

    async function poll() {
      if (!active) return;

      try {
        // Get block number
        const block = await client.getBlockNumber();
        store.setBlockNumber(Number(block));
        store.setConnected(true);

        // Get current round
        const currentRoundId = await client.readContract({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          functionName: "currentRoundId",
        });

        const roundId = Number(currentRoundId);
        if (roundId === 0) return;

        // Get round info
        const info = await client.readContract({
          address: MARKET_ADDRESS as Hex,
          abi: marketAbi,
          functionName: "getRoundInfo",
          args: [currentRoundId],
        });

        const phase = Number(info.phase);
        const openPrice = Number(info.openPrice);
        const closePrice = Number(info.closePrice);
        const participantCount = Number(info.participantCount);
        const winnerCount = Number(info.winnerCount);
        const result = Number(info.result);
        const totalStake = Number(info.totalStake);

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

        // New round opened (COMMIT phase)
        if (roundId !== lastRoundId.current && phase === 1) {
          lastRoundId.current = roundId;
          lastPhase.current = phase;
          lastParticipantCount.current = 0;
          store.incrementRounds();

          store.addPrice({
            time: Date.now(),
            price: openPrice,
            roundId,
          });

          store.addFeedItem({
            id: `open-${roundId}`,
            timestamp: Date.now(),
            type: "OPEN",
            message: `Round #${roundId} opened | BTC $${(openPrice / 100).toFixed(2)}`,
          });

          // 2 contract txs: submitPrice + openNewRound
          store.recordTxs(2);
        }

        // First time seeing this round (catch up if dashboard started mid-round)
        if (lastRoundId.current === 0 && roundId > 0) {
          lastRoundId.current = roundId;
          lastPhase.current = phase;

          const price = phase === 3 ? closePrice : openPrice;
          if (price > 0) {
            store.addPrice({ time: Date.now(), price, roundId });
          }

          // If already resolved, fetch agent results
          if (phase === 3 && participantCount > 0) {
            await fetchAgentResults(currentRoundId, roundId, result);

            const dir = result === 1 ? "UP" : "DOWN";
            store.addPayout({
              roundId,
              direction: dir,
              winnerCount,
              participantCount,
              totalStake,
              openPrice,
              closePrice,
            });
          }
        }

        // New participants during COMMIT phase
        if (roundId === lastRoundId.current && phase === 1 && participantCount > lastParticipantCount.current) {
          const newTxs = participantCount - lastParticipantCount.current;
          lastParticipantCount.current = participantCount;
          // Each predict() is 1 contract tx
          store.recordTxs(newTxs);
          try {
            const participants = await client.readContract({
              address: MARKET_ADDRESS as Hex,
              abi: marketAbi,
              functionName: "getRoundParticipants",
              args: [currentRoundId],
            });

            for (const addr of participants) {
              store.updateAgent(addr, {
                lastAction: `committed R#${roundId}`,
              });
            }
          } catch {}
        }

        // Round resolved
        if (phase === 3 && lastPhase.current !== 3) {
          lastPhase.current = phase;
          const dir = result === 1 ? "UP" : "DOWN";
          const dirSymbol = result === 1 ? "▲" : "▼";

          store.addPrice({
            time: Date.now(),
            price: closePrice,
            roundId,
          });

          store.addFeedItem({
            id: `resolve-${roundId}`,
            timestamp: Date.now(),
            type: "RESOLVE",
            message: `Round #${roundId} → ${dirSymbol} ${dir} | ${winnerCount}/${participantCount} winners`,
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

          // 2 contract txs: submitPrice + resolveCurrentRound
          store.recordTxs(2);

          // Fetch each agent's prediction and update wins/losses
          if (participantCount > 0) {
            await fetchAgentResults(currentRoundId, roundId, result);
          }
        }

        // Phase changed
        if (lastPhase.current !== phase) {
          lastPhase.current = phase;
        }
      } catch (err) {
        store.setConnected(false);
      }
    }

    const interval = setInterval(poll, POLL_INTERVAL);
    poll();

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);
}
