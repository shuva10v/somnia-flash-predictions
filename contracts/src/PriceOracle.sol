// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract PriceOracle {
    address public immutable feeder;

    struct PriceData {
        uint256 price;       // BTC/USD with 2 decimal precision (e.g. $95,432.17 = 9543217)
        uint256 timestamp;
        uint256 blockNumber;
        uint256 roundId;
    }

    uint256 public currentRoundId;
    mapping(uint256 => PriceData) public prices;

    event PriceUpdated(
        uint256 indexed roundId,
        uint256 price,
        uint256 timestamp,
        uint256 blockNumber
    );

    constructor(address _feeder) {
        require(_feeder != address(0), "Zero address");
        feeder = _feeder;
    }

    function submitPrice(uint256 price) external {
        require(msg.sender == feeder, "Only feeder");
        require(price > 0, "Invalid price");

        currentRoundId++;
        prices[currentRoundId] = PriceData({
            price: price,
            timestamp: block.timestamp,
            blockNumber: block.number,
            roundId: currentRoundId
        });

        emit PriceUpdated(currentRoundId, price, block.timestamp, block.number);
    }

    function getPrice(uint256 roundId) external view returns (PriceData memory) {
        return prices[roundId];
    }

    function getLatestPrice() external view returns (PriceData memory) {
        return prices[currentRoundId];
    }
}
