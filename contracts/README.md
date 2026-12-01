# HYDRA local contract implementation

## Owner deployment approval

The website's `/owner` route prepares two exact Elysium creations for the
configured owner to review and sign in their browser wallet. No owner key is
stored on the server. The dedicated posting signer can only wrap these signed
creations for the HyperEVM inbox. It uses the existing durable posting ledger,
nonce lock and shared 0.03 HYPE daily budget. Bootstrap spending also preserves
the final 20 percent of the budget for exits.

`HYDRA_BOOTSTRAP_ENABLED=true` enables this narrow creation route independently
of `HYDRA_RELAY_ENABLED` and `HYDRA_RELEASE_APPROVED`. The workspace currently
sets bootstrap availability in development only. Neither preparation nor an
owner signature enables public deposits or authorizes a token launch.

The immutable draft and transaction history survive reloads in PostgreSQL.
Each next step waits for both HyperEVM posting confirmation and canonical
Elysium execution confirmation. An execution failure or consumed owner nonce
stops the sequence for review. Do not send unrelated transactions from the
owner wallet between the two creations.

The current plan deploys only `MontraProportionalStrategy` and
`HydraProportionalVault`. The 30% holder share of collected performance fees goes
to the user confirmed wallet for manual distribution. The 70% platform share
is unchanged. Neither deposited principal nor token trading fees are redirected.
There is no token address, rewards escrow, launch salt or publication delay in
this plan. The user launches their token separately on Montra's website.
The receiving wallet, initial operator and 300 basis point execution loss bound
must be reviewed before signing. Manual funding is not automatic holder payout.

The original three contract escrow deployment is retained as historical data,
not reused or silently modified. Replacement preparation refuses to proceed if
the original vault is open, has shares or holds HYPE. The owner page marks the
previous vault as retired and warns not to fund it.

Contract deployment leaves deposits closed. Both chain confirmations and exact
contract bindings are required before the replacement is registered for read
access. Registration never changes financial release or public posting flags.
Live deposit and withdrawal verification remains a separate required step.
The browser flow checks the selected HYDRA RPC after adding the Elysium
network, because MetaMask may retain its existing Montra RPC selection.
Use Montra's RPC for ordinary transfers when the public HYDRA relay is disabled.

This package contains a proportional collateral vault, a concrete Montra
liquidity adapter and optional historical holder fee distribution contracts.
Replacement deployment and wallet verification remain outstanding until their
respective owner approvals and chain receipts exist. No independent audit is
claimed. The wallet dashboard, persistent relay and
event indexer are implemented elsewhere in this repository, but their existence
does not make the vault ready for public deposits.

## Controlled owner wallet verification

The owner page includes a separate live test after both replacement creations
are confirmed. It requires an explicit review, acknowledgement and wallet
signature for each action. The sequence opens deposits, sends exactly 0.001
HYPE once, invests 0.0001 HYPE with a minimum asset value of 0.000097 HYPE,
withdraws the owner's remaining shares, then closes deposits again.

Opening deposits permits anyone to deposit on chain, even while the public
interface and public posting remain disabled. Real funds can lose value and
Elysium execution gas is additional. The withdrawal review shows the exact
minimum, based on about 99% of the current net exit quote.

Only the approved owner's signed transactions to the verified vault are
accepted through this test route. Pending actions must finish before another
can be submitted. A failed step does not authorize another deposit. Recovery
withdrawal and closing are available when applicable, within the same posting
cap and protected exit budget. Completion never enables public financial flags.
The test route is unavailable if public release or public posting is enabled.

## Local commands

```sh
pnpm --filter @workspace/hydra-contracts compile
pnpm --filter @workspace/hydra-contracts test
pnpm --filter @workspace/hydra-contracts test:montra-fork
```

Tests run entirely on isolated in process Hardhat networks. They never use a
funded wallet or submit a transaction to Elysium or HyperEVM. The strategy,
assets and contract receivers under `test/fixtures` are test fixtures only.
The compiler targets Cancun explicitly. Compilation stays in memory. The opt in
fork check reads public Elysium state, then exercises real deployed Montra code
inside a local VM with disposable funded accounts. It sends no public transactions.

## Selected production candidate

`HydraProportionalVault` and `MontraProportionalStrategy` implement the selected
model. The earlier `HydraVault` and `IHydraStrategy` NAV based prototype are
retained for research and regression tests, not for activation. The production
relay requires the proportional accounting model identity as well as its
reviewed deployment code hash.

Deposits buy an exact quantity of shares, supply proportional cash and every
existing collateral component, refund unused HYPE and record only actual cost.
Withdrawals unwind their own fraction of LP units and idle tokens rather than
spending the other depositors' cash reserve. No reported NAV is used to mint or
settle these shares. Additional trades incur pool charges and Elysium gas.

The Montra adapter uses a fixed basket of one to eight distinct native quote
pools. It checks registry, hook, token and pool identities, LP activation, fee
bounds and liquidity policy. It uses full range positions, exact output entry
swaps and exact input exit swaps. The operator cannot replace assets or choose
arbitrary targets. A changed pool basket requires another reviewed deployment.
Executable full liquidation simulations check allocation limits; they do not
price user share issuance. The fixed basket is not an automatic rotation bot.

## Accounting policy implemented here

* Deposits receive nontransferable accounting shares, with a virtual asset and
  virtual shares to limit donation based inflation attacks.
* Each account retains its deposited HYPE fee basis. Partial redemptions remove
  the corresponding proportion of that basis.
* Performance fees are realized when shares are redeemed, not on deposits or
  merely on an unrealized higher price. Only value above the redeemed shares'
  basis is charged. A loss and recovery below that basis incurs no fee.
* The 10% performance fee is divided 70% platform and 30% holder funding. These
  liabilities are excluded from depositor cash before the fees are claimed.
* Holder funding is not proof of distributions to individual token holders.
  `HydraHolderRewards` implements a separate fee escrow and proof based payouts.
  Its snapshot publication policy, public data delivery and wallet integration
  still need completion and approval before use.
* Pending redemptions escrow shares rather than creating fixed HYPE debts.
  They keep their market exposure until settlement, avoiding shifting a later
  loss entirely onto the accounts still invested.
* Requests can be cancelled by their owner. A keeper may settle a request but
  cannot change its recipient or minimum payout. Settlement requires enough
  executable pool exits and the requested minimum. No FIFO settlement guarantee is implemented.
* Pausing new deposits does not disable redemption requests, cancellation,
  redemption settlement or executable strategy exits.
* The operator cannot choose arbitrary call targets. The strategy and fee
  recipients are fixed at deployment. An investment must satisfy the reserve,
  exposure and execution loss checks after execution.

This fee realization policy and the nontransferable share model must be
reviewed against the final product disclosures before deployment. The tests
demonstrate this implementation's behavior, not an independent security audit.

## Unfinished production requirements

The concrete adapter and its upstream dependencies still need security review.
A successful fork simulation proves compatibility at that state, not safety
under every market, malicious ordering or network condition. The launch pool
basket and exact constructor parameters still need explicit approval.

Exposures can change with market prices between operator actions. The current
checks constrain allocations; they do not guarantee a continuous 20% market
exposure cap after passive price movements. Failed swaps, frozen upstream
contracts or unavailable liquidity can block settlement. Requests and
cancellations do not require a liquidation quote.

No live production deployment or activation is included. An owner
must review contract permissions, adapter source, valuation, fee realization,
funding recipients and exact constructor parameters before authorizing release.

## Elysium transaction delivery

Montra's normal RPC will not forward custom vault transactions. The pure helper
in `scripts/inbox-plan.mjs` validates supported user calls and prepares the
documented `sendL2Message` payload on HyperEVM. It never signs or broadcasts.
The separate wallet gateway is in `lib/hydra-relay`. Its current user allowlist
does not support deployment or owner and operator administration. The live
financial release remains disabled.

An Elysium signature, a transaction posting mechanism and HyperEVM gas are
separate requirements. The HyperEVM posting receipt must not be confused with
successful execution of the Elysium transaction. See
https://montramarkets.xyz/docs/rpc.

## Posting gas budget

HYDRA sponsors HyperEVM posting gas up to the user approved maximum of
**0.03 HYPE per UTC day**. Users still pay Elysium execution gas.

The gas account must be separate from vault ownership, strategy operation and
customer deposits. It holds only the HYPE needed for posting transactions.

`scripts/posting-budget.mjs` uses exact integer wei arithmetic and reserves the
maximum signed transaction cost, not merely the current gas price estimate.
Pending signed transactions continue to consume budget across midnight.
Confirmed posting gas is counted even when the HyperEVM transaction reverted.

Reservations require durable, atomic transactions serialized across every relay
worker. The PostgreSQL adapter and receipt reconciliation are implemented in
`lib/hydra-relay`, with local database tests and mocked chain delivery tests.
The memory store is only a test fixture. Live spending remains disabled.
Never release a pending reservation just because a request timed out or a
process restarted.

## Holder fee distributions

`HydraHolderRewards` accepts native HYPE only from its immutable vault address.
The vault's existing 70% platform and 30% holder performance fee split is
unchanged. This escrow does not receive depositor principal or replace Montra's
separate holder rewards from the 3% Montra tax fees.

The owner publishes an epoch with a Merkle root, funded budget, Elysium snapshot
block and hash, and full allocation manifest hash. Publication has an immutable
delay chosen at deployment between one hour and seven days. A pending epoch may
be cancelled for correction. Once active, its allocation cannot be revoked or
expired. There is no admin withdrawal or sweep function.

Anyone can submit a valid claim, but its HYPE always goes to the named holder.
Each holder can claim once per epoch. Proofs bind the chain, escrow, holder
token, epoch, holder and amount. Failed transfers roll back the claim. Each
epoch's paid total is capped by its own reserved budget.

**Trust boundary:** The owner selects and publishes historical allocations.
An inclusion proof verifies what was published, not whether its token balances,
exclusions or chosen snapshot time were correct. Incorrect roots can withhold
fees or allocate them unfairly. Publication delay permits inspection but is not
an automatic fraud proof. The publication policy and this trust model require
explicit review before deployment. Tests are not an independent security audit.

`scripts/holder-snapshot.mjs` reads historical Transfer events and reconciles
every positive balance, total supply and Montra eligible supply at one finalized
Elysium block. Historical reads and reviewed token code are mandatory. It
rejects incomplete history, inconsistent balances, wrong chains, insufficient
confirmations and a changed snapshot block. It does not substitute current
balances if archive data is unavailable.

`scripts/holder-rewards.mjs` creates deterministic allocations proportional to
eligible token balances. Largest remainder rounding distributes every wei.
It does not apply buying time, holding duration or selling penalties. Its
verification function checks the full manifest against the actual deployed
epoch and rebuilds proofs rather than trusting proof arrays from an API.

These helpers never sign, publish a root, broadcast a transaction or transfer
funds. They do not yet constitute an automated production distribution service.

## Preparing the token launch

`scripts/vault-deployment-plan.mjs` prepares three unsigned contract creations
in order: strategy, holder escrow, then proportional vault. Their addresses
are bound to the owner's exact nonce sequence. An intervening owner transaction
or a reverted deployment requires rebuilding the complete plan, not skipping
a step. No step transfers HYPE or opens deposits. The receipt reader verifies
the creation calldata, canonical confirmations, runtime presence, ownership,
operator and escrow bindings. It reports deployed contracts separately from
financial readiness. This is preparation code, not a live wallet signing UI
or a completed production deployment service.

`scripts/montra-launch-plan.mjs` prepares an unsigned configuration. It checks
Elysium, reviewed factory and registry fingerprints, the native HYPE 3% tier,
no early buy premium, distinct recipients and a canonical collection block.
It calculates a future token address without deploying it. The creator wallet,
public salt and configuration must be confirmed before using that prediction
as an immutable escrow token address.

The creator revenue allocations are 50% platform, 30% Montra's native holder
route, 10% buy and burn funding, and 10% treasury. The funding receiver is not a
burn address. These are percentages of received creator revenue, not the full
3% trading tax. The no buy draft includes no automatic founder purchase.

The token image and metadata URIs must both be finalized before encoding their
immutable launch fields. Encoding is not authorization: fresh validation and
explicit wallet approval are still required. Never submit a modified saved
configuration without rebuilding and reviewing it.
`simulateMontraLaunchIntent` rebuilds the fingerprints and configuration and
simulates the exact unsigned payload. It still does not prove that offchain
artwork is available, sign a transaction or grant deployment approval.

`node scripts/montra-launch-check.mjs --read-only-fork` verifies actual Montra
token creation, fixed tax, native revenue splitting, recipient collection and
a holder HYPE claim in a disposable local fork. The purchase in that test is
fake local VM funding and is not part of the live launch draft.

Splitter distribution credits the holder token's slot. The token's separate
permissionless `distribute()` starts its holder stream; credited but unpulled
creator fees must not be displayed as already claimable rewards. This native
stream is separate from the custom vault performance fee escrow.

## Portfolio data

`scripts/portfolio.mjs` reads actual shares, basis, current net value, estimated
performance fees and pending redemption shares from contract state at a single
block. It requires the expected network and reviewed deployed runtime code hash,
and rejects a mismatch rather than returning simulated balances.

Amounts are serialized as integer strings with explicit decimals. The latest
block is identified by number and hash, not described as finalized. Accrued
holder funding is distinct from payments to individual token holders.

The wallet dashboard and durable event indexer are connected in source. The
proportional reader uses actual exit simulations and rejects a changed block
hash during collection. Neither source integration nor simulated providers
replace a demonstrated MetaMask submission and confirmed Elysium execution.
