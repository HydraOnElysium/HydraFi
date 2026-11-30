# Understanding the strategy

Read the purpose of the controls alongside the trade-offs of supplying liquidity.

[Documentation index](README.md)

## What the controls do

Pool screening, a HYPE reserve, concentration limits and cost-aware rebalancing define a selective allocation policy. A decision ledger explains the reasoning behind allocations. Controls manage exposure; they do not insure a return.

## Liquidity has a different result from holding

An LP position exchanges inventory as traders swap. If the paired token falls, a position can accumulate that token and lose HYPE value despite collecting fees. A concentrated position can also move outside its active range and stop earning fees.

## Execution and technical dependencies

Strategy outcomes depend on pool liquidity, slippage, fees, contract correctness, automation and network availability. Difficult markets may make an exit slower or more expensive. Contract failures can cause loss. No independent audit is represented by this website.

## Token rewards are variable

Holder distributions depend on collected revenue and eligible balances. The token can fall in value by more than the rewards received. Treasury assets are not a guaranteed redemption backing or token-price floor, and customer deposits are not available to support the token price.

## Evaluate results in context

Compare net HYPE per share with simply holding HYPE, over the same period and after realistic costs. Example arithmetic and percentage allocations are not APY forecasts. Detailed live results should be reported only when actual positions and transactions exist.

