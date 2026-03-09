import { Direction, type Strategy, type PricePoint, type RoundResult, type DirectionType } from "./types.js";

export class RandomStrategy implements Strategy {
  name = "random";

  decide(_currentPrice: number, _priceHistory: PricePoint[], _roundHistory: RoundResult[]): DirectionType {
    return Math.random() > 0.5 ? Direction.UP : Direction.DOWN;
  }
}
