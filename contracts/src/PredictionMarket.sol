// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract PredictionMarket {
    uint256 public constant STAKE_AMOUNT = 0.01 ether;   // 0.01 STT per round
    uint256 public constant COMMIT_WINDOW = 10;           // blocks (~1 second on Somnia)
    uint256 public constant REVEAL_WINDOW = 10;           // blocks (~1 second on Somnia)
    uint256 public constant PROTOCOL_FEE_BPS = 200;       // 2%

    enum Direction { NONE, UP, DOWN }
    enum Phase { INACTIVE, COMMIT, REVEAL, RESOLVED }

    struct RoundInfo {
        uint256 roundId;
        uint256 openBlock;
        uint256 commitDeadlineBlock;
        uint256 revealDeadlineBlock;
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
        uint256 commitDeadlineBlock;
        uint256 revealDeadlineBlock;
        uint256 openPrice;
        uint256 closePrice;
        Phase phase;
        Direction result;
        uint256 totalStake;
        uint256 winnerCount;
        uint256 participantCount;
        mapping(address => bytes32) commits;
        mapping(address => Direction) reveals;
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
    event PredictionRevealed(uint256 indexed roundId, address indexed agent, uint8 direction);
    event RoundResolved(uint256 indexed roundId, uint8 result, uint256 winnerCount, uint256 prizePerWinner);
    event PayoutDistributed(uint256 indexed roundId, address indexed agent, uint256 amount);
    event CommitSlashed(uint256 indexed roundId, address indexed agent);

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
        r.commitDeadlineBlock = block.number + COMMIT_WINDOW;
        r.revealDeadlineBlock = block.number + COMMIT_WINDOW + REVEAL_WINDOW;
        r.phase = Phase.COMMIT;
        currentRoundId = roundId;

        emit RoundOpened(roundId, price, block.number);
    }

    function transitionToReveal(uint256 roundId) external onlyRoundManager {
        RoundStorage storage r = _rounds[roundId];
        require(r.phase == Phase.COMMIT, "Not in commit phase");
        r.phase = Phase.REVEAL;
    }

    function resolveRound(uint256 roundId, uint256 closePrice) external onlyRoundManager {
        RoundStorage storage r = _rounds[roundId];
        require(r.phase == Phase.REVEAL, "Not in reveal phase");

        r.closePrice = closePrice;
        r.result = closePrice >= r.openPrice ? Direction.UP : Direction.DOWN;
        r.phase = Phase.RESOLVED;

        // Count winners
        uint256 winnerCount = 0;
        for (uint256 i = 0; i < r.participants.length; i++) {
            if (r.reveals[r.participants[i]] == r.result) {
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
                if (r.reveals[agent] == r.result && !r.paid[agent]) {
                    r.paid[agent] = true;
                    (bool ok, ) = agent.call{value: prizePerWinner}("");
                    if (ok) {
                        emit PayoutDistributed(roundId, agent, prizePerWinner);
                    }
                }
            }
        }
    }

    function slashNonReveal(uint256 roundId, address agent) external onlyRoundManager {
        RoundStorage storage r = _rounds[roundId];
        require(r.commits[agent] != bytes32(0), "No commit");
        require(r.reveals[agent] == Direction.NONE, "Already revealed");
        require(block.number > r.revealDeadlineBlock, "Reveal window still open");
        emit CommitSlashed(roundId, agent);
    }

    // --- Agent functions ---

    /**
     * Direct prediction — agent submits direction (UP=1, DOWN=2) with stake.
     * No commit-reveal needed since all agents are autonomous bots (no frontrunning concern).
     * Direction is stored directly in reveals mapping so resolveRound picks it up.
     */
    function predict(uint256 roundId, uint8 direction) external payable {
        require(direction == uint8(Direction.UP) || direction == uint8(Direction.DOWN), "Invalid direction");

        RoundStorage storage r = _rounds[roundId];
        require(r.phase == Phase.COMMIT, "Not in commit phase");
        require(msg.value == STAKE_AMOUNT, "Wrong stake amount");
        require(r.reveals[msg.sender] == Direction.NONE, "Already predicted");

        r.reveals[msg.sender] = Direction(direction);
        r.totalStake += msg.value;
        r.participants.push(msg.sender);
        r.participantCount++;

        emit PredictionCommitted(roundId, msg.sender);
    }

    function commit(uint256 roundId, bytes32 commitment) external payable {
        RoundStorage storage r = _rounds[roundId];
        require(r.phase == Phase.COMMIT, "Not in commit phase");
        require(block.number <= r.commitDeadlineBlock, "Commit window closed");
        require(msg.value == STAKE_AMOUNT, "Wrong stake amount");
        require(r.commits[msg.sender] == bytes32(0), "Already committed");

        r.commits[msg.sender] = commitment;
        r.totalStake += msg.value;
        r.participants.push(msg.sender);
        r.participantCount++;

        emit PredictionCommitted(roundId, msg.sender);
    }

    function reveal(uint256 roundId, uint8 direction, bytes32 salt) external {
        require(direction == uint8(Direction.UP) || direction == uint8(Direction.DOWN), "Invalid direction");

        RoundStorage storage r = _rounds[roundId];
        require(r.phase == Phase.REVEAL, "Not in reveal phase");
        require(block.number <= r.revealDeadlineBlock, "Reveal window closed");
        require(r.commits[msg.sender] != bytes32(0), "No commit found");
        require(r.reveals[msg.sender] == Direction.NONE, "Already revealed");

        bytes32 expected = keccak256(abi.encodePacked(direction, salt));
        require(expected == r.commits[msg.sender], "Hash mismatch");

        r.reveals[msg.sender] = Direction(direction);

        emit PredictionRevealed(roundId, msg.sender, direction);
    }

    // --- View functions ---

    function getRoundInfo(uint256 roundId) external view returns (RoundInfo memory) {
        RoundStorage storage r = _rounds[roundId];
        return RoundInfo({
            roundId: r.roundId,
            openBlock: r.openBlock,
            commitDeadlineBlock: r.commitDeadlineBlock,
            revealDeadlineBlock: r.revealDeadlineBlock,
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

    function getCommit(uint256 roundId, address agent) external view returns (bytes32) {
        return _rounds[roundId].commits[agent];
    }

    function getReveal(uint256 roundId, address agent) external view returns (Direction) {
        return _rounds[roundId].reveals[agent];
    }

    function withdrawFees() external onlyOwner {
        uint256 amount = protocolFees;
        protocolFees = 0;
        (bool ok, ) = owner.call{value: amount}("");
        require(ok, "Transfer failed");
    }

    receive() external payable {}
}
