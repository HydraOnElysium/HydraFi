# How the vault works

From a HYPE deposit to managed liquidity, accounting and a withdrawal.

[Documentation index](README.md)

## 1. Deposit HYPE and receive shares

A deposit purchases an exact quantity of shares by adding the corresponding proportion of actual HYPE reserves, LP units and idle tokens. It is not priced using an operator’s reported portfolio value.

Your HYPE input is a maximum budget. Unspent HYPE is refunded, and only the actual contribution becomes your fee basis. The HYDRA token is not required.

Deposits and withdrawals use native HYPE on Elysium, chain ID 99901. Users pay Elysium execution gas; HYDRA sponsors the separate HyperEVM posting transaction. There is no configured customer deposit amount cap, subject to liquidity and successful execution.

## 2. Put eligible capital to work

A portion stays in HYPE to support withdrawals and future allocations. New allocations must preserve the deployed contract's 30% HYPE reserve and 20% per token exposure limit. Market movements can subsequently change those ratios.

A pool must actually pay outside liquidity providers before fee income can be credited to an allocation. On Montra, the LP-fee activation milestone matters; trading activity alone does not establish an LP earning opportunity.

## 3. Manage positions as conditions change

The initial adapter uses a fixed basket of verified Montra pools with native HYPE quotes and active LP fees. The designated operator can invest or reduce the basket proportionally, subject to exposure and execution limits.

It does not automatically rotate into other tokens. Changing the pool basket requires a separately reviewed deployment. Contracts is the reference for actual addresses and permissions.

## 4. Account for results and fees

The 10% performance fee applies only when actual HYPE redemption proceeds exceed the cost basis allocated to the redeemed shares. An estimated portfolio value does not itself trigger a fee.

## 5. Request a withdrawal

The withdrawal policy has no fixed lockup. Each redemption unwinds its proportional LP holdings and cash share rather than taking other depositors’ cash first. Actual pool proceeds determine the payout.

Settlement depends on liquidity, execution and network conditions. A reserve supports withdrawals but is not a promise of instant settlement for every request. Check Contracts for transaction availability.

Choose a HYPE amount, estimated gains or all available shares. Review the actual shares, fee and protected minimum before signing. Estimated gains are not a separate guaranteed reward balance and withdrawing them does not guarantee preservation of principal.

