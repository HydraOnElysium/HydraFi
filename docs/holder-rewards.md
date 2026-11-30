# HYPE rewards

What holders receive, what funds the rewards and how the two payment paths differ.

[Documentation index](README.md)

## Two identified revenue streams

The revenue schedule allocates 30% of creator-side HYDRA trading fees and 30% of collected vault performance fees to holders collectively. Both allocations are denominated in HYPE.

A token holder does not receive a fixed daily payment, a guaranteed APY or ownership of customer deposits. Their reward depends on eligible token holdings and the revenue actually available to distribute.

## The native Montra payment path

Montra’s holder mechanism supports rewards in the pair’s asset, so a HYPE pair pays HYPE. Its documentation describes fee receipts being released over the next hour, with accrual based on eligible balances over time.

Holders can claim according to Montra’s contract mechanics. Keeper-pushed payments depend on gas economics and may deduct the documented 0.25% delivery incentive from the amount pushed. Immediate automatic wallet delivery is not promised.

Montra excludes certain system and pool balances from eligibility. Contract wallets can have additional claim requirements. The final token configuration and Montra’s current holder documentation determine the actual path.

## The platform-funded payment path

The vault first calculates qualifying performance, collects the service fee, and accounts for the holder allocation separately. That HYPE then needs a verified funding and claim path that reaches eligible HYDRA holders.

Vault-funded distributions are not currently enabled. Funding permissions, eligibility accounting, collection periods and claim mechanics are separate from Montra’s native distribution. Contracts lists transaction and distribution availability.

## What if the token stops trading?

The platform fee allocation provides a potential source of rewards from qualifying customer gains, independently of HYDRA token trading. If token trading generates no creator fees and the platform collects no qualifying performance fees, neither stream produces new rewards.

Treasury investment gains remain treasury assets unless a separate, disclosed distribution rule applies. They are not automatically an additional holder payout.

