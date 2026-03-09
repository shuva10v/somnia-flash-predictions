import { useGameStore } from "../store/gameStore";

export function Header() {
  const { connected, blockNumber, currentRound, currentPrice } =
    useGameStore();

  const priceStr = currentPrice > 0 ? `$${(currentPrice / 100).toFixed(2)}` : "—";

  return (
    <header className="header">
      <div className="header-left">
        <span className="logo">◈ FLASH PREDICTIONS</span>
        <span className="dim"> // SOMNIA TESTNET</span>
        <span className="dim">
          {" "}
          // ROUND #{currentRound.roundId || "—"}
        </span>
      </div>
      <div className="header-right">
        <span className="price-display">BTC/USD {priceStr}</span>
        <span className="dim"> BLOCK #{blockNumber || "—"}</span>
        <span className={`live-dot ${connected ? "live" : "dead"}`}>
          {connected ? " [LIVE ●]" : " [OFFLINE ○]"}
        </span>
      </div>
    </header>
  );
}
