import { create } from "zustand";

export interface PricePoint {
  time: number;
  price: number;
  roundId: number;
}

export interface AgentData {
  address: string;
  wins: number;
  losses: number;
  predictions: number;
  totalPnl: number;
  lastAction: string;
}

export interface FeedItem {
  id: string;
  timestamp: number;
  type: "COMMIT" | "RESOLVE" | "PAYOUT" | "PRICE" | "OPEN";
  message: string;
}

export interface PayoutRecord {
  roundId: number;
  direction: "UP" | "DOWN";
  winnerCount: number;
  participantCount: number;
  totalStake: number;
  openPrice: number;
  closePrice: number;
}

export interface RoundState {
  roundId: number;
  phase: "INACTIVE" | "COMMIT" | "REVEAL" | "RESOLVED";
  openPrice: number;
  closePrice: number;
  participantCount: number;
  winnerCount: number;
  result: number;
  totalStake: number;
}

interface GameState {
  // Connection
  connected: boolean;
  blockNumber: number;

  // Price
  prices: PricePoint[];
  currentPrice: number;

  // Round
  currentRound: RoundState;

  // Agents
  agents: Map<string, AgentData>;

  // Feed
  activityFeed: FeedItem[];

  // Payouts
  payoutHistory: PayoutRecord[];

  // Stats
  totalRounds: number;
  roundsPerMinute: number;
  tps: number;
  txTimestamps: number[];

  // Actions
  setConnected: (connected: boolean) => void;
  setBlockNumber: (block: number) => void;
  setTps: (tps: number) => void;
  recordTxs: (count: number) => void;
  addPrice: (price: PricePoint) => void;
  setCurrentRound: (round: RoundState) => void;
  addFeedItem: (item: FeedItem) => void;
  addPayout: (payout: PayoutRecord) => void;
  updateAgent: (address: string, data: Partial<AgentData>) => void;
  incrementRounds: () => void;
}

export const useGameStore = create<GameState>((set) => ({
  connected: false,
  blockNumber: 0,
  prices: [],
  currentPrice: 0,
  currentRound: {
    roundId: 0,
    phase: "INACTIVE",
    openPrice: 0,
    closePrice: 0,
    participantCount: 0,
    winnerCount: 0,
    result: 0,
    totalStake: 0,
  },
  agents: new Map(),
  activityFeed: [],
  payoutHistory: [],
  totalRounds: 0,
  roundsPerMinute: 0,
  tps: 0,
  txTimestamps: [],

  setConnected: (connected) => set({ connected }),
  setBlockNumber: (blockNumber) => set({ blockNumber }),
  setTps: (tps) => set({ tps }),
  recordTxs: (count) =>
    set((state) => {
      const now = Date.now();
      const timestamps = [...state.txTimestamps, ...Array(count).fill(now)];
      // Keep only last 10 seconds
      const cutoff = now - 10_000;
      const recent = timestamps.filter((t) => t > cutoff);
      const tps = recent.length / 10;
      return { txTimestamps: recent, tps };
    }),

  addPrice: (price) =>
    set((state) => {
      // Ignore bogus prices (must be a reasonable BTC price in cents, e.g. > $100)
      if (price.price < 10000) return state;
      return {
        prices: [...state.prices.slice(-59), price],
        currentPrice: price.price,
      };
    }),

  setCurrentRound: (round) => set({ currentRound: round }),

  addFeedItem: (item) =>
    set((state) => {
      if (state.activityFeed.some((f) => f.id === item.id)) return state;
      return { activityFeed: [item, ...state.activityFeed].slice(0, 100) };
    }),

  addPayout: (payout) =>
    set((state) => {
      // Dedup by roundId
      if (state.payoutHistory.some((p) => p.roundId === payout.roundId)) {
        return state;
      }
      return { payoutHistory: [payout, ...state.payoutHistory].slice(0, 10) };
    }),

  updateAgent: (address, data) =>
    set((state) => {
      const agents = new Map(state.agents);
      const existing = agents.get(address) || {
        address,
        wins: 0,
        losses: 0,
        predictions: 0,
        totalPnl: 0,
        lastAction: "",
      };
      agents.set(address, { ...existing, ...data });
      return { agents };
    }),

  incrementRounds: () =>
    set((state) => ({ totalRounds: state.totalRounds + 1 })),
}));
