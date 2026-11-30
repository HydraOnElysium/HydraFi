// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IHydraProportionalStrategy} from "../../src/interfaces/IHydraProportionalStrategy.sol";

/// @dev All contracts in this file are local test fixtures, never production adapters.
contract MockBasketToken {}
contract MockBasketBank {
    address public immutable strategy;
    constructor() { strategy = msg.sender; }
    receive() external payable {}
    function pay(uint256 amount) external {
        require(msg.sender == strategy);
        (bool ok,) = strategy.call{value: amount}("");
        require(ok);
    }
}

contract MockProportionalStrategy is IHydraProportionalStrategy {
    address public immutable override vault;
    MockBasketBank public immutable bank;
    address public immutable token0;
    address public immutable token1;
    uint256[2] public units;
    uint256[2] public prices = [uint256(1e18), uint256(1e18)];
    uint256 public quoteMultiplier = 1;
    bool public underJoin;
    bool public overExit;
    bool public alterSchema;
    bool public changedSchema;
    bool public duplicateSchema;
    bool public mutateQuote;
    uint256 public investmentLossBps;

    modifier onlyVault() { require(msg.sender == vault); _; }
    constructor(address vault_) {
        vault = vault_;
        bank = new MockBasketBank();
        token0 = address(new MockBasketToken());
        token1 = address(new MockBasketToken());
    }
    receive() external payable {}
    function setPrice(uint256 i, uint256 price) external { require(price > 0); prices[i] = price; }
    function setFaults(bool join_, bool exit_, bool schema_, bool duplicate_, bool quote_) external {
        underJoin = join_; overExit = exit_; alterSchema = schema_; duplicateSchema = duplicate_; mutateQuote = quote_;
    }
    function setQuoteMultiplier(uint256 value) external { quoteMultiplier = value; }
    function setInvestmentLoss(uint256 bps) external { investmentLossBps = bps; }
    function sync() external onlyVault { _flush(); }
    function components() external view returns (bytes32[] memory ids, uint256[] memory balances) {
        ids = new bytes32[](2);
        balances = new uint256[](2);
        ids[0] = bytes32(uint256(1));
        ids[1] = bytes32(uint256(duplicateSchema ? 1 : changedSchema ? 3 : 2));
        balances[0] = units[0];
        balances[1] = units[1];
    }
    function joinProportional(uint256 numerator, uint256 denominator) external payable onlyVault {
        uint256 cost;
        uint256[2] memory extra;
        for (uint256 i; i < 2; i++) {
            extra[i] = Math.mulDiv(units[i], numerator, denominator, Math.Rounding.Ceil);
            cost += Math.mulDiv(extra[i], prices[i], 1e18, Math.Rounding.Ceil);
        }
        require(msg.value >= cost, "Fixture join budget");
        for (uint256 i; i < 2; i++) units[i] += underJoin && extra[i] > 0 ? extra[i] - 1 : extra[i];
        if (alterSchema) changedSchema = true;
        (bool ok,) = address(bank).call{value: cost}("");
        require(ok);
        _flush();
    }
    function exitProportional(uint256 numerator, uint256 denominator) external onlyVault {
        uint256 output;
        for (uint256 i; i < 2; i++) {
            uint256 removed = Math.mulDiv(units[i], numerator, denominator);
            if (overExit && removed < units[i]) removed++;
            units[i] -= removed;
            output += Math.mulDiv(removed, prices[i], 1e18);
        }
        bank.pay(output);
        _flush();
    }
    function invest() external payable onlyVault {
        uint256 purchased = msg.value - Math.mulDiv(msg.value, investmentLossBps, 10_000);
        units[0] += Math.mulDiv(purchased / 2, 1e18, prices[0]);
        units[1] += Math.mulDiv(purchased - purchased / 2, 1e18, prices[1]);
        (bool ok,) = address(bank).call{value: msg.value}("");
        require(ok);
    }
    function quoteLiquidation() external onlyVault returns (uint256 hype, address[] memory tokens, uint256[] memory values) {
        if (mutateQuote) units[0]++;
        tokens = new address[](2);
        values = new uint256[](2);
        tokens[0] = token0;
        tokens[1] = token1;
        for (uint256 i; i < 2; i++) {
            uint256 value = Math.mulDiv(units[i], prices[i], 1e18) * quoteMultiplier;
            hype += value;
            values[i] = value / 2;
        }
    }
    function _flush() internal {
        uint256 amount = address(this).balance;
        if (amount > 0) {
            (bool ok,) = vault.call{value: amount}("");
            require(ok);
        }
    }
}
