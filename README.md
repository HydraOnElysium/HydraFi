# HYDRA

**Your HYPE, working in one shared vault.**

HYDRA is a managed native HYPE vault on Elysium, chain ID 99901. Anyone can deposit without holding the separate HYDRA token. The deployed strategy uses the fixed ATH, YTR, UNSEEN and LiquidV Montra pool basket.

## Official links

* Website and current availability: https://hydrafi.io
* Vault: https://hydrafi.io/app
* X: https://x.com/HydraOnElysium
* Source: https://github.com/HydraOnElysium/HydraFi

Source availability is not an independent audit or proof that deposits are currently open. Check the website and onchain state. No verified HYDRA token address or completed holder distribution is asserted by this repository.

## Existing deployment

* Elysium vault: `0x1837b6eA2E8432c04C0a6Bf2ddd6dD16f43988a9`
* Elysium strategy: `0x2E278f313EA37A456932c14d6d893CB477FF3b5A`
* Dedicated operator: `0x4B514f580BCD01EBec2EDa53616DC9Ca61aF5f93`
* Platform performance fee wallet: `0xC0553d2A1Db9926b88FF1406f41419D3218E1B3B`
* Manual holder performance fee wallet: `0x00439157cA8a6948Ab5cca4512c9591A1109bC91`

These are existing contracts, not instructions to deploy replacements. HyperEVM chain 999 is the sponsored transaction posting transport, not the customer's deposit network. Users pay Elysium execution gas. HYDRA sponsorship has one shared 0.03 HYPE UTC daily cap and can delay delivery when exhausted.

## Shares, returns and withdrawals

Shares represent proportional ownership of vault cash and strategy positions. Withdrawals unwind the selected shares' proportional cash and LP positions. Users can review a HYPE amount, estimated gains or all available shares. A request can be recorded with a chosen positive minimum when no executable quote is available; it does not guarantee immediate payment.

There is no fixed lockup, but settlement depends on liquidity, protected minimums, gas and network conditions. Principal can lose value. Estimated gains are not a separate guaranteed reward balance.

The performance fee is 10% of actual redemption proceeds above the cost basis allocated to the redeemed shares, after pool execution costs. Depositors keep 90% of qualifying gains. Collected fees split 70% to the platform wallet and 30% to the manual holder wallet. Funding that wallet is not proof that holders were paid. Montra token rewards and the separate token launch are independent.

Customer deposit amounts have no configured per wallet or total cap. Service investments are bounded by 10% of current verified assets per action and 70% per UTC day, less prior usage, a 30% reserve, 15 minute investment cooldown and a 0.001 HYPE minimum strategy trade. These are not customer deposit minimums or guarantees. Service limits are not additional onchain restrictions on a compromised operator key.

## Source layout

* `artifacts/hydra`: current website source, documentation content and public artwork.
* `contracts`: vault and Montra strategy Solidity source, local simulations and tests.
* `lib/hydra-relay`: transaction validation, exact quoting, signing boundaries, shared gas accounting, posting, indexed history and management policy.
* `lib/api-client-react`: generated client and public API types consumed by the website.
* `reference/api-server`: byte identical financial orchestration reference. This subset is for inspection, not an independently deployable server.
* `docs`: exported protocol chapters, launch instructions and security findings.

The export deliberately excludes workspace history, private database rows, credentials, operational deployment observations, agent memory, uploads and the legacy paper backend. GitHub is not an automatic publishing or synchronization connection.

## Reproduce the website and tests

Requirements: Node.js 24 and pnpm 10.26.1.

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
pnpm run build
pnpm dev
```

The website runs at http://localhost:5173. No funded key is required for local builds or tests. The optional `PORT` and `BASE_PATH` settings are not credentials. The standalone website does not include a running financial API: live data and wallet actions remain unavailable without a separately configured backend. Never point funded wallets at an unreviewed local deployment.

`pnpm preview` serves the built static website. It is not a production worker deployment command. The verification workflow has read only repository permissions and does not deploy, sign financial transactions or open deposits.

## Security and limitations

Read [the security review](docs/vault-security-review.md) and [release boundaries](docs/vault-release.md). Tests, code scanning and secret scanning are not an independent audit and cannot guarantee absence of vulnerabilities. The review documents the existing live deposit and withdrawal evidence, synthetic fee routing checks, dependency findings and remaining operational and external protocol risks.

Only report a successful transaction after both posting and Elysium execution are confirmed. Do not infer returns, safety or holder payments from examples, a repository badge or a successful build.
