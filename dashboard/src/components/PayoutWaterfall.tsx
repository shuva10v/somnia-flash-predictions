import { useGameStore } from "../store/gameStore";

export function PayoutWaterfall() {
  const { payoutHistory } = useGameStore();

  return (
    <div className="panel">
      <div className="panel-title">
        PAYOUT WATERFALL // LAST {payoutHistory.length} ROUNDS
      </div>
      <div className="waterfall">
        {payoutHistory.length === 0 ? (
          <div className="dim" style={{ padding: "0.5rem" }}>
            No resolved rounds yet...
          </div>
        ) : (
          payoutHistory.map((p) => {
            const barWidth = (p.winnerCount / Math.max(p.participantCount, 1)) * 100;
            const dirColor = p.direction === "UP" ? "#00ff41" : "#ff3333";
            const dirSymbol = p.direction === "UP" ? "▲" : "▼";
            const stakeStr = (p.totalStake / 1e18).toFixed(4);

            return (
              <div key={p.roundId} className="waterfall-row">
                <span className="waterfall-label">
                  R#{p.roundId}{" "}
                  <span style={{ color: dirColor }}>{dirSymbol}</span>
                </span>
                <span className="dim waterfall-stats">
                  {p.winnerCount}/{p.participantCount}
                </span>
                <div className="waterfall-bar-container">
                  <div
                    className="waterfall-bar"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: dirColor,
                    }}
                  />
                </div>
                <span className="dim waterfall-amount">{stakeStr} STT</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
