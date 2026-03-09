// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract PredictionMarket {
    uint256 public constant STAKE_AMOUNT = 0.01 ether;   // 0.01 STT per round
    uint256 public constant PROTOCOL_FEE_BPS = 200;       // 2%

    enum Direction { NONE, UP, DOWN }
    enum Phase { INACTIVE, COMMIT, RESOLVED }

    struct RoundInfo {
        uint256 roundId;
        uint256 openBlock;
        uint256 openPrice;
        uint256 closePrice;
        Phase phase;
        Direction result;
        uint256 totalStake;
        uint256 winnerCount;
        uint256 participantCount;
    }

    struct RoundStorage {
        uint256 roundId;
        uint256 openBlock;
        uint256 openPrice;
        uint256 closePrice;
        Phase phase;
        Direction result;
        uint256 totalStake;
        uint256 winnerCount;
        uint256 participantCount;
        mapping(address => Direction) predictions;
        mapping(address => bool) paid;
        address[] participants;
    }

    mapping(uint256 => RoundStorage) internal _rounds;
    uint256 public currentRoundId;
    address public roundManager;
    address public owner;
    uint256 public protocolFees;

    event RoundOpened(uint256 indexed roundId, uint256 openPrice, uint256 openBlock);
    event PredictionCommitted(uint256 indexed roundId, address indexed agent);
    event RoundResolved(uint256 indexed roundId, uint8 result, uint256 winnerCount, uint256 prizePerWinner);
    event PayoutDistributed(uint256 indexed roundId, address indexed agent, uint256 amount);

    modifier onlyRoundManager() {
        require(msg.sender == roundManager, "Only RoundManager");
        _;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    constructor(address _roundManager) {
        owner = msg.sender;
        roundManager = _roundManager;
    }

    function setRoundManager(address _roundManager) external onlyOwner {
        require(_roundManager != address(0), "Zero address");
        roundManager = _roundManager;
    }

    // --- Round Manager functions ---

    function openRound(uint256 roundId, uint256 price) external onlyRoundManager {
        RoundStorage storage r = _rounds[roundId];
        require(r.phase == Phase.INACTIVE, "Round already active");

        r.roundId = roundId;
        r.openPrice = price;
        r.openBlock = block.number;
        r.phase = Phase.COMMIT;
        currentRoundId = roundId;

        emit RoundOpened(roundId, price, block.number);
    }

    function resolveRound(uint256 roundId, uint256 closePrice) external onlyRoundManager {
        RoundStorage storage r = _rounds[roundId];
        require(r.phase == Phase.COMMIT, "Not in commit phase");

        r.closePrice = closePrice;
        r.result = closePrice >= r.openPrice ? Direction.UP : Direction.DOWN;
        r.phase = Phase.RESOLVED;

        // Count winners
        uint256 winnerCount = 0;
        for (uint256 i = 0; i < r.participants.length; i++) {
            if (r.predictions[r.participants[i]] == r.result) {
                winnerCount++;
            }
        }
        r.winnerCount = winnerCount;

        // Calculate prize
        uint256 fee = (r.totalStake * PROTOCOL_FEE_BPS) / 10000;
        protocolFees += fee;
        uint256 prizePool = r.totalStake - fee;
        uint256 prizePerWinner = winnerCount > 0 ? prizePool / winnerCount : 0;

        emit RoundResolved(roundId, uint8(r.result), winnerCount, prizePerWinner);

        // Distribute payouts
        if (winnerCount > 0) {
            for (uint256 i = 0; i < r.participants.length; i++) {
                address agent = r.participants[i];
                if (r.predictions[agent] == r.result && !r.paid[agent]) {
                    r.paid[agent] = true;
                    (bool ok, ) = agent.call{value: prizePerWinner}("");
                    if (ok) {
                        emit PayoutDistributed(roundId, agent, prizePerWinner);
                    }
                }
            }
        }
    }

    // --- Agent functions ---

    /**
     * Direct prediction — agent submits direction (UP=1, DOWN=2) with stake.
     * Direction is stored directly so resolveRound picks it up.
     */
    function predict(uint256 roundId, uint8 direction) external payable {
        require(direction == uint8(Direction.UP) || direction == uint8(Direction.DOWN), "Invalid direction");

        RoundStorage storage r = _rounds[roundId];
        require(r.phase == Phase.COMMIT, "Not in commit phase");
        require(msg.value == STAKE_AMOUNT, "Wrong stake amount");
        require(r.predictions[msg.sender] == Direction.NONE, "Already predicted");

        r.predictions[msg.sender] = Direction(direction);
        r.totalStake += msg.value;
        r.participants.push(msg.sender);
        r.participantCount++;

        emit PredictionCommitted(roundId, msg.sender);
    }

    // --- View functions ---

    function getRoundInfo(uint256 roundId) external view returns (RoundInfo memory) {
        RoundStorage storage r = _rounds[roundId];
        return RoundInfo({
            roundId: r.roundId,
            openBlock: r.openBlock,
            openPrice: r.openPrice,
            closePrice: r.closePrice,
            phase: r.phase,
            result: r.result,
            totalStake: r.totalStake,
            winnerCount: r.winnerCount,
            participantCount: r.participantCount
        });
    }

    function getRoundParticipants(uint256 roundId) external view returns (address[] memory) {
        return _rounds[roundId].participants;
    }

    function getReveal(uint256 roundId, address agent) external view returns (Direction) {
        return _rounds[roundId].predictions[agent];
    }

    function withdrawFees() external onlyOwner {
        uint256 amount = protocolFees;
        protocolFees = 0;
        (bool ok, ) = owner.call{value: amount}("");
        require(ok, "Transfer failed");
    }

    receive() external payable {}
}
