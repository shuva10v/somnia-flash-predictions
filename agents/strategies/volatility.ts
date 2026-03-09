import { Direction, type Strategy, type PricePoint, type RoundResult, type DirectionType } from "./types.js";

export class VolatilityStrategy implements Strategy {
  name = "volatility";

  decide(currentPrice: number, priceHistory: PricePoint[], _roundHistory: RoundResult[]): DirectionType {
    if (priceHistory.length < 5) {
      return Math.random() > 0.5 ? Direction.UP : Direction.DOWN;
    }

    // Calculate recent volatility (std dev of last 5 price changes)
    const recent = priceHistory.slice(-6);
    const changes: number[] = [];
    for (let i = 1; i < recent.length; i++) {
      changes.push((recent[i].price - recent[i - 1].price) / recent[i - 1].price);
    }

    const mean = changes.reduce((s, c) => s + c, 0) / changes.length;
    const variance = changes.reduce((s, c) => s + (c - mean) ** 2, 0) / changes.length;
    const volatility = Math.sqrt(variance);

    // Low volatility → stable → bet UP (markets tend to drift up)
    // High volatility → unstable → bet DOWN (corrections likely)
    const threshold = 0.0001; // 0.01% threshold
    return volatility < threshold ? Direction.UP : Direction.DOWN;
  }
}
