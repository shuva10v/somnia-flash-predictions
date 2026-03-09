import { useGameStore } from "../store/gameStore";

export function AgentLeaderboard() {
  const { agents } = useGameStore();

  const sorted = [...agents.values()].sort(
    (a, b) => b.wins - a.wins || b.predictions - a.predictions
  );

  return (
    <div className="panel">
      <div className="panel-title">AGENT LEADERBOARD</div>
      <div className="leaderboard">
        <div className="leaderboard-header">
          <span className="lb-rank">#</span>
          <span className="lb-agent">AGENT</span>
          <span className="lb-stat">PRED</span>
          <span className="lb-stat">W</span>
          <span className="lb-stat">L</span>
          <span className="lb-action">LAST ACTION</span>
        </div>
        {sorted.length === 0 ? (
          <div className="dim" style={{ padding: "0.5rem" }}>
            No agents detected...
          </div>
        ) : (
          sorted.slice(0, 15).map((agent, i) => (
            <div key={agent.address} className="leaderboard-row">
              <span className="lb-rank dim">{i + 1}</span>
              <span className="lb-agent">
                {agent.address.slice(0, 8)}...{agent.address.slice(-4)}
              </span>
              <span className="lb-stat">{agent.predictions}</span>
              <span className="lb-stat" style={{ color: "#00ff41" }}>
                {agent.wins}
              </span>
              <span className="lb-stat" style={{ color: "#ff3333" }}>
                {agent.losses}
              </span>
              <span className="lb-action dim">
                {agent.lastAction || "—"}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
