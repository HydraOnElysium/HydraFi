# Token economics

The 3% trading tier, the 50/30/10/10 creator split and the separate vault performance fee.

[Documentation index](README.md)

## A HYPE-paired token on Montra

The token fee schedule uses Montra’s 3% tier on both buys and sells, paired with HYPE. The creator share is included in that tier. It is not another fee added on top of 3%. These are pool trading fees, not a tax on ordinary wallet-to-wallet transfers.

Use the official contract address when it is published. This website does not currently publish a verified HYDRA token address or provide a token purchase transaction.

## How Montra divides a trade

Montra’s published tier rates are shown below. The actual aggregate fee differs slightly after LP activation because the hook and LP fees compound. Additional quote-asset receipts from the locked seed are variable and are not assumed in these examples.

| Of trading volume | Before LP-fee activation | After LP-fee activation |
| --- | --- | --- |
| Montra protocol | 0.4% | 0.4% |
| Creator-side stream | 2.6% | 2.1% |
| Active liquidity providers | No LP fee | 0.5% |

## Split the creator stream, not the entire trade

The split below applies to creator fees actually received in HYPE, not the entire 3% trading fee. The platform allocation is separate from the holder rewards, buy and burn budget, and treasury capital.

| Recipient | Of creator revenue received | From 100 HYPE received |
| --- | --- | --- |
| Platform | 50% | 50 HYPE |
| Eligible token holders collectively | 30% | 30 HYPE |
| Buy and burn HYDRA | 10% | 10 HYPE |
| HYDRA treasury | 10% | 10 HYPE |

## A second source of holder revenue

Separately, 30% of collected vault performance fees is allocated to holders in HYPE and 70% to the platform. These percentages divide the fee, not customer deposits or the entire customer gain.

Montra’s native token-fee distribution and the vault-funded distribution are separate mechanisms. The HYPE rewards chapter explains each source, how eligibility is accounted for and distribution availability.

## Buy and burn allocation

10% of received creator fees is allocated in HYPE to fund purchases of HYDRA followed by burns of the purchased tokens. This budget is separate from the 10% treasury allocation and from customer deposits.

Buy and burn execution is Planned. A fee recipient wallet can receive HYPE, but receiving funds does not automatically buy or burn HYDRA. The process requires separate transactions or a verified execution contract. Never use a burn address as the HYPE fee recipient.

Funding, purchases and burns must be supported by transaction records. Swap fees, gas and price impact affect how many tokens the budget can buy and burn. The allocation is not a promise that the token price will rise.

## Fixed launch terms

Montra documents fixed recipient shares for a splitter. Routing fees to a splitter or holders also fixes the trading fee from launch. These choices must be checked against the final launch configuration before signing; this page does not modify on-chain terms.

The buy and burn budget and holder distributions are funded by collected creator revenue. This model does not use rebases, bonds or a fixed promised yield.

