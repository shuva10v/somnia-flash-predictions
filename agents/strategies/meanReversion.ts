import { Direction, type Strategy, type PricePoint, type RoundResult, type DirectionType } from "./types.js";

export class MeanReversionStrategy implements Strategy {
  name = "meanReversion";

  decide(currentPrice: number, priceHistory: PricePoint[], _roundHistory: RoundResult[]): DirectionType {
    if (priceHistory.length < 3) {
      return Math.random() > 0.5 ? Direction.UP : Direction.DOWN;
    }

    // Look at last 3 price moves — bet against the trend
    const recent = priceHistory.slice(-4);
    let upMoves = 0;
    let downMoves = 0;

    for (let i = 1; i < recent.length; i++) {
      if (recent[i].price > recent[i - 1].price) upMoves++;
      else downMoves++;
    }

    // Bet against momentum
    return upMoves > downMoves ? Direction.DOWN : Direction.UP;
  }
}
