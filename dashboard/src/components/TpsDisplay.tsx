import { useGameStore } from "../store/gameStore";

export function TpsDisplay() {
  const { tps } = useGameStore();

  return (
    <div className="panel tps-panel">
      <div className="panel-title">NETWORK TPS</div>
      <div className="tps-value">{tps > 0 ? tps.toFixed(1) : "—"}</div>
      <div className="dim" style={{ fontSize: 10, textAlign: "center" }}>
        contract tx/sec (10s avg)
      </div>
    </div>
  );
}
