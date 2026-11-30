# Strategy rules

How opportunities qualify, what the keeper considers and why activity alone is not enough.

[Documentation index](README.md)

## Start with an earning opportunity

A candidate must contain HYPE, support entry and exit at an acceptable cost and have active fees for outside liquidity providers. For a Montra pool, HYDRA must check that the LP fee activation milestone has been reached. A token’s own Montra tax allocation is not automatically available to an outside liquidity provider.

Sustained liquidity, trading activity and a review of the paired asset matter. Thin, newly launched or unsuitable pools are not made eligible simply by a high fee tier or a burst of volume.

## Compare net outcomes

Expected trading fees must be considered alongside paired-token volatility, inventory changes, concentration, slippage, pool fees and gas. A busy pool can still leave an LP with less HYPE if the paired asset falls substantially.

As a simplified illustration, 1,000,000 HYPE of volume at a 0.5% active LP fee produces roughly the equivalent of 5,000 HYPE in total LP fees. An average 10% share of the active liquidity during those trades would capture roughly 500 before costs and inventory changes, not the token’s separate 2.1% Montra tax allocation.

## Reserve and exposure limits

Strategy defaults set aside at least 30% of vault value as HYPE reserve and cap any single non-HYPE token at 20% of vault value. The Parameters chapter distinguishes these allocation settings from the fee schedule and operational thresholds.

The reserve supports withdrawal requests and flexible allocation. An exposure cap limits concentration; neither setting insures customer capital.

## Who makes a move?

The execution model uses a keeper to evaluate approved opportunities and submit transactions within pool permissions and exposure bounds. Contracts is the reference for the actual operator permissions, deployed addresses and availability.

Rebalancing should occur only when a qualifying improvement exceeds the full cost of moving. A cooldown limits unnecessary turnover. Moves can be partial, and leaving capital in HYPE is a valid outcome.

## Evidence before scaling

The strategy should be evaluated against historical trades with realistic active-liquidity shares, entry and exit costs and final HYPE withdrawal value. Failed and abandoned pools must be included rather than selecting only successful survivors.

Historical evaluation and a capped treasury-funded live trial serve different purposes. Neither justifies a guaranteed APY.

