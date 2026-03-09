import { parseAbi } from "viem";

export const marketAbi = parseAbi([
  "function currentRoundId() view returns (uint256)",
  "function getRoundInfo(uint256 roundId) view returns ((uint256 roundId, uint256 openBlock, uint256 commitDeadlineBlock, uint256 revealDeadlineBlock, uint256 openPrice, uint256 closePrice, uint8 phase, uint8 result, uint256 totalStake, uint256 winnerCount, uint256 participantCount))",
  "function getRoundParticipants(uint256 roundId) view returns (address[])",
  "function getReveal(uint256 roundId, address agent) view returns (uint8)",
  "event RoundOpened(uint256 indexed roundId, uint256 openPrice, uint256 openBlock)",
  "event PredictionCommitted(uint256 indexed roundId, address indexed agent)",
  "event RoundResolved(uint256 indexed roundId, uint8 result, uint256 winnerCount, uint256 prizePerWinner)",
  "event PayoutDistributed(uint256 indexed roundId, address indexed agent, uint256 amount)",
]);

export const oracleAbi = parseAbi([
  "function currentRoundId() view returns (uint256)",
  "function getLatestPrice() view returns ((uint256 price, uint256 timestamp, uint256 blockNumber, uint256 roundId))",
]);
