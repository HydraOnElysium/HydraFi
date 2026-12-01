# Parameters and status

The fee schedule, allocation defaults and reference points for operational settings.

[Documentation index](README.md)

## Fee and revenue schedule

Each percentage applies to the stated fee stream or qualifying gain. These allocations are not a fixed investment return.

| Setting | Value |
| --- | --- |
| HYDRA token buy / sell tier | 3% on each trade, including Montra’s fee components |
| HYDRA’s Montra tax share distribution | 50% platform / 30% holders / 10% buy and burn / 10% treasury |
| Vault performance fee | 10% of realized HYPE proceeds above the redeemed shares’ allocated cost basis |
| Collected performance fee distribution | 70% platform / 30% holders |
| Separate deposit / withdrawal service fee | None; execution and network costs can apply |

## Strategy defaults

The minimum HYPE reserve is 30% of vault value. Exposure to one non-HYPE token is capped at 20% of vault value. These allocation limits are separate from the token revenue split.

## Operational configuration

The deployed basket is ATH, YTR, UNSEEN and LiquidV. The service permits up to 10% of current verified vault assets per investment and 70% of current assets allocated per UTC day, less prior and pending allocations, with 15 minutes between investments. Proposals leave headroom for price changes. New allocations must also preserve the 30% reserve.

The minimum strategy trade is 0.001 HYPE, not a customer deposit minimum. Small aggregate balances remain in HYPE until trades are economical. The operator's Elysium execution gas budget is 0.01 HYPE per UTC day. HyperEVM sponsorship has one shared 0.03 HYPE daily cap across all sponsored jobs; adding gas does not increase it.

These service budgets are not additional onchain restrictions on a stolen operator key. Contract controls, operator permissions and service limits are distinct. There is no automatic rotation into a different token basket.

