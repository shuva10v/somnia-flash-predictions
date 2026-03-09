import type { Strategy } from "./types.js";
import { MomentumStrategy } from "./momentum.js";
import { MeanReversionStrategy } from "./meanReversion.js";
import { RandomStrategy } from "./random.js";
import { ContrarianStrategy } from "./contrarian.js";
import { VolatilityStrategy } from "./volatility.js";

export type StrategyType = "momentum" | "meanReversion" | "random" | "contrarian" | "volatility";

export function createStrategy(type: StrategyType): Strategy {
  switch (type) {
    case "momentum": return new MomentumStrategy();
    case "meanReversion": return new MeanReversionStrategy();
    case "random": return new RandomStrategy();
    case "contrarian": return new ContrarianStrategy();
    case "volatility": return new VolatilityStrategy();
  }
}

// Distribution: 15 momentum, 15 meanReversion, 10 random, 5 contrarian, 5 volatility
const DISTRIBUTION: { type: StrategyType; count: number }[] = [
  { type: "momentum", count: 15 },
  { type: "meanReversion", count: 15 },
  { type: "random", count: 10 },
  { type: "contrarian", count: 5 },
  { type: "volatility", count: 5 },
];

export function getStrategyForIndex(index: number): StrategyType {
  let offset = 0;
  for (const { type, count } of DISTRIBUTION) {
    if (index < offset + count) return type;
    offset += count;
  }
  return "random"; // fallback
}

export { Direction } from "./types.js";
export type { Strategy, PricePoint, RoundResult, DirectionType } from "./types.js";
