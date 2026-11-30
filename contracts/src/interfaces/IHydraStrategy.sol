// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice A production adapter must independently verify pools and valuation.
interface IHydraStrategy {
    function vault() external view returns (address);
    function totalAssetsHype() external view returns (uint256 assets, uint256 valuedAt);
    /// @return tokens Distinct nonnative assets.
    /// @return values Conservative HYPE values of their aggregate exposures.
    function exposures() external view returns (address[] memory tokens, uint256[] memory values);
    function invest(uint256 minValueOut) external payable;
    /// @dev All proceeds must return to vault(), never a caller chosen recipient.
    function withdraw(uint256 assets, uint256 minHypeOut) external;
}
