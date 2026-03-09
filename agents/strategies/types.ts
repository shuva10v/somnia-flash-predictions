export const Direction = {
  NONE: 0,
  UP: 1,
  DOWN: 2,
} as const;

export type DirectionType = (typeof Direction)[keyof typeof Direction];

export interface PricePoint {
  price: number;
  roundId: number;
  timestamp: number;
}

export interface RoundResult {
  roundId: number;
  openPrice: number;
  closePrice: number;
  result: DirectionType;
  winnerCount: number;
}

export interface Strategy {
  name: string;
  decide(currentPrice: number, priceHistory: PricePoint[], roundHistory: RoundResult[]): DirectionType;
}
