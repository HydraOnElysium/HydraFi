// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IHydraStrategy} from "./interfaces/IHydraStrategy.sol";

/// @notice Native HYPE accounting foundation. Not a complete earning strategy.
/// @dev Shares are not transferable. Fees are realized on redeemed shares.
/// Production use requires a reviewed concrete adapter and transaction transport.
contract HydraVault is Ownable2Step, ReentrancyGuard {
    using Math for uint256;

    uint256 public constant BPS = 10_000;
    uint256 public constant PERFORMANCE_FEE_BPS = 1_000;
    uint256 public constant PLATFORM_FEE_SHARE_BPS = 7_000;
    uint256 public constant RESERVE_BPS = 3_000;
    uint256 public constant MAX_TOKEN_EXPOSURE_BPS = 2_000;
    uint256 public constant VIRTUAL_SHARES = 1_000_000;

    IHydraStrategy public immutable strategy;
    address public immutable platformFeeRecipient;
    address public immutable holderFeeRecipient;
    uint256 public immutable maxValuationAge;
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
    error Slippage();
    error InsufficientLiquidity();
    error StaleValuation();
    error Insolvent();
    error Forbidden();
    error InvalidRequest();
    error RiskLimit();
    error PaymentFailed();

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
        address owner_,
        address operator_,
        IHydraStrategy strategy_,
        address platform_,
        address holders_,
        uint256 valuationAge_,
        uint256 executionLossBps_
    ) Ownable(owner_) {
        if (
            operator_ == address(0) || platform_ == address(0) || holders_ == address(0) ||
            platform_ == address(this) || holders_ == address(this) ||
            address(strategy_).code.length == 0 || strategy_.vault() != address(this) ||
            valuationAge_ == 0 || valuationAge_ > 1 hours || executionLossBps_ > 300
        ) revert InvalidConfiguration();
        operator = operator_;
        strategy = strategy_;
        platformFeeRecipient = platform_;
        holderFeeRecipient = holders_;
        maxValuationAge = valuationAge_;
        maxExecutionLossBps = executionLossBps_;
    }

    receive() external payable {}

    function totalAssets() public view returns (uint256) {
        (uint256 invested, uint256 valuedAt) = strategy.totalAssetsHype();
        if (valuedAt > block.timestamp || block.timestamp - valuedAt > maxValuationAge) {
            revert StaleValuation();
        }
        uint256 gross = address(this).balance + invested;
        uint256 liability = platformFees + holderFees;
        if (gross < liability) revert Insolvent();
        return gross - liability;
    }

    function availableLiquidity() public view returns (uint256) {
        uint256 liability = platformFees + holderFees;
        return address(this).balance > liability ? address(this).balance - liability : 0;
    }

    function previewDeposit(uint256 hype) external view returns (uint256) {
        return Math.mulDiv(hype, totalShares + VIRTUAL_SHARES, totalAssets() + 1);
    }

    function previewRedeem(uint256 shares, uint256 basisHype) public view returns (uint256 gross, uint256 net, uint256 fee) {
        gross = Math.mulDiv(shares, totalAssets() + 1, totalShares + VIRTUAL_SHARES);
        fee = gross > basisHype ? Math.mulDiv(gross - basisHype, PERFORMANCE_FEE_BPS, BPS) : 0;
        net = gross - fee;
    }

    function deposit(uint256 minShares) external payable nonReentrant returns (uint256 minted) {
        if (!depositsOpen) revert Closed();
        if (msg.value == 0) revert InvalidAmount();
        uint256 beforeAssets = totalAssets() - msg.value;
        minted = Math.mulDiv(msg.value, totalShares + VIRTUAL_SHARES, beforeAssets + 1);
        if (minted == 0 || minted < minShares) revert Slippage();
        sharesOf[msg.sender] += minted;
        feeBasisHype[msg.sender] += msg.value;
        totalShares += minted;
        emit Deposit(msg.sender, msg.value, minted);
    }

    function redeem(uint256 shares, uint256 minHype) external nonReentrant returns (uint256 netHype) {
        uint256 basis = _takeShares(msg.sender, shares);
        return _settle(msg.sender, shares, basis, minHype);
    }

    /// @notice Requests do not need fresh prices and remain available while paused.
    /// Escrowed shares retain market exposure until settlement, not a fixed HYPE IOU.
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
        address recipient = holderStream ? holderFeeRecipient : platformFeeRecipient;
        if (amount == 0) revert InvalidAmount();
        if (address(this).balance < platformFees + holderFees) revert InsufficientLiquidity();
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

    function invest(uint256 hype, uint256 minValueOut) external nonReentrant {
        if (msg.sender != operator) revert Forbidden();
        if (!depositsOpen) revert Closed();
        if (hype == 0 || hype > availableLiquidity()) revert InvalidAmount();
        uint256 beforeAssets = totalAssets();
        strategy.invest{value: hype}(minValueOut);
        _checkExecutionLoss(beforeAssets, hype);
        _checkRiskLimits();
        emit StrategyInvested(hype);
    }

    function withdrawStrategy(uint256 hype, uint256 minHypeOut) external nonReentrant {
        if (msg.sender != operator && msg.sender != owner()) revert Forbidden();
        if (hype == 0 || minHypeOut == 0) revert InvalidAmount();
        uint256 beforeAssets = totalAssets();
        uint256 beforeCash = address(this).balance;
        strategy.withdraw(hype, minHypeOut);
        uint256 received = address(this).balance - beforeCash;
        if (received < minHypeOut) revert Slippage();
        _checkExecutionLoss(beforeAssets, hype);
        emit StrategyWithdrawn(received);
    }

    function _takeShares(address account, uint256 shares) internal returns (uint256 basis) {
        uint256 owned = sharesOf[account];
        if (shares == 0 || shares > owned) revert InvalidAmount();
        basis = Math.mulDiv(feeBasisHype[account], shares, owned);
        sharesOf[account] = owned - shares;
        feeBasisHype[account] -= basis;
    }

    function _settle(address account, uint256 shares, uint256 basis, uint256 minHype) internal returns (uint256 net) {
        (uint256 gross, uint256 payout, uint256 fee) = previewRedeem(shares, basis);
        if (gross == 0) revert InvalidAmount();
        if (payout < minHype) revert Slippage();
        if (gross > availableLiquidity()) revert InsufficientLiquidity();
        totalShares -= shares;
        uint256 platform = Math.mulDiv(fee, PLATFORM_FEE_SHARE_BPS, BPS);
        platformFees += platform;
        holderFees += fee - platform;
        _pay(account, payout);
        emit Redeemed(account, shares, gross, payout, fee, basis);
        return payout;
    }

    function _checkExecutionLoss(uint256 beforeAssets, uint256 traded) internal view {
        uint256 permittedLoss = Math.mulDiv(traded, maxExecutionLossBps, BPS);
        if (totalAssets() + permittedLoss < beforeAssets) revert Slippage();
    }

    function _checkRiskLimits() internal view {
        uint256 assets = totalAssets();
        if (availableLiquidity() < Math.mulDiv(assets, RESERVE_BPS, BPS, Math.Rounding.Ceil)) revert RiskLimit();
        (address[] memory tokens, uint256[] memory values) = strategy.exposures();
        if (tokens.length != values.length || tokens.length > 16) revert RiskLimit();
        for (uint256 i; i < tokens.length; ++i) {
            if (tokens[i].code.length == 0 || values[i] > Math.mulDiv(assets, MAX_TOKEN_EXPOSURE_BPS, BPS)) revert RiskLimit();
            for (uint256 j; j < i; ++j) if (tokens[i] == tokens[j]) revert RiskLimit();
        }
    }

    function _pay(address recipient, uint256 hype) internal {
        (bool success,) = recipient.call{value: hype}("");
        if (!success) revert PaymentFailed();
    }
}
