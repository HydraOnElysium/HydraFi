# Frequently asked questions

## What does HYDRA do?

HYDRA manages HYPE across eligible trading pools on Elysium. The aim is to earn a share of trading fees without asking you to choose, open and monitor every liquidity position yourself.

## How does the strategy earn?

Traders pay fees when they swap in a pool. An active liquidity position receives its eligible share of LP fees. HYDRA compares that income opportunity with asset exposure and the full cost of managing the position. Fees earned and changes in asset value together determine the result.

## Do I need HYDRA tokens to deposit HYPE?

No HYDRA purchase is required. HYPE depositors hold shares in the liquidity strategy. HYDRA token holders participate in a separate revenue-sharing model. You can evaluate each independently.

## Where do I find vault access and official contracts?

The Vault page shows current deposit and withdrawal availability. Deposits use HYPE on Elysium, chain ID 99901. HyperEVM is only the sponsored posting network. The Contracts chapter lists the deployed vault, strategy, operator and fee recipients. Connecting a wallet does not sign anything; deposits and withdrawals each require your explicit wallet approval.

## Is there a maximum deposit amount?

There is no configured customer deposit amount cap per wallet or across the vault. Actual deposits still need enough HYPE for the deposit and Elysium gas, available pool liquidity and successful execution checks. Management investment budgets are separate and scale with vault assets; they are not limits on your deposit size.

## What is the HYDRA token for?

HYDRA is the platform’s separate token, paired with HYPE. Eligible holders are allocated 30% of HYDRA’s received share of the 3% Montra tax fees and 30% of collected vault performance fees. Token ownership does not give a claim on customer deposits.

## How are token trading fees and vault fees split?

HYDRA’s received share of the 3% Montra tax fees is split 50% to the platform, 30% to holders in HYPE, 10% to buy and burn HYDRA, and 10% to treasury. For collected vault performance fees: 70% goes to the platform and 30% is allocated to holders. These are two separate revenue streams; their percentages apply to received fees, not deposited capital.

## Are rewards paid in HYPE?

HYPE is the reward asset. Token trading rewards and vault-fee rewards use separate funding streams. Montra supports holder rewards in the pair’s asset; the vault-funded payout path is not currently enabled. See the HYPE rewards chapter for accrual, claims and availability.

## Does 30% to holders mean a 30% return?

It means holders collectively receive 30% of the specified fee stream. It is not a 30% APY or a return on the token purchase price. Your portion depends on collected revenue and eligible holdings. Token price changes can outweigh distributions.

## Can holders earn when HYDRA trading is quiet?

The revenue model allocates a share of collected vault performance fees to holders, independently of HYDRA token trading. Qualifying customer gains are therefore a separate potential source of rewards. If neither source generates fees, neither produces new rewards.

## How do holders receive their share?

Montra’s native mechanism accrues eligible HYPE rewards over time and supports claims. Keeper-pushed payments depend on gas economics and include Montra’s documented delivery incentive. Vault-fee rewards are accounted for separately; the HYPE rewards chapter explains that stream’s availability and claim requirements.

## Does HYDRA buy back or burn tokens?

10% of HYDRA’s received share of the 3% Montra tax fees is allocated to buy HYDRA and burn the purchased tokens. Execution is Planned: a recipient wallet receives HYPE but does not automatically buy or burn HYDRA. Separate transactions or a verified execution contract are required, with funding, purchase and burn records. Never use a burn address as the HYPE fee recipient. Customer deposits do not fund the budget.

## What does the treasury do?

The treasury receives 10% of HYDRA’s share of the 3% Montra tax fees. It is separate from the 50% platform allocation and the 10% buy and burn budget. The intention is to maintain a buffer and fund a capped position in the same strategy, building a visible track record measured in HYPE. Treasury assets are separate from customer deposits; the allocation size and wallet controls still need to be published.

## What are the token’s buy and sell fees?

The 3% Montra tax fees apply to each buy and each sell. They include HYDRA’s share, Montra protocol fees and liquidity provider fees after activation. At the published rates HYDRA’s share is 2.6% of trading volume before LP fee activation and 2.1% afterward; actual combined fees differ slightly because the components compound.

## How much does HYDRA charge to manage HYPE?

The service fee is 10% of actual HYPE redemption proceeds above the cost basis allocated to the redeemed shares, after pool execution costs. Deposits and estimated paper gains are not earnings. A redemption below its allocated cost basis has no performance fee.

## How are 100 HYPE of new gains divided?

For 100 HYPE of qualifying new gains after strategy costs, customers keep 90 HYPE. The 10 HYPE service fee is split into 7 HYPE for the platform and 3 HYPE allocated to holders collectively. This is a fee example, not an earnings forecast.

## Are there deposit or withdrawal fees?

The fee schedule includes no separate HYDRA deposit or withdrawal service fee. Gas, pool trading charges, slippage and execution costs can still apply. The token trading fee is distinct from depositing HYPE into the strategy.

## What APY can I expect?

HYDRA does not publish a fixed APY. Results depend on fees captured, asset price changes and costs. The percentages shown on this site describe fees, allocations and revenue shares, not guaranteed returns. A live track record should be evaluated against holding HYPE over the same period.

## How do deposits work?

A HYPE deposit joins one shared strategy and receives proportional vault shares at the current share value. Those shares track your portion of reserve HYPE and liquidity positions. The Vault page shows access and transaction availability.

## Can I choose when to withdraw?

There is no fixed lockup in the withdrawal policy. You choose when to request redemption of some or all of your shares. Available HYPE is used first, with positions reduced where necessary. Settlement depends on liquidity, execution and network conditions rather than a blanket instant-withdrawal guarantee.

## Do I have to lock HYDRA tokens?

You do not need to buy or lock HYDRA to use the HYPE liquidity service. Token holder rewards and vault share redemption are separate mechanisms.

## What is the HYPE reserve for?

New strategy allocations must preserve at least 30% of current vault value in HYPE. Market movements can subsequently change that ratio. It is a shared reserve, not a guaranteed instant withdrawal allowance or protection against losses.

## Who chooses and moves the positions?

The execution model uses a keeper to monitor approved pools and submit management transactions within pool permissions and allocation limits. You choose deposit size and withdrawal requests; all depositors share the strategy. The Contracts chapter documents operator permissions and availability.

## Does HYDRA just chase the busiest pool?

No. The deployed strategy uses the fixed ATH, YTR, UNSEEN and LiquidV pool basket. It checks pool identity, active LP fees and execution protections. It does not automatically select a new token because its volume rises. Changing the basket requires a separately reviewed deployment.

## Which percentages control allocation?

The deployed contract constrains new allocations with a 30% HYPE reserve and 20% per token exposure cap. The management service additionally limits new investments to 10% of current vault assets per action and 70% per UTC day, less prior usage, with 15 minutes between investments. These are strategy allocation limits, not customer deposit caps or an APY.

## Can I choose my own pools or customize the rules?

The service uses one shared allocation rather than a separate strategy for each depositor. You choose how much HYPE to participate with and when to request withdrawal. The pool list explains candidates and decisions; it is not a personal selection screen.

## How does HYDRA manage exposure?

The strategy combines pool screening, a HYPE reserve, concentration limits and cost-aware moves. Liquidity positions can still lose value; these controls manage exposure rather than guarantee principal or profit. The Understanding the strategy chapter explains the trade-offs in one place.

## Are customer deposits used to pay token holders?

Customer principal is not a reward budget. The holder allocation comes from the collected performance fee on qualifying new gains, separate from HYDRA’s share of the 3% Montra tax fees. Treasury capital and team allocations are accounted for separately from customer assets.

## Where are official contracts and permissions listed?

The Contracts chapter lists the existing Elysium vault and strategy, dedicated operator and immutable performance fee recipients. The HYDRA token is launched independently through Montra; do not assume its address from a name, ticker or logo.
