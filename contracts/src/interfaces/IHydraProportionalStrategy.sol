// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Actual collateral units, never an operator supplied HYPE NAV.
interface IHydraProportionalStrategy {
    function vault() external view returns (address);
    /// @dev Crystallize accrued fees before measuring collateral. Return all native cash to vault.
    function sync() external;
    /// @dev Sorted, unique, stable component identifiers for LP units and idle token balances.
    function components() external view returns (bytes32[] memory ids, uint256[] memory balances);
    /// @dev Add the requested fraction of EVERY existing component, using only supplied HYPE.
    /// Unspent native HYPE must return to vault. Cannot change the component schema.
    function joinProportional(uint256 numerator, uint256 denominator) external payable;
    /// @dev Remove the requested fraction of EVERY component and sell only those assets.
    /// All native proceeds return to vault. Cannot change the component schema.
    function exitProportional(uint256 numerator, uint256 denominator) external;
    function invest() external payable;
    /// @dev Executable liquidation simulation, only for allocation limits, NOT share issuance.
    /// Must leave collateral and native balances unchanged. Values include realized swap costs.
    function quoteLiquidation() external returns (
        uint256 hype, address[] memory tokens, uint256[] memory nonnativeHype
    );
}
