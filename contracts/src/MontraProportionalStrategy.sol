// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {Position} from "@uniswap/v4-core/src/libraries/Position.sol";
import {IHydraProportionalStrategy} from "./interfaces/IHydraProportionalStrategy.sol";

interface IMontraRegistry {
    function POOL_MANAGER() external view returns (bytes32);
    function FACTORY() external view returns (bytes32);
    function get(bytes32 key) external view returns (address);
    function isKnownHook(address hook) external view returns (bool);
}
interface IMontraToken {
    function factory() external view returns (address);
    function hook() external view returns (address);
    function poolId() external view returns (bytes32);
    function earned(address account) external view returns (uint256);
    function claimRewards() external returns (uint256);
}
interface IMontraPoolHook {
    struct PoolConfig {
        uint24 totalFeePips; uint24 lpFeePips; uint24 protocolFeePips;
        bool exists; bool quoteIsCurrency0; bool liquiditySealed; bool seeded; bool feeLocked;
        uint40 earlyBuyFeeUntil; int24 graduationTick; int24 lpLineTick; uint8 stage;
        uint32 lpCrossedAt; uint16 lpHeldSeconds; uint24 totalFeeMinPips; uint24 totalFeeMaxPips;
        address liquidityPolicy; int24 seedTickLower; int24 seedTickUpper;
        uint24 earlyBuyFeeStartPips; uint32 earlyBuyFeeWindow; uint128 seedLiquidity; address recipient;
    }
    function factory() external view returns (address);
    function poolManager() external view returns (address);
    function poolKey(bytes32 id) external view returns (PoolKey memory);
    function poolConfig(bytes32 id) external view returns (PoolConfig memory);
}

/// @notice Fixed basket of authenticated native HYPE Montra v4 positions.
/// @dev Constructor addresses, protocol bytecode and live behavior require independent
/// verification before deployment. This source is not an audit or a live deployment.
contract MontraProportionalStrategy is IHydraProportionalStrategy, IUnlockCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;
    using BalanceDeltaLibrary for BalanceDelta;
    uint256 private constant Q96 = 1 << 96;
    uint256 public constant MAX_POSITION_BPS = 500;
    address public immutable override vault;
    IPoolManager public immutable poolManager;
    IMontraRegistry public immutable registry;
    address public immutable factory;
    bytes32 public immutable poolManagerCodeHash;
    PoolKey[] private pools;
    bytes32[] private hookCodeHashes;
    bool private callbackPending;
    enum Operation { Modify, SwapIn, SwapOut }
    error InvalidPool();
    error Forbidden();
    error InvalidAmount();
    error PartialFill();
    error DepthLimit();
    error PaymentFailed();
    error InvalidQuote();
    error BudgetExceeded();
    error LiquidationQuote(uint256 hype, address[] tokens, uint256[] values);

    modifier onlyVault() { if (msg.sender != vault) revert Forbidden(); _; }
    constructor(address vault_, IPoolManager manager_, IMontraRegistry registry_, PoolKey[] memory keys) {
        if (vault_ == address(0) || keys.length == 0 || keys.length > 8) revert InvalidPool();
        if (address(manager_).code.length == 0 || address(registry_).code.length == 0) revert InvalidPool();
        vault = vault_;
        poolManager = manager_;
        registry = registry_;
        factory = registry_.get(registry_.FACTORY());
        poolManagerCodeHash = address(manager_).codehash;
        if (factory.code.length == 0 || registry_.get(registry_.POOL_MANAGER()) != address(manager_)) revert InvalidPool();
        for (uint256 i; i < keys.length; ++i) {
            for (uint256 j; j < i; ++j) if (keys[j].currency1 == keys[i].currency1) revert InvalidPool();
            pools.push(keys[i]);
            hookCodeHashes.push(address(keys[i].hooks).codehash);
            _validatePool(i);
        }
    }
    receive() external payable {}
    function poolCount() external view returns (uint256) { return pools.length; }
    function poolAt(uint256 index) external view returns (PoolKey memory) { return pools[index]; }
    function sync() external onlyVault nonReentrant {
        for (uint256 i; i < pools.length; ++i) {
            if (_liquidity(i) > 0) _modify(i, 0);
            _claimTokenRewards(i);
        }
        _flush();
    }
    function components() external view returns (bytes32[] memory ids, uint256[] memory balances) {
        ids = new bytes32[](pools.length * 2);
        balances = new uint256[](ids.length);
        for (uint256 i; i < pools.length; ++i) {
            ids[i * 2] = keccak256(abi.encode("LP", pools[i].toId(), _lower(i), _upper(i)));
            balances[i * 2] = _liquidity(i);
            ids[i * 2 + 1] = keccak256(abi.encode("ERC20", pools[i].currency1));
            balances[i * 2 + 1] = IERC20(Currency.unwrap(pools[i].currency1)).balanceOf(address(this));
        }
        // Canonical identities, not a caller supplied valuation vector.
        for (uint256 i = 1; i < ids.length; ++i) {
            for (uint256 j = i; j > 0 && uint256(ids[j]) < uint256(ids[j - 1]); --j) {
                (ids[j], ids[j - 1]) = (ids[j - 1], ids[j]);
                (balances[j], balances[j - 1]) = (balances[j - 1], balances[j]);
            }
        }
    }
    function joinProportional(uint256 numerator, uint256 denominator) external payable onlyVault nonReentrant {
        if (numerator == 0 || denominator == 0) revert InvalidAmount();
        for (uint256 i; i < pools.length; ++i) _joinPool(i, numerator, denominator);
        _flush();
    }
    function exitProportional(uint256 numerator, uint256 denominator) external onlyVault nonReentrant {
        if (numerator == 0 || numerator > denominator) revert InvalidAmount();
        for (uint256 i; i < pools.length; ++i) {
            IERC20 token = IERC20(Currency.unwrap(pools[i].currency1));
            uint256 idleBefore = token.balanceOf(address(this));
            uint256 remove = Math.mulDiv(_liquidity(i), numerator, denominator);
            uint256 idlePart = Math.mulDiv(idleBefore, numerator, denominator);
            if (remove > 0) _modify(i, -int256(remove));
            uint256 toSell = token.balanceOf(address(this)) - idleBefore + idlePart;
            if (toSell > 0) _swap(i, false, false, toSell);
        }
        _flush();
    }
    function invest() external payable onlyVault nonReentrant {
        uint256 budget = msg.value;
        if (budget == 0) revert InvalidAmount();
        for (uint256 i; i < pools.length; ++i) {
            _validatePool(i);
            _addBudget(i, budget / pools.length + (i < budget % pools.length ? 1 : 0));
            _checkDepth(i);
        }
        _flush();
    }
    function quoteLiquidation() external onlyVault nonReentrant returns (uint256 hype, address[] memory tokens, uint256[] memory values) {
        (bool ok, bytes memory result) = address(this).call(abi.encodeCall(this.simulateLiquidation, ()));
        if (ok) revert InvalidQuote();
        if (result.length < 4 || bytes4(result) != LiquidationQuote.selector) {
            assembly ("memory-safe") { revert(add(result, 32), mload(result)) }
        }
        bytes memory payload = new bytes(result.length - 4);
        for (uint256 i; i < payload.length; ++i) payload[i] = result[i + 4];
        return abi.decode(payload, (uint256, address[], uint256[]));
    }
    /// @dev Always reverts, restoring all external pool, token and hook state.
    function simulateLiquidation() external {
        if (msg.sender != address(this)) revert Forbidden();
        address[] memory tokens = new address[](pools.length);
        uint256[] memory values = new uint256[](pools.length);
        for (uint256 i; i < pools.length; ++i) {
            _claimTokenRewards(i);
            uint128 owned = _liquidity(i);
            if (owned > 0) _modify(i, -int256(uint256(owned)));
            tokens[i] = Currency.unwrap(pools[i].currency1);
            uint256 tokenBalance = IERC20(tokens[i]).balanceOf(address(this));
            uint256 cashBefore = address(this).balance;
            if (tokenBalance > 0) _swap(i, false, false, tokenBalance);
            values[i] = address(this).balance - cashBefore;
        }
        revert LiquidationQuote(address(this).balance, tokens, values);
    }
    function _joinPool(uint256 i, uint256 numerator, uint256 denominator) private {
        uint256 oldLiquidity = _liquidity(i);
        IERC20 token = IERC20(Currency.unwrap(pools[i].currency1));
        uint256 oldIdle = token.balanceOf(address(this));
        uint256 added = Math.mulDiv(oldLiquidity, numerator, denominator, Math.Rounding.Ceil);
        uint256 idleRequired = oldIdle + Math.mulDiv(oldIdle, numerator, denominator, Math.Rounding.Ceil);
        if (added == 0 && idleRequired == oldIdle) return;
        _validatePool(i);
        if (added > type(uint128).max) revert InvalidAmount();
        (, uint256 tokensForLP) = _amounts(i, uint128(added));
        uint256 buy = tokensForLP + idleRequired - oldIdle;
        if (buy > 0) _swap(i, true, true, buy);
        // A native input swap lowers sqrtPrice, so its token requirement cannot
        // exceed the amount calculated before that swap. All excess stays collateral.
        if (added > 0) _modify(i, int256(added));
        _checkDepth(i);
        if (token.balanceOf(address(this)) < idleRequired) revert PartialFill();
    }
    function _addBudget(uint256 i, uint256 budget) private {
        if (budget < 2) revert InvalidAmount();
        IERC20 token = IERC20(Currency.unwrap(pools[i].currency1));
        uint256 idleBefore = token.balanceOf(address(this));
        uint256 nativeBefore = address(this).balance;
        _swap(i, true, false, budget / 2);
        uint256 spent = nativeBefore - address(this).balance;
        uint256 remaining = budget - spent;
        uint256 tokens = token.balanceOf(address(this)) - idleBefore;
        (uint160 price,,,) = poolManager.getSlot0(pools[i].toId());
        uint160 lower = TickMath.getSqrtPriceAtTick(_lower(i));
        uint160 upper = TickMath.getSqrtPriceAtTick(_upper(i));
        if (price <= lower || price >= upper) revert InvalidPool();
        uint256 l0 = Math.mulDiv(remaining, Math.mulDiv(price, upper, Q96), upper - price);
        uint256 l1 = Math.mulDiv(tokens, Q96, price - lower);
        uint256 liquidity = Math.min(l0, l1);
        if (liquidity == 0 || liquidity > type(uint128).max) revert InvalidAmount();
        _modify(i, int256(liquidity));
        if (address(this).balance + budget < nativeBefore || token.balanceOf(address(this)) < idleBefore) revert PartialFill();
    }
    function _amounts(uint256 i, uint128 liquidity) private view returns (uint256 nativeAmount, uint256 tokenAmount) {
        (uint160 price,,,) = poolManager.getSlot0(pools[i].toId());
        uint160 lower = TickMath.getSqrtPriceAtTick(_lower(i));
        uint160 upper = TickMath.getSqrtPriceAtTick(_upper(i));
        uint160 bounded = price < lower ? lower : price > upper ? upper : price;
        nativeAmount = SqrtPriceMath.getAmount0Delta(bounded, upper, liquidity, true);
        tokenAmount = SqrtPriceMath.getAmount1Delta(lower, bounded, liquidity, true);
    }
    function _modify(uint256 i, int256 delta) private {
        _unlock(abi.encode(Operation.Modify, i, delta, false, uint256(0)));
    }
    function _swap(uint256 i, bool nativeIn, bool exactOutput, uint256 amount) private {
        if (amount > uint256(type(int256).max)) revert InvalidAmount();
        _unlock(abi.encode(exactOutput ? Operation.SwapOut : Operation.SwapIn, i, int256(0), nativeIn, amount));
    }
    function _unlock(bytes memory data) private {
        if (callbackPending || address(poolManager).codehash != poolManagerCodeHash) revert Forbidden();
        callbackPending = true;
        poolManager.unlock(data);
        if (callbackPending) revert Forbidden();
    }
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager) || !callbackPending) revert Forbidden();
        callbackPending = false;
        (Operation op, uint256 i, int256 liquidityDelta, bool nativeIn, uint256 amount) =
            abi.decode(data, (Operation, uint256, int256, bool, uint256));
        PoolKey memory key = pools[i];
        BalanceDelta delta;
        if (op == Operation.Modify) {
            (delta,) = poolManager.modifyLiquidity(key, ModifyLiquidityParams(_lower(i), _upper(i), liquidityDelta, bytes32(0)), "");
        } else {
            delta = poolManager.swap(key, SwapParams(
                nativeIn, op == Operation.SwapOut ? int256(amount) : -int256(amount),
                nativeIn ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            ), "");
            int128 input = nativeIn ? delta.amount0() : delta.amount1();
            int128 output = nativeIn ? delta.amount1() : delta.amount0();
            if (input >= 0 || output < 0) revert PartialFill();
            if (op == Operation.SwapOut) {
                if (uint256(uint128(output)) != amount) revert PartialFill();
            } else if (uint256(-int256(input)) != amount) revert PartialFill();
        }
        _settle(key.currency0, delta.amount0());
        _settle(key.currency1, delta.amount1());
        return "";
    }
    function _settle(Currency currency, int128 amount) private {
        if (amount > 0) poolManager.take(currency, address(this), uint256(uint128(amount)));
        else if (amount < 0) {
            uint256 owed = uint256(-int256(amount));
            if (Currency.unwrap(currency) == address(0)) {
                if (owed > address(this).balance) revert BudgetExceeded();
                poolManager.settle{value: owed}();
            }
            else {
                poolManager.sync(currency);
                IERC20(Currency.unwrap(currency)).safeTransfer(address(poolManager), owed);
                poolManager.settle();
            }
        }
    }
    function _liquidity(uint256 i) private view returns (uint128) {
        return poolManager.getPositionLiquidity(
            pools[i].toId(), Position.calculatePositionKey(address(this), _lower(i), _upper(i), bytes32(0))
        );
    }
    function _lower(uint256 i) private view returns (int24) { return TickMath.minUsableTick(pools[i].tickSpacing); }
    function _upper(uint256 i) private view returns (int24) { return TickMath.maxUsableTick(pools[i].tickSpacing); }
    function _checkDepth(uint256 i) private view {
        if (uint256(_liquidity(i)) * 10_000 > uint256(poolManager.getLiquidity(pools[i].toId())) * MAX_POSITION_BPS) revert DepthLimit();
    }
    function _validatePool(uint256 i) private view {
        PoolKey memory key = pools[i];
        address token = Currency.unwrap(key.currency1);
        address hook = address(key.hooks);
        bytes32 id = PoolId.unwrap(key.toId());
        if (
            Currency.unwrap(key.currency0) != address(0) || token.code.length == 0 ||
            key.fee != 0x800000 || key.tickSpacing != 200 ||
            !registry.isKnownHook(hook) || hook.codehash != hookCodeHashes[i] ||
            registry.get(registry.POOL_MANAGER()) != address(poolManager) ||
            registry.get(registry.FACTORY()) != factory
        ) revert InvalidPool();
        IMontraPoolHook h = IMontraPoolHook(hook);
        if (
            h.poolManager() != address(poolManager) || h.factory() != factory ||
            keccak256(abi.encode(h.poolKey(id))) != keccak256(abi.encode(key)) ||
            IMontraToken(token).factory() != factory || IMontraToken(token).hook() != hook ||
            IMontraToken(token).poolId() != id
        ) revert InvalidPool();
        IMontraPoolHook.PoolConfig memory config = h.poolConfig(id);
        if (
            !config.exists || !config.seeded || !config.quoteIsCurrency0 || config.liquiditySealed ||
            config.liquidityPolicy != address(0) || config.stage != 4 || config.lpFeePips == 0 ||
            config.totalFeeMaxPips > 30_000 || config.totalFeePips > 30_000 ||
            config.earlyBuyFeeUntil > block.timestamp
        ) revert InvalidPool();
    }
    function _flush() private {
        uint256 amount = address(this).balance;
        if (amount > 0) {
            (bool ok,) = vault.call{value: amount}("");
            if (!ok) revert PaymentFailed();
        }
    }
    function _claimTokenRewards(uint256 i) private {
        IMontraToken token = IMontraToken(Currency.unwrap(pools[i].currency1));
        if (token.earned(address(this)) > 0) token.claimRewards();
    }
}
