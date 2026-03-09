import { useGameStore } from "../store/gameStore";

export function RoundStatusPanel() {
  const { currentRound } = useGameStore();

  const phaseColors: Record<string, string> = {
    INACTIVE: "#444",
    COMMIT: "#00ff41",
    REVEAL: "#00bfff",
    RESOLVED: "#ffff00",
  };

  const phaseColor = phaseColors[currentRound.phase] || "#444";
  const openPriceStr =
    currentRound.openPrice > 0
      ? `$${(currentRound.openPrice / 100).toFixed(2)}`
      : "—";
  const closePriceStr =
    currentRound.closePrice > 0
      ? `$${(currentRound.closePrice / 100).toFixed(2)}`
      : "—";

  const resultStr =
    currentRound.result === 1 ? "▲ UP" : currentRound.result === 2 ? "▼ DOWN" : "—";
  const resultColor =
    currentRound.result === 1
      ? "#00ff41"
      : currentRound.result === 2
      ? "#ff3333"
      : "#444";

  return (
    <div className="panel round-panel">
      <div className="panel-title">ROUND STATUS</div>
      <div className="round-status">
        <div className="status-row">
          <span className="dim">Round</span>
          <span>#{currentRound.roundId || "—"}</span>
        </div>
        <div className="status-row">
          <span className="dim">Phase</span>
          <span style={{ color: phaseColor }}>{currentRound.phase}</span>
        </div>
        <div className="status-row">
          <span className="dim">Open</span>
          <span>{openPriceStr}</span>
        </div>
        {currentRound.phase === "RESOLVED" && (
          <>
            <div className="status-row">
              <span className="dim">Close</span>
              <span>{closePriceStr}</span>
            </div>
            <div className="status-row">
              <span className="dim">Result</span>
              <span style={{ color: resultColor }}>{resultStr}</span>
            </div>
          </>
        )}
        <div className="status-divider" />
        <div className="status-row">
          <span className="dim">Agents</span>
          <span>{currentRound.participantCount}</span>
        </div>
        <div className="status-row">
          <span className="dim">Winners</span>
          <span style={{ color: "#ffff00" }}>
            {currentRound.phase === "RESOLVED"
              ? currentRound.winnerCount
              : "—"}
          </span>
        </div>
        <div className="status-row">
          <span className="dim">Stake Pool</span>
          <span>
            {currentRound.totalStake > 0
              ? `${(Number(currentRound.totalStake) / 1e18).toFixed(4)} STT`
              : "—"}
          </span>
        </div>
      </div>
    </div>
  );
}
