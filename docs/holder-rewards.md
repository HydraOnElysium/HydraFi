# HYPE rewards

What holders receive, what funds the rewards and how the two payment paths differ.

[Documentation index](README.md)

## Two identified revenue streams

The revenue schedule allocates 30% of HYDRA’s received share of the 3% Montra tax fees and 30% of collected vault performance fees to holders collectively. Both allocations are denominated in HYPE.

A token holder does not receive a fixed daily payment, a guaranteed APY or ownership of customer deposits. Their reward depends on eligible token holdings and the revenue actually available to distribute.

## The native Montra payment path

Montra’s holder mechanism supports rewards in the pair’s asset, so a HYPE pair pays HYPE. Its documentation describes fee receipts being released over the next hour, with accrual based on eligible balances over time.

Holders can claim according to Montra’s contract mechanics. Keeper-pushed payments depend on gas economics and may deduct the documented 0.25% delivery incentive from the amount pushed. Immediate automatic wallet delivery is not promised.

Montra excludes certain system and pool balances from eligibility. Contract wallets can have additional claim requirements. The final token configuration and Montra’s current holder documentation determine the actual path.

## The platform-funded payment path

The vault calculates qualifying realized performance fees and splits collected fees between the immutable platform and manual holder payout wallets. The holder wallet receives 30% of the collected fee, not 30% of deposits or all gains.

Holder distributions from that wallet are manual and separate from Montra's native token rewards. Funding the wallet is not proof that holders have been paid. Do not assume a claim contract, an automatic schedule or a verified distribution until actual payout records are published.

## What if the token stops trading?

The platform fee allocation provides a potential source of rewards from qualifying customer gains, independently of HYDRA token trading. If HYDRA receives no share of Montra tax fees and the platform collects no qualifying performance fees, neither stream produces new rewards.

Treasury investment gains remain treasury assets unless a separate, disclosed distribution rule applies. They are not automatically an additional holder payout.

