# HYDRA

**Your HYPE, working in one shared vault.**

HYDRA is a HYPE liquidity strategy on Elysium, alongside a separate $HYDRA token with a share of specified fee revenue paid in HYPE. This repository contains the website, protocol documentation, approved brand artwork and fee calculation tests.

**Implementation status:** The website is functional as an informational interface. It does not connect a wallet, accept deposits, execute withdrawals or move funds. Vault contracts, live allocation, vault accounting and distributions from vault fees are not implemented in this repository. A Montra token launch is separate from implementing the vault.

## Official links

* Website: https://hydrafi.io
* X: https://x.com/HydraOnElysium
* GitHub: https://github.com/HydraOnElysium/HydraFi
* Montra documentation: https://montramarkets.xyz/docs

The source repository is private. Public visitors cannot read it without repository access and may see a page not found message. Source availability does not establish that vault contracts are deployed or working.

Only use a token address or deployment link after independent verification. The website currently records no verified $HYDRA token address or payout records. An empty record means unreported, not zero.

## Two ways to participate

### Deposit HYPE

The vault policy pools HYPE and allocates it across eligible liquidity pools, while keeping a HYPE reserve. Depositors receive shares representing their portion of the strategy. No $HYDRA purchase is required.

The policy has no fixed lockup. Depositors choose when to request redemption of some or all shares for their current value in HYPE. Share value can rise or fall. Requests use available HYPE first and may require reducing positions, so requesting a withdrawal is not a guarantee of instant settlement or return of the original amount. Moving HYPE from Elysium to HyperEVM is a separate bridge operation.

See [deposits and withdrawals](docs/withdrawals.md) and [strategy rules](docs/allocation.md). These are the intended rules; transactions remain disabled until implemented.

### Hold $HYDRA

$HYDRA is a separate token, not a vault share. Holding it does not constitute a HYPE deposit or give a claim on depositor funds.

There are two distinct reward sources:

1. **Token trading fees:** Montra supports rewards in the pair asset. For a HYPE pair, eligible rewards are in HYPE. HYDRA's actual token configuration and distributions still require verification.
2. **Vault performance fees:** The model allocates 30% of collected vault performance fees to token holders. This distribution path is **Planned**, not live.

See [HYPE rewards](docs/holder-rewards.md). No payout, buy and burn execution, yield or token price is guaranteed.

## Fee allocations

### $HYDRA token trades

The model selects Montra's **3% total fee tier** on buys and sells. The creator fee is included in that tier, not added on top. At Montra's published approximate rates, the creator stream is 2.6% of volume before LP fee activation and 2.1% afterward. Combined trade charges differ slightly because components compound.

The following allocation divides **creator revenue actually received**, not the full 3% trade tier:

| Recipient | Share of received creator revenue | Example from 100 HYPE received |
| --- | --- | --- |
| Platform | 50% | 50 HYPE |
| Eligible $HYDRA holders | 30% | 30 HYPE |
| Buy and burn budget | 10% | 10 HYPE |
| Treasury | 10% | 10 HYPE |

The buy and burn recipient receives HYPE. Buying $HYDRA and burning the purchased tokens require separate transactions or a verified execution contract. Never use a burn address as the HYPE fee recipient. Execution is **Planned** and is not automated by this website.

The treasury is separate from platform revenue, the buy and burn budget and customer deposits. Its policy is to retain a buffer and fund a capped strategy position with results measured in HYPE. Wallet controls and allocation limits must be published when established.

### Vault performance

The policy charges **10% of qualifying new net gains**, after strategy costs and above the previous peak used to calculate fees for each share. Depositors retain 90%. Collected performance fees split **70% platform / 30% holders**.

| Example: 100 HYPE of qualifying new gains | HYPE |
| --- | --- |
| Depositors retain | 90 |
| Platform receives | 7 |
| Token holders are allocated | 3 |

This is a gain allocation example, not an APY or a projection. Deposits are not gains. No separate HYDRA deposit or withdrawal service fee is included in the policy; execution and network costs can still apply.

See [fees and examples](docs/fees.md), [token economics](docs/tokenomics.md) and [treasury policy](docs/treasury.md).

## What is included

```text
artifacts/hydra/
  src/           Website, documentation content and fee helpers
  public/        HYDRA artwork and public assets
  tests/         Fee allocation regression tests
docs/            Readable protocol documentation and FAQs
.github/         Website verification workflow
```

There are no Solidity contracts or deployment scripts here. The JavaScript helpers demonstrate fee arithmetic; they are not a billing engine, contract accounting or proof of payouts. The tests do not validate custody, contract permissions, share pricing, pool eligibility, execution or any financial transaction.

The private workspace backend, database, development tooling, conversations, uploaded reference files and Git history are intentionally excluded. This repository runs without an API server, database, wallet connection or secret.

## Run locally

Requirements: **Node.js 24** and **pnpm 10.26.1**. The package manager version is recorded in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:5173. The first visit includes the HYDRA intro. The header and footer link to the vault preview, token information, pools, strategy, ledger, documentation and FAQs.

```sh
pnpm run typecheck
pnpm test
pnpm run build
pnpm preview
```

The build writes static assets to `artifacts/hydra/dist/public`. `pnpm preview` serves that build locally and is not a production deployment command.

No environment variables are required. Optional `PORT` changes the local port, and `BASE_PATH` changes the Vite base path. Neither is a credential.

For static hosting, configure a fallback to `index.html` for application routes such as `/app`, `/token` and `/docs/fees`. Asset requests must continue to serve the generated files normally. Google Fonts is loaded by the website when network access permits.

## Documentation and implementation

Start with the [documentation index](docs/README.md), [architecture](docs/architecture.md) and [implementation status](docs/contracts.md).

The fee constants live in `artifacts/hydra/src/lib/economics.ts`. The tests exercise the approved token split, conservation of allocations, the creator revenue denominator and the unchanged vault split. Both website documentation and the Markdown chapters originate from those constants and the content in `src/lib/docs-content.ts`.

This is a curated source snapshot. Changes in the original workspace are not automatically synchronized to GitHub, and merging this repository does not publish the live website.

## Licensing

No project license has been selected. Do not assume that publishing source grants an open source license or permission to reuse the HYDRA artwork. Third party dependencies retain their respective licenses.
