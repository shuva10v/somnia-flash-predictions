import { useGameStore } from "../store/gameStore";

export function PayoutWaterfall() {
  const { payoutHistory } = useGameStore();

  return (
    <div className="panel waterfall-panel">
      <div className="panel-title">ROUND HISTORY</div>
      <div className="history-table">
        <div className="history-header">
          <span className="hist-round">ROUND</span>
          <span className="hist-dir">DIR</span>
          <span className="hist-stat">AGENTS</span>
          <span className="hist-stat">WINNERS</span>
          <span className="hist-amount">POOL</span>
        </div>
        {payoutHistory.length === 0 ? (
          <div className="dim" style={{ padding: "0.5rem" }}>
            No resolved rounds yet...
          </div>
        ) : (
          payoutHistory.map((p) => {
            const dirColor = p.direction === "UP" ? "#00ff41" : "#ff3333";
            const dirSymbol = p.direction === "UP" ? "▲" : "▼";
            const stakeStr = (p.totalStake / 1e18).toFixed(3);

            return (
              <div key={p.roundId} className="history-row">
                <span className="hist-round">#{p.roundId}</span>
                <span className="hist-dir" style={{ color: dirColor }}>
                  {dirSymbol} {p.direction}
                </span>
                <span className="hist-stat">{p.participantCount}</span>
                <span className="hist-stat" style={{ color: "#ffff00" }}>
                  {p.winnerCount}
                </span>
                <span className="hist-amount dim">{stakeStr} STT</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
