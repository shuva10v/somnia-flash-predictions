import { Direction, type Strategy, type PricePoint, type RoundResult, type DirectionType } from "./types.js";

export class ContrarianStrategy implements Strategy {
  name = "contrarian";

  decide(_currentPrice: number, _priceHistory: PricePoint[], roundHistory: RoundResult[]): DirectionType {
    if (roundHistory.length === 0) {
      return Math.random() > 0.5 ? Direction.UP : Direction.DOWN;
    }

    // Bet against the last round's result
    const lastResult = roundHistory[roundHistory.length - 1].result;
    return lastResult === Direction.UP ? Direction.DOWN : Direction.UP;
  }
}
