// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IHydraProportionalStrategy} from "./interfaces/IHydraProportionalStrategy.sol";

/// @notice Nontransferable ownership of cash and actual strategy collateral units.
/// @dev No NAV report is used to mint shares or settle withdrawals. Production
/// still requires a reviewed concrete adapter, executable quotes and wallet transport.
contract HydraProportionalVault is Ownable2Step, ReentrancyGuard {
    bytes32 public constant accountingModel = keccak256("HYDRA_PROPORTIONAL_V1");
    uint256 public constant BPS = 10_000;
    uint256 public constant VIRTUAL_SHARES = 1_000_000;
    uint256 public constant PERFORMANCE_FEE_BPS = 1_000;
    uint256 public constant PLATFORM_FEE_SHARE_BPS = 7_000;
    uint256 public constant RESERVE_BPS = 3_000;
    uint256 public constant MAX_TOKEN_EXPOSURE_BPS = 2_000;
    uint256 public constant MAX_COMPONENTS = 48;
    IHydraProportionalStrategy public immutable strategy;
    address public immutable platformFeeRecipient;
    address public immutable holderFeeRecipient;
    uint256 public immutable maxExecutionLossBps;
    address public operator;
    bool public depositsOpen;
    uint256 public totalShares;
    uint256 public platformFees;
    uint256 public holderFees;
    mapping(address => uint256) public sharesOf;
    mapping(address => uint256) public feeBasisHype;
    enum RequestState { None, Pending, Claimed, Cancelled }
    struct RedeemRequest {
        address account;
        uint256 shares;
        uint256 basisHype;
        uint256 minHype;
        RequestState state;
    }
    uint256 public nextRequestId = 1;
    mapping(uint256 => RedeemRequest) public requests;
    mapping(address => uint256) public pendingRequestOf;

    error InvalidConfiguration();
    error Closed();
    error InvalidAmount();
    error InvalidRequest();
    error Slippage();
    error Forbidden();
    error CollateralMismatch();
    error InsufficientLiquidity();
    error RiskLimit();
    error PaymentFailed();
    error WithdrawalQuote(uint256 gross, uint256 net, uint256 fee);
    event Deposit(address indexed account, uint256 hype, uint256 shares);
    event Redeemed(address indexed account, uint256 shares, uint256 grossHype, uint256 netHype, uint256 feeHype, uint256 basisHype);
    event RedemptionRequested(uint256 indexed id, address indexed account, uint256 shares, uint256 minHype);
    event RedemptionCancelled(uint256 indexed id);
    event RedemptionMinimumUpdated(uint256 indexed id, uint256 minHype);
    event FeesClaimed(address indexed recipient, bool holderStream, uint256 hype);
    event DepositsChanged(bool open);
    event OperatorChanged(address indexed operator);
    event StrategyInvested(uint256 hype);
    event StrategyWithdrawn(uint256 hypeReceived);

    constructor(
        address owner_, address operator_, IHydraProportionalStrategy strategy_,
        address platform_, address holders_, uint256 executionLossBps_
    ) Ownable(owner_) {
        if (
            operator_ == address(0) || platform_ == address(0) || holders_ == address(0) ||
            platform_ == address(this) || holders_ == address(this) ||
            address(strategy_).code.length == 0 || strategy_.vault() != address(this) ||
            executionLossBps_ > 300
        ) revert InvalidConfiguration();
        strategy = strategy_;
        operator = operator_;
        platformFeeRecipient = platform_;
        holderFeeRecipient = holders_;
        maxExecutionLossBps = executionLossBps_;
    }
    receive() external payable {}

    function availableLiquidity() public view returns (uint256) {
        uint256 liabilities = platformFees + holderFees;
        if (address(this).balance < liabilities) revert InsufficientLiquidity();
        return address(this).balance - liabilities;
    }

    /// @notice An executable liquidation estimate, never a share issuance price.
    function quotePortfolio() external nonReentrant returns (uint256) {
        strategy.sync();
        return _liquidationRiskCheck(false);
    }
    function quoteWithdrawal(address account, uint256 shares) external nonReentrant returns (uint256 gross, uint256 net, uint256 fee) {
        uint256 owned = sharesOf[account];
        if (shares == 0 || shares > owned) revert InvalidAmount();
        return _withdrawalQuote(shares, Math.mulDiv(feeBasisHype[account], shares, owned));
    }
    function quotePendingWithdrawal(uint256 id) external nonReentrant returns (uint256 gross, uint256 net, uint256 fee) {
        RedeemRequest storage request = requests[id];
        if (request.state != RequestState.Pending) revert InvalidRequest();
        return _withdrawalQuote(request.shares, request.basisHype);
    }
    /// @dev Always reverts. Neither collateral nor accounting changes can persist.
    function simulateWithdrawal(uint256 shares, uint256 basis) external {
        if (msg.sender != address(this)) revert Forbidden();
        uint256 gross = _unwind(shares);
        if (gross == 0) revert InvalidAmount();
        uint256 fee = _performanceFee(gross, basis);
        revert WithdrawalQuote(gross, gross - fee, fee);
    }

    /// @notice Buy an exact quantity of shares with a maximum native HYPE budget.
    /// Excess is refunded; fee basis records actual HYPE spent, not the maximum.
    /// Use eth_call simulation for executable quotes, never a reported NAV.
    function deposit(uint256 targetShares) external payable nonReentrant returns (uint256 minted, uint256 spentHype) {
        if (!depositsOpen) revert Closed();
        if (targetShares == 0 || msg.value == 0) revert InvalidAmount();
        strategy.sync();
        _requireNoStrategyCash();
        uint256 cashBefore = availableLiquidity() - msg.value;
        uint256 denominator = totalShares + VIRTUAL_SHARES;
        uint256 cashRequired = Math.mulDiv(cashBefore + 1, targetShares, denominator, Math.Rounding.Ceil);
        if (cashRequired > msg.value) revert Slippage();
        _joinCollateral(targetShares, denominator, msg.value - cashRequired);
        uint256 cashAfter = availableLiquidity();
        if (cashAfter < cashBefore + cashRequired) revert CollateralMismatch();
        uint256 refund = cashAfter - cashBefore - cashRequired;
        if (refund > msg.value) revert CollateralMismatch();
        spentHype = msg.value - refund;
        minted = targetShares;
        sharesOf[msg.sender] += minted;
        feeBasisHype[msg.sender] += spentHype;
        totalShares += minted;
        if (refund > 0) _pay(msg.sender, refund);
        emit Deposit(msg.sender, spentHype, minted);
    }

    function redeem(uint256 shares, uint256 minHype) external nonReentrant returns (uint256 netHype) {
        uint256 basis = _takeShares(msg.sender, shares);
        return _settle(msg.sender, shares, basis, minHype);
    }
    function requestRedeem(uint256 shares, uint256 minHype) external nonReentrant returns (uint256 id) {
        if (pendingRequestOf[msg.sender] != 0) revert InvalidRequest();
        uint256 basis = _takeShares(msg.sender, shares);
        id = nextRequestId++;
        requests[id] = RedeemRequest(msg.sender, shares, basis, minHype, RequestState.Pending);
        pendingRequestOf[msg.sender] = id;
        emit RedemptionRequested(id, msg.sender, shares, minHype);
    }
    function claimRedeem(uint256 id) external nonReentrant returns (uint256 netHype) {
        RedeemRequest storage request = requests[id];
        if (request.state != RequestState.Pending) revert InvalidRequest();
        request.state = RequestState.Claimed;
        pendingRequestOf[request.account] = 0;
        return _settle(request.account, request.shares, request.basisHype, request.minHype);
    }
    function cancelRedeem(uint256 id) external nonReentrant {
        RedeemRequest storage request = requests[id];
        if (request.state != RequestState.Pending || request.account != msg.sender) revert InvalidRequest();
        request.state = RequestState.Cancelled;
        pendingRequestOf[msg.sender] = 0;
        sharesOf[msg.sender] += request.shares;
        feeBasisHype[msg.sender] += request.basisHype;
        emit RedemptionCancelled(id);
    }
    function setRedeemMinimum(uint256 id, uint256 minHype) external {
        RedeemRequest storage request = requests[id];
        if (request.state != RequestState.Pending || request.account != msg.sender) revert InvalidRequest();
        request.minHype = minHype;
        emit RedemptionMinimumUpdated(id, minHype);
    }
    function claimFees(bool holderStream) external nonReentrant {
        uint256 amount = holderStream ? holderFees : platformFees;
        if (amount == 0) revert InvalidAmount();
        availableLiquidity();
        address recipient = holderStream ? holderFeeRecipient : platformFeeRecipient;
        if (holderStream) holderFees = 0;
        else platformFees = 0;
        _pay(recipient, amount);
        emit FeesClaimed(recipient, holderStream, amount);
    }
    function setDepositsOpen(bool open) external onlyOwner {
        depositsOpen = open;
        emit DepositsChanged(open);
    }
    function setOperator(address next) external onlyOwner {
        if (next == address(0)) revert InvalidConfiguration();
        operator = next;
        emit OperatorChanged(next);
    }

    /// @notice Allocation uses actual liquidation simulation, not a signed price report.
    function invest(uint256 hype, uint256 minValueOut) external nonReentrant {
        if (msg.sender != operator) revert Forbidden();
        if (!depositsOpen) revert Closed();
        if (hype == 0 || hype > availableLiquidity()) revert InvalidAmount();
        strategy.sync();
        uint256 beforeAssets = _liquidationRiskCheck(false);
        strategy.invest{value: hype}();
        _requireNoStrategyCash();
        uint256 afterAssets = _liquidationRiskCheck(true);
        if (afterAssets + Math.mulDiv(hype, maxExecutionLossBps, BPS) < beforeAssets) revert Slippage();
        if (afterAssets + hype < beforeAssets + minValueOut) revert Slippage();
        emit StrategyInvested(hype);
    }

    /// @notice Rebalance by withdrawing an actual fraction, not a priced HYPE IOU.
    function withdrawStrategy(uint256 fractionBps, uint256 minHypeOut) external nonReentrant {
        if (msg.sender != owner() && msg.sender != operator) revert Forbidden();
        if (fractionBps == 0 || fractionBps > BPS || minHypeOut == 0) revert InvalidAmount();
        strategy.sync();
        _requireNoStrategyCash();
        uint256 cashBefore = availableLiquidity();
        uint256 beforeAssets = _liquidationRiskCheck(false);
        (bytes32[] memory ids, uint256[] memory beforeBalances) = _components();
        strategy.exitProportional(fractionBps, BPS);
        _checkRemaining(ids, beforeBalances, fractionBps, BPS);
        uint256 received = availableLiquidity() - cashBefore;
        if (received < minHypeOut) revert Slippage();
        uint256 traded = Math.mulDiv(beforeAssets - cashBefore, fractionBps, BPS);
        if (_liquidationRiskCheck(false) + Math.mulDiv(traded, maxExecutionLossBps, BPS) < beforeAssets) revert Slippage();
        emit StrategyWithdrawn(received);
    }

    function _settle(address account, uint256 shares, uint256 basis, uint256 minimum) internal returns (uint256 net) {
        uint256 gross = _unwind(shares);
        if (gross == 0) revert InvalidAmount();
        uint256 fee = _performanceFee(gross, basis);
        net = gross - fee;
        if (net < minimum) revert Slippage();
        totalShares -= shares;
        uint256 platform = Math.mulDiv(fee, PLATFORM_FEE_SHARE_BPS, BPS);
        platformFees += platform;
        holderFees += fee - platform;
        _pay(account, net);
        emit Redeemed(account, shares, gross, net, fee, basis);
    }
    function _unwind(uint256 shares) internal returns (uint256 gross) {
        strategy.sync();
        _requireNoStrategyCash();
        uint256 denominator = totalShares + VIRTUAL_SHARES;
        uint256 cashBefore = availableLiquidity();
        uint256 cashPart = Math.mulDiv(cashBefore + 1, shares, denominator);
        (bytes32[] memory ids, uint256[] memory beforeBalances) = _components();
        strategy.exitProportional(shares, denominator);
        _checkRemaining(ids, beforeBalances, shares, denominator);
        uint256 cashAfter = availableLiquidity();
        if (cashAfter < cashBefore) revert CollateralMismatch();
        gross = cashPart + cashAfter - cashBefore;
    }
    function _joinCollateral(uint256 numerator, uint256 denominator, uint256 budget) internal {
        (bytes32[] memory ids, uint256[] memory beforeBalances) = _components();
        strategy.joinProportional{value: budget}(numerator, denominator);
        _requireNoStrategyCash();
        (bytes32[] memory afterIds, uint256[] memory afterBalances) = _components();
        _sameSchema(ids, afterIds);
        for (uint256 i; i < ids.length; ++i) {
            uint256 required = beforeBalances[i] + Math.mulDiv(
                beforeBalances[i], numerator, denominator, Math.Rounding.Ceil
            );
            if (afterBalances[i] < required) revert CollateralMismatch();
        }
    }
    function _takeShares(address account, uint256 shares) internal returns (uint256 basis) {
        uint256 owned = sharesOf[account];
        if (shares == 0 || shares > owned) revert InvalidAmount();
        basis = Math.mulDiv(feeBasisHype[account], shares, owned);
        sharesOf[account] = owned - shares;
        feeBasisHype[account] -= basis;
    }
    function _components() internal view returns (bytes32[] memory ids, uint256[] memory balances) {
        (ids, balances) = strategy.components();
        if (ids.length != balances.length || ids.length > MAX_COMPONENTS) revert CollateralMismatch();
        for (uint256 i; i < ids.length; ++i) {
            if (ids[i] == bytes32(0) || (i > 0 && uint256(ids[i]) <= uint256(ids[i - 1]))) {
                revert CollateralMismatch();
            }
        }
    }
    function _sameSchema(bytes32[] memory beforeIds, bytes32[] memory afterIds) internal pure {
        if (beforeIds.length != afterIds.length) revert CollateralMismatch();
        for (uint256 i; i < beforeIds.length; ++i) if (beforeIds[i] != afterIds[i]) revert CollateralMismatch();
    }
    function _checkRemaining(bytes32[] memory ids, uint256[] memory beforeBalances, uint256 numerator, uint256 denominator) internal view {
        _requireNoStrategyCash();
        (bytes32[] memory afterIds, uint256[] memory afterBalances) = _components();
        _sameSchema(ids, afterIds);
        for (uint256 i; i < ids.length; ++i) {
            uint256 remaining = beforeBalances[i] - Math.mulDiv(beforeBalances[i], numerator, denominator);
            if (afterBalances[i] != remaining) revert CollateralMismatch();
        }
    }
    function _requireNoStrategyCash() internal view {
        if (address(strategy).balance != 0) revert CollateralMismatch();
    }
    function _liquidationRiskCheck(bool enforceLimits) internal returns (uint256 assets) {
        _requireNoStrategyCash();
        (bytes32[] memory ids, uint256[] memory balances) = _components();
        bytes32 stateHash = keccak256(abi.encode(ids, balances));
        uint256 cash = availableLiquidity();
        (uint256 invested, address[] memory tokens, uint256[] memory values) = strategy.quoteLiquidation();
        (bytes32[] memory afterIds, uint256[] memory afterBalances) = _components();
        if (stateHash != keccak256(abi.encode(afterIds, afterBalances)) || availableLiquidity() != cash) revert CollateralMismatch();
        _requireNoStrategyCash();
        assets = cash + invested;
        if (tokens.length != values.length || tokens.length > 16) revert RiskLimit();
        if (!enforceLimits) return assets;
        if (cash < Math.mulDiv(assets, RESERVE_BPS, BPS, Math.Rounding.Ceil)) revert RiskLimit();
        uint256 exposure;
        for (uint256 i; i < tokens.length; ++i) {
            if (tokens[i].code.length == 0 || values[i] > Math.mulDiv(assets, MAX_TOKEN_EXPOSURE_BPS, BPS)) revert RiskLimit();
            for (uint256 j; j < i; ++j) if (tokens[j] == tokens[i]) revert RiskLimit();
            exposure += values[i];
        }
        if (exposure > invested) revert RiskLimit();
    }
    function _pay(address account, uint256 hype) internal {
        (bool ok,) = account.call{value: hype}("");
        if (!ok) revert PaymentFailed();
    }
    function _performanceFee(uint256 gross, uint256 basis) internal pure returns (uint256) {
        return gross > basis ? Math.mulDiv(gross - basis, PERFORMANCE_FEE_BPS, BPS) : 0;
    }
    function _withdrawalQuote(uint256 shares, uint256 basis) private returns (uint256 gross, uint256 net, uint256 fee) {
        (bool ok, bytes memory result) = address(this).call(abi.encodeCall(this.simulateWithdrawal, (shares, basis)));
        if (ok || result.length != 100 || bytes4(result) != WithdrawalQuote.selector) {
            assembly ("memory-safe") { revert(add(result, 32), mload(result)) }
        }
        assembly ("memory-safe") {
            gross := mload(add(result, 36))
            net := mload(add(result, 68))
            fee := mload(add(result, 100))
        }
    }
}
