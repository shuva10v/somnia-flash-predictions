// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./PriceOracle.sol";
import "./PredictionMarket.sol";

/**
 * RoundManager — orchestrates the round lifecycle.
 *
 * Called by the oracle feeder to open and resolve rounds.
 * Flow: openNewRound(price) → [agents predict] → resolveCurrentRound(closePrice)
 */
contract RoundManager {
    PriceOracle public immutable oracle;
    PredictionMarket public immutable market;

    uint256 public pendingRoundId;
    uint256 public lastResolvedRoundId;
    address public owner;

    event RoundOpened(uint256 indexed roundId, uint256 price);
    event RoundResolved(uint256 indexed roundId, uint256 closePrice);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    constructor(address _oracle, address payable _market) {
        oracle = PriceOracle(_oracle);
        market = PredictionMarket(_market);
        owner = msg.sender;
    }

    function openNewRound(uint256 oracleRoundId, uint256 price) external {
        require(msg.sender == address(oracle) || msg.sender == oracle.feeder() || msg.sender == owner, "Unauthorized");
        require(pendingRoundId == 0, "Round still pending");
        market.openRound(oracleRoundId, price);
        pendingRoundId = oracleRoundId;
        emit RoundOpened(oracleRoundId, price);
    }

    function resolveCurrentRound(uint256 closePrice) external {
        require(msg.sender == address(oracle) || msg.sender == oracle.feeder() || msg.sender == owner, "Unauthorized");
        require(pendingRoundId != 0, "No pending round");
        market.resolveRound(pendingRoundId, closePrice);
        lastResolvedRoundId = pendingRoundId;
        emit RoundResolved(pendingRoundId, closePrice);
        pendingRoundId = 0;
    }
}
