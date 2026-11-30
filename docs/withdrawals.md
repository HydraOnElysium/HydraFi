# Deposits and withdrawals

Your shares, the HYPE reserve and what determines the amount available to redeem.

[Documentation index](README.md)

## You choose the amount

You choose your deposit size and when to request redemption. All depositors share the same pool allocations and strategy settings; the vault is not a screen for choosing a separate personal pool.

There is no requirement to buy or lock the HYDRA token to participate in the HYPE strategy.

There is no configured deposit amount cap per customer or across the vault. The manager's percentage budgets govern strategy allocations, not customer deposits. Actual execution and liquidity still constrain which transactions can succeed.

## Proportional cash and position exits

Each redemption removes the corresponding proportion of LP units and idle tokens, sells that entitlement for HYPE and adds its cash share. It does not consume the remaining depositors’ reserve to avoid selling its own positions.

Liquidity conditions, executable prices, network operation and the final contract process determine settlement. No fixed instant-withdrawal guarantee or final processing deadline has been established.

## Your redeemable value

The amount reflects your shares’ current HYPE value after applicable costs and fees. It can be above or below the original deposit. The fee schedule includes no separate HYDRA withdrawal service fee, but execution and gas are not the same as a service fee.

You can select a HYPE amount, estimated gains or all available shares. A fresh executable quote shows the actual net amount and minimum. If a quote is unavailable, you can request all available shares using your own positive minimum; that records a request, not an immediate payment. Pending requests can be claimed, cancelled or given a new minimum under the contract rules.

## Network transfers are a separate step

Redeeming a position into HYPE on Elysium is different from bridging HYPE to another network. Bridge availability, costs and settlement periods are governed by the bridge used, not by HYDRA’s reserve.

Check the Vault page for access and Contracts for official addresses and transaction availability.

