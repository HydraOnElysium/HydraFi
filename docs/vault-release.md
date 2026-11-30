# HYDRA release boundaries

## Source is not service readiness

This repository contains the current website, vault contracts, relay library and selected financial orchestration reference. The reference is not an independently deployable API. Private deployment records, credentials, workspace history and hosting decisions are excluded.

The source copy is independent of the website deployment. GitHub verification installs dependencies, checks types, runs tests and builds the website. It does not deploy, sign transactions, enable management or open deposits.

Check https://hydrafi.io/app and canonical Elysium contract state for current availability. Contract addresses and public roles are listed in the root README and website source.

## Financial boundaries

Deposits and withdrawals use native HYPE on Elysium, chain 99901. HyperEVM, chain 999, is only the sponsored posting transport. Users pay Elysium execution gas. The shared HyperEVM sponsorship cap is 0.03 HYPE per UTC day, and exhaustion can delay delivery.

Shares represent proportional cash and strategy holdings. There is no fixed lockup. Withdrawal requests, minimum updates and cancellation remain subject to the contract rules. Settlement depends on pool liquidity, actual proceeds, the user's protected minimum and network conditions.

The performance fee is 10% of qualifying realized gains above the redeemed shares' cost basis. Collected fees split 70% to the platform and 30% to the manual holder wallet. Funding the holder wallet is not evidence of payments to individual holders.

Service investment limits scale with current verified assets: 10% per action and 70% per UTC day, less prior usage, with a 30% reserve, 15 minute cooldown and 0.001 HYPE minimum strategy trade. These are service policies, not customer deposit caps or additional onchain restrictions on a compromised operator.

## Evidence and limitations

The existing owner verification cycle deposited 0.001 HYPE, invested 0.0001 HYPE, withdrew 0.000999534120514529 HYPE and closed deposits. It realized a small loss, not a performance fee. Synthetic fee routing tests are not evidence of live positive returns or holder payments.

See [the security review](vault-security-review.md) for the review scope, dependency findings and remaining risks. Public source, passing tests and scans are not an independent audit or a guarantee against loss.
