import { useGameStore } from "../store/gameStore";

const typeColors: Record<string, string> = {
  OPEN: "#00ff41",
  COMMIT: "#00bfff",
  RESOLVE: "#ffff00",
  PAYOUT: "#ffff00",
  PRICE: "#444",
};

export function ActivityFeed() {
  const { activityFeed } = useGameStore();

  return (
    <div className="panel feed-panel">
      <div className="panel-title">ACTIVITY FEED</div>
      <div className="feed-scroll">
        {activityFeed.length === 0 ? (
          <div className="dim feed-empty">Waiting for events...</div>
        ) : (
          activityFeed.map((item) => (
            <div key={item.id} className="feed-item">
              <span className="dim">
                {new Date(item.timestamp).toLocaleTimeString("en-US", {
                  hour12: false,
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
              <span style={{ color: typeColors[item.type] || "#00ff41" }}>
                {" > "}
                {item.message}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
