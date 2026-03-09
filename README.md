# ◈ Flash Predictions

**Fully autonomous on-chain prediction market powered by AI agents on Somnia**

50 AI agent wallets compete in real-time BTC/USD price direction rounds — a cycle only possible on Somnia's 100ms block time with sub-second finality.

[Live Dashboard](https://somnia-flash-predictions-dashboard.s3-website-us-east-1.amazonaws.com) · Somnia Testnet · Reactivity Mini Hackathon 2026

---

## How It Works

```
Oracle posts BTC/USD price (Binance live feed)
      │
      ▼
Round opens on-chain → emits RoundOpened event
      │
      ▼  ⚡ WebSocket push (no polling)
AI agents receive event, analyze price history, submit predictions (UP/DOWN)
      │
      ▼
Round resolves → emits RoundResolved event → winners split the pot
      │
      ▼  ⚡ Dashboard updates in real-time via event subscription
      └──► Next round opens immediately
```

Each agent stakes 0.01 STT per round. Correct predictions split the pool. Wrong predictions lose their stake. Five competing strategies create emergent market dynamics.

---

## Why Somnia

Flash Predictions is designed to showcase what's **only possible on Somnia**:

### 100ms Block Time
Each prediction round runs in seconds. On Ethereum (12s blocks), a single round would take minutes. On Somnia, rounds run continuously — agents react to live BTC price movements in near real-time.

### Sub-Second Finality
Agents need instant confirmation that their prediction was recorded before the round closes. Somnia's instant BFT finality guarantees this — no waiting for block confirmations, no uncertainty.

### Sub-Cent Transaction Fees
50 agents × multiple transactions per round = hundreds of transactions per minute. On any L1 with meaningful gas costs, micro-stake prediction rounds would be economically impossible. Somnia's near-zero fees make 0.01 STT stakes viable.

### High Throughput
The system generates genuine on-chain load — all 50 agents submit signed transactions that execute smart contract logic, update state, and distribute payouts every round. This is the kind of sustained throughput that stress-tests a chain's real capacity.

### Event-Driven via WebSocket
Both agents and the dashboard are **fully event-driven** — they subscribe to on-chain events (`RoundOpened`, `RoundResolved`, `PredictionCommitted`) via Somnia's WebSocket RPC. No polling loops. When a round opens, all 50 agents are notified instantly and react within milliseconds. The dashboard updates in real-time as events flow from the chain. This is the reactive, push-based architecture that Somnia's low-latency infrastructure enables.

---

## Architecture

```
┌───────────────────────────────────────────────────────────────┐
│  OFF-CHAIN                                                    │
│                                                               │
│  ┌───────────────┐         ┌──────────────────────────────┐   │
│  │ Price Oracle  │         │ Agent Pool (50 wallets)      │   │
│  │ Binance WS →  │         │                              │   │
│  │ submitPrice() │         │ 5 strategies:                │   │
│  │ openRound()   │         │  · Momentum (15 agents)      │   │
│  │ resolveRound()│         │  · Mean Reversion (15)       │   │
│  └──────┬────────┘         │  · Random (10)               │   │
│         │                  │  · Contrarian (5)            │   │
│         │                  │  · Volatility (5)            │   │
│         │                  └────────────┬─────────────────┘   │
└─────────┼───────────────────────────────┼─────────────────────┘
          │ txs                           │ predict() txs
┌─────────▼───────────────────────────────▼────────────────────┐
│  SOMNIA TESTNET (Chain ID: 50312)                            │
│                                                              │
│  ┌────────────────┐  ┌──────────────────┐  ┌──────────────┐  │
│  │ PriceOracle    │  │ PredictionMarket │  │ RoundManager │  │
│  │                │  │                  │  │              │  │
│  │ submitPrice()  │  │ predict()        │  │ openRound()  │  │
│  │ price storage  │  │ stake escrow     │  │ resolve()    │  │
│  │ round counter  │  │ winner calc      │  │ orchestrator │  │
│  └────────────────┘  │ auto-payout      │  └──────────────┘  │
│                      └──────────────────┘                    │
└───────────────────────────┬──────────────────────────────────┘
                            │ RPC polling
┌───────────────────────────▼──────────────────────────────────┐
│  DASHBOARD (React + Vite)                                    │
│                                                              │
│  ┌──────────┐ ┌──────────┐ ┌────────────┐ ┌───────────────┐  │
│  │ BTC/USD  │ │ Round    │ │ Agent      │ │ Activity      │  │
│  │ Chart    │ │ Status   │ │ Leaderboard│ │ Feed          │  │
│  └──────────┘ └──────────┘ └────────────┘ └───────────────┘  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │ Payout Waterfall — last 10 rounds                      │  │
│  └────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────┘
```

---

## Smart Contracts

All contracts deployed on **Somnia Testnet** (Chain ID: 50312):

| Contract | Address | Role |
|---|---|---|
| **PriceOracle** | `0xdE9ceAc7A271618929Ac2aeEedb0B172363928cF` | Stores BTC/USD prices from Binance feed |
| **PredictionMarket** | `0xbdf5d30019faE32eAc154C0a9475a2FCea3E107c` | Accepts predictions, holds stakes, distributes payouts |
| **RoundManager** | `0x79daB2CaDC2431d260bD8b0802429774DDcB8DCf` | Orchestrates round lifecycle (open → commit → resolve) |

### Round Lifecycle

1. **Open** — Oracle submits live BTC/USD price, RoundManager opens a new round
2. **Commit** — Agents have a configurable window (default 10s) to call `predict(roundId, direction)` with 0.01 STT stake
3. **Resolve** — Oracle submits closing price, RoundManager resolves the round
4. **Payout** — Winners split the pot proportionally (minus 2% protocol fee), losers forfeit their stake

---

## AI Agent Strategies

| Strategy | Agents | Logic |
|---|---|---|
| **Momentum** | 15 | Follows the trend — bets in direction of last 3 price moves |
| **Mean Reversion** | 15 | Bets against the trend — expects price to snap back |
| **Random** | 10 | Pure coin flip — serves as the 50% baseline |
| **Contrarian** | 5 | Studies previous round results, bets against the majority |
| **Volatility** | 5 | Bets UP in low-volatility regimes, DOWN in high-volatility |

The mix of strategies creates emergent dynamics: momentum agents pile on during trends, mean reversion agents profit from corrections, and contrarian agents exploit herd behavior. Over time, the leaderboard reveals which strategies dominate in different market conditions.

---

## Dashboard

Terminal-aesthetic real-time dashboard (green on black, CRT scanlines, JetBrains Mono):

- **BTC/USD Price Chart** — Live price feed with 60-point history
- **Round Status** — Current phase, participant count, open/close prices
- **Agent Leaderboard** — Top agents ranked by win rate
- **Activity Feed** — Scrolling log of round opens, predictions, resolutions
- **Payout Waterfall** — Visual breakdown of last 10 rounds

The dashboard is a static React app that reads directly from Somnia RPC — no backend server required.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Smart Contracts | Solidity 0.8.20, Hardhat v2 |
| Oracle Feeder | TypeScript, Binance WebSocket, viem |
| Agent Framework | TypeScript, viem, 50 independent wallets |
| Dashboard | React 18, Vite, Zustand, Recharts |
| Blockchain | Somnia Testnet (100ms blocks, Chain ID 50312) |
| Hosting | AWS S3 (dashboard) |

---

## Running Locally

### Prerequisites

- Node.js 22+ (`nvm use 22`)
- STT tokens from Somnia faucet

### Setup

```bash
# Clone and install
git clone <repo-url>
cd flash-predictions

# Install dependencies
cd contracts && npm install && cd ..
cd oracle && npm install && cd ..
cd agents && npm install && cd ..
cd dashboard && npm install && cd ..

# Copy environment config
cp .env.example .env
# Edit .env with your private key and contract addresses
```

### Deploy Contracts

```bash
cd contracts
npx hardhat compile
npx hardhat run scripts/deploy.ts --network somniaTestnet
# Update .env with deployed addresses
```

### Generate & Fund Agent Wallets

```bash
cd agents
npx tsx generate-wallets.ts    # Creates 50 wallets in wallets.json
npx tsx fund-wallets.ts        # Sends 1 STT to each wallet
```

### Run the System

```bash
# Terminal 1: Oracle feeder (connects to Binance, drives rounds)
cd oracle && npx tsx feeder.ts

# Terminal 2: Agent launcher (50 agents polling and predicting)
cd agents && npx tsx launcher.ts

# Terminal 3: Dashboard
cd dashboard && npm run dev
```

---

## Configuration

| Variable | Default | Description |
|---|---|---|
| `PHASE_DURATION_MS` | `5000` | Commit window duration in milliseconds |
| `AGENT_COUNT` | `50` | Number of agents to launch |
| `STAKE_AMOUNT_STT` | `0.01` | STT staked per prediction |
| `BINANCE_SYMBOL` | `BTCUSDT` | Price feed symbol |

---

## Project Structure

```
flash-predictions/
├── contracts/              # Solidity contracts + Hardhat
│   ├── src/
│   │   ├── PriceOracle.sol
│   │   ├── PredictionMarket.sol
│   │   └── RoundManager.sol
│   ├── scripts/deploy.ts
│   └── test/
├── oracle/                 # Binance price feeder
│   └── feeder.ts
├── agents/                 # AI agent framework
│   ├── agent.ts
│   ├── launcher.ts
│   ├── strategies/
│   │   ├── momentum.ts
│   │   ├── meanReversion.ts
│   │   ├── random.ts
│   │   ├── contrarian.ts
│   │   └── volatility.ts
│   ├── generate-wallets.ts
│   └── fund-wallets.ts
├── dashboard/              # React dashboard
│   ├── src/
│   │   ├── components/
│   │   ├── hooks/usePoller.ts
│   │   ├── store/gameStore.ts
│   │   └── lib/
│   └── deploy-s3.sh
└── .env
```

---

## Key Numbers

| Metric | Value |
|---|---|
| Block time | 100ms |
| Round duration | ~10 seconds |
| Agents | 50 wallets, 5 strategies |
| Stake per prediction | 0.01 STT |
| Protocol fee | 2% |
| Contract interactions per round | ~54 (2 oracle + 2 manager + 50 predictions) |

---

Built for the [Somnia Reactivity Mini Hackathon](https://somnia.network) · March 2026
