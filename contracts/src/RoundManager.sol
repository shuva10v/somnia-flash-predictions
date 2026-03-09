// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./PriceOracle.sol";
import "./PredictionMarket.sol";

/**
 * RoundManager — Reactive Handler for Somnia
 *
 * On Somnia testnet, this will inherit SomniaEventHandler and use _onEvent.
 * For local testing and initial deployment, we expose the handler logic as
 * public functions that can be called by the oracle feeder or a keeper.
 *
 * The reactive subscription will route PriceUpdated events to onPriceUpdated().
 */
contract RoundManager {
    PriceOracle public immutable oracle;
    PredictionMarket public immutable market;

    uint256 public pendingRoundId;
    uint256 public lastResolvedRoundId;
    address public owner;

    // For cron-based cleanup
    uint256 public lastCronBlock;

    event RoundOpened(uint256 indexed roundId, uint256 price);
    event RoundResolved(uint256 indexed roundId, uint256 closePrice);
    event CronTick(uint256 blockNumber);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    constructor(address _oracle, address payable _market) {
        oracle = PriceOracle(_oracle);
        market = PredictionMarket(_market);
        owner = msg.sender;
    }

    /**
     * Called when a new price is submitted to the oracle.
     * On Somnia, this will be triggered by the reactive subscription on PriceUpdated events.
     * For now, the oracle feeder calls this directly after submitting a price.
     */
    function onPriceUpdated(uint256 oracleRoundId, uint256 price) external {
        require(msg.sender == address(oracle) || msg.sender == oracle.feeder() || msg.sender == owner, "Unauthorized");

        if (pendingRoundId == 0) {
            // First tick — just open a round
            market.openRound(oracleRoundId, price);
            pendingRoundId = oracleRoundId;
            emit RoundOpened(oracleRoundId, price);
        } else {
            // Transition pending round to reveal phase
            market.transitionToReveal(pendingRoundId);

            // Resolve pending round with new price
            market.resolveRound(pendingRoundId, price);
            lastResolvedRoundId = pendingRoundId;
            emit RoundResolved(pendingRoundId, price);

            // Open next round
            market.openRound(oracleRoundId, price);
            pendingRoundId = oracleRoundId;
            emit RoundOpened(oracleRoundId, price);
        }
    }

    /**
     * 3-phase lifecycle functions — called individually by the feeder
     * to give agents time for commit and reveal windows.
     */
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
        market.transitionToReveal(pendingRoundId);
        market.resolveRound(pendingRoundId, closePrice);
        lastResolvedRoundId = pendingRoundId;
        emit RoundResolved(pendingRoundId, closePrice);
        pendingRoundId = 0;
    }

    /**
     * Cron tick — called periodically to handle cleanup.
     * On Somnia, triggered by cron subscription every N blocks.
     * Handles: slashing non-revealers from resolved rounds.
     */
    function cronTick() external {
        require(
            msg.sender == owner || msg.sender == address(0x0100), // Somnia Reactivity Precompile
            "Unauthorized"
        );

        lastCronBlock = block.number;
        emit CronTick(block.number);

        // Slash non-revealers from last resolved round
        if (lastResolvedRoundId > 0) {
            address[] memory participants = market.getRoundParticipants(lastResolvedRoundId);
            for (uint256 i = 0; i < participants.length; i++) {
                PredictionMarket.Direction revealed = market.getReveal(lastResolvedRoundId, participants[i]);
                if (revealed == PredictionMarket.Direction.NONE) {
                    try market.slashNonReveal(lastResolvedRoundId, participants[i]) {} catch {}
                }
            }
        }
    }

    /**
     * Emergency: allow owner to force-resolve a stuck round.
     */
    function forceResolve(uint256 roundId, uint256 closePrice) external onlyOwner {
        market.transitionToReveal(roundId);
        market.resolveRound(roundId, closePrice);
        if (pendingRoundId == roundId) {
            pendingRoundId = 0;
        }
        lastResolvedRoundId = roundId;
    }
}
