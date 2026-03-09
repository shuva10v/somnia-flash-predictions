import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  ResponsiveContainer,
  ReferenceLine,
  Tooltip,
} from "recharts";
import { useGameStore } from "../store/gameStore";

export function PriceFeedChart() {
  const { prices, currentRound } = useGameStore();

  const data = prices.map((p) => ({
    time: new Date(p.time).toLocaleTimeString("en-US", {
      hour12: false,
      minute: "2-digit",
      second: "2-digit",
    }),
    price: p.price / 100,
    roundId: p.roundId,
  }));

  const allPrices = data.map((d) => d.price);
  const minPrice = allPrices.length > 0 ? Math.min(...allPrices) - 5 : 0;
  const maxPrice = allPrices.length > 0 ? Math.max(...allPrices) + 5 : 100;

  return (
    <div className="panel chart-panel">
      <div className="panel-title">BTC/USD PRICE FEED</div>
      <div className="chart-container">
        {data.length === 0 ? (
          <div className="dim" style={{ padding: "2rem", textAlign: "center" }}>
            Waiting for price data...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={data}>
              <XAxis
                dataKey="time"
                stroke="#444"
                tick={{ fill: "#444", fontSize: 10 }}
                interval="preserveStartEnd"
              />
              <YAxis
                stroke="#444"
                tick={{ fill: "#444", fontSize: 10 }}
                domain={[minPrice, maxPrice]}
                tickFormatter={(v: number) => v.toFixed(0)}
                width={60}
              />
              <Tooltip
                contentStyle={{
                  background: "#111",
                  border: "1px solid #1e1e1e",
                  color: "#00ff41",
                  fontSize: 11,
                }}
                labelStyle={{ color: "#444" }}
                formatter={(value: any) => [`$${Number(value).toFixed(2)}`, "BTC"]}
              />
              {currentRound.openPrice > 0 && (
                <ReferenceLine
                  y={currentRound.openPrice / 100}
                  stroke="#ffff00"
                  strokeDasharray="3 3"
                  strokeOpacity={0.4}
                />
              )}
              <Line
                type="monotone"
                dataKey="price"
                stroke="#00ff41"
                strokeWidth={2}
                dot={false}
                animationDuration={200}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
