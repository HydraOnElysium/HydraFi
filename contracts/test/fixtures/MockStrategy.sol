// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IHydraStrategy} from "../../src/interfaces/IHydraStrategy.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Test fixture only. This is not a production liquidity integration.
contract MockStrategy is IHydraStrategy {
    address public immutable override vault;
    uint256 public value;
    uint256 public valuationTime;
    uint256 public executionLossBps;
    address[] internal tokens;
    uint256[] internal tokenValues;

    constructor(address vault_) { vault = vault_; }
    receive() external payable {}

    function setValue(uint256 next) external { value = next; }
    function setValuationTime(uint256 time) external { valuationTime = time; }
    function setExecutionLoss(uint256 bps) external { executionLossBps = bps; }
    function setExposures(address[] calldata assets, uint256[] calldata values) external {
        tokens = assets;
        tokenValues = values;
    }
    function totalAssetsHype() external view returns (uint256, uint256) {
        return (value, valuationTime == 0 ? block.timestamp : valuationTime);
    }
    function exposures() external view returns (address[] memory, uint256[] memory) {
        return (tokens, tokenValues);
    }
    function invest(uint256 minValueOut) external payable {
        require(msg.sender == vault);
        uint256 added = msg.value - msg.value * executionLossBps / 10_000;
        require(added >= minValueOut);
        value += added;
    }
    function withdraw(uint256 assets, uint256 minHypeOut) external {
        require(msg.sender == vault);
        require(assets <= value && assets <= address(this).balance);
        uint256 paid = assets - assets * executionLossBps / 10_000;
        require(paid >= minHypeOut);
        value -= assets;
        (bool ok,) = vault.call{value: paid}("");
        require(ok);
    }
}

contract MockAsset {}

/// @dev Snapshot tests only; this is not a Montra token implementation.
contract MockHolderToken is ERC20 {
    mapping(address => bool) public isExcluded;
    uint256 public excludedSupply;
    constructor() ERC20("Fixture holder", "FIX") {}
    function mint(address to, uint256 value) external { _mint(to, value); }
    function burn(uint256 value) external { _burn(msg.sender, value); }
    function setExcluded(address account, bool excluded) external {
        if (isExcluded[account] == excluded) return;
        if (excluded) excludedSupply += balanceOf(account);
        else excludedSupply -= balanceOf(account);
        isExcluded[account] = excluded;
    }
    function eligibleSupply() external view returns (uint256) { return totalSupply() - excludedSupply; }
    function _update(address from, address to, uint256 value) internal override {
        if (isExcluded[from]) excludedSupply -= value;
        if (isExcluded[to]) excludedSupply += value;
        super._update(from, to, value);
    }
}

interface IVaultActions {
    function deposit(uint256 minShares) external payable returns (uint256);
    function redeem(uint256 shares, uint256 minHype) external returns (uint256);
    function sharesOf(address account) external view returns (uint256);
}

contract ReentryReceiver {
    IVaultActions public immutable target;
    bool public attempted;
    bool public reentered;
    constructor(IVaultActions target_) { target = target_; }
    function enter() external payable { target.deposit{value: msg.value}(0); }
    function exit() external { target.redeem(target.sharesOf(address(this)), 0); }
    receive() external payable {
        attempted = true;
        (reentered,) = address(target).call{value: 1}(abi.encodeCall(IVaultActions.deposit, (0)));
    }
}

/// @dev Tests native payment rollback and recursive claim protection.
contract RewardReceiver {
    address public immutable rewards;
    uint256 internal epoch;
    uint256 internal amount;
    bytes32[] internal proof;
    bool public rejectPayment;
    bool public attempted;
    bool public reentered;
    constructor(address rewards_) { rewards = rewards_; }
    function configure(uint256 epoch_, uint256 amount_, bytes32[] calldata proof_, bool reject_) external {
        epoch = epoch_;
        amount = amount_;
        proof = proof_;
        rejectPayment = reject_;
    }
    receive() external payable {
        require(!rejectPayment);
        attempted = true;
        (reentered,) = rewards.call(abi.encodeWithSignature(
            "claim(uint256,address,uint256,bytes32[])", epoch, address(this), amount, proof
        ));
    }
}
