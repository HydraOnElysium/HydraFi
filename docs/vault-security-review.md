# HYDRA vault security review

## Scope

This is an internal source review and automated scanning record, not an independent security audit. It covers the existing proportional vault, Montra strategy, transaction delivery, management limits, dashboard withdrawal reviews and production handoff. It does not certify Montra, Elysium, HyperEVM, tokens or wallets.

## Automated scans

The final scan reported:

* No critical dependency advisories.
* One high dependency advisory in Zod 3.25.76, required by the local Hardhat contract testing tool. The latest compatible Hardhat release still requires that major version. It is not the Zod imported by the public API and is not bundled into the production API. The API uses patched Zod 4.6.7. Do not expose the Hardhat development environment to untrusted traffic.
* No moderate dependency advisories after compatible updates to `tmp` and `postcss-selector-parser`.
* No remaining static code findings.
* No privacy dataflow findings.

The remaining Zod advisory concerns resource exhaustion from oversized invalid arrays, not a proven path to spend vault funds. Forcing Hardhat onto a different Zod major without compatibility work would break its schema APIs. Retain this as a development tooling risk until its upstream dependency is updated. Automated tools do not prove that no other vulnerability exists.

## Financial controls reviewed

* Deposits and exits use proportional ownership of actual cash and strategy positions, not an operator chosen share price.
* Virtual shares and proportional collateral checks constrain donation dilution. Invalid collateral mutations revert atomically.
* Deposit principal is not charged a performance fee. Qualifying net gains pay the existing 10% performance fee, split 70% and 30% to immutable recipients.
* Partial exits remove proportional cost basis. Pending requests keep participating in market outcomes rather than shifting losses to other holders.
* Public users need HYPE, not a HYDRA token balance.
* Nonreentrant entrypoints, recipient binding and request ownership constrain withdrawal redirection and callback reentry.
* Closed deposits do not prevent direct exits, withdrawal requests, claims, minimum updates or request cancellation under the contract rules.
* The strategy uses the approved pool basket, pool identity checks, code fingerprints, reserve and exposure constraints. No new pools or token launch contract was introduced.
* Wallet signing remains explicit. Review state is bound to the account, wallet, vault and selected amount; a new quote resets consent.
* The relay validates exact signed destinations, calldata, value, gas bounds, nonce, chain and simulations. It does not expose arbitrary RPC signing or unrestricted sponsored execution.
* Gas reservations and queue changes use a shared database lock. Queue cancellation requires a fresh account signature and cannot race past a posting reservation.
* Posting history continuity prevents a used key from silently starting at zero recorded spending in another database.
* Development cannot enable the public financial worker. A production handoff verifies current public chain proofs rather than redeploying contracts or copying secrets.

## Verification

The completed verification included 92 local contract tests, 52 relay and wallet helper tests, two production handoff checks, a workspace type check, production builds and a focused browser withdrawal check. The scaling tests cover asset growth and decline, daily usage, reserve rounding, planning headroom and fresh preflight rejection after the available budget changes. The handoff check performed readonly queries to both chains and used a fake database. It did not sign a transaction, move money or change production records.

The existing live deposit, investment, withdrawal and role assignment remain the actual onchain evidence. Synthetic gains in a local fork are not actual customer earnings.

## Remaining risks

* Loss of HYPE value, pool slippage, illiquidity, underlying token or hook failures and network interruptions remain possible.
* A compromised operator key can make harmful allocations within the deployed contract constraints. Service limits alone do not constrain a direct attacker with that key.
* Owner authority can change the operator and open or close deposits. Protect the owner wallet separately from server signing keys.
* Gas exhaustion, the finite sponsorship budget, malicious queue traffic or RPC availability can delay transactions. No instant settlement is promised.
* Cancelling an unposted item removes it only from HYDRA's queue, not from every possible transaction transport.
* The first production event scan may take time. Unavailable or partial history must not be presented as complete totals.
* Actual positive performance fee payment and manual holder distribution have not yet been observed as a live profitable cycle.
* Further source review, monitoring, backups of the authoritative financial ledger and an independent audit can reduce risk but cannot guarantee zero risk.

The public release still requires the new published build, verified production readiness and the owner's explicit deposit opening transaction.
