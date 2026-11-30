# Automation and accounting

The roles of vault shares, position management, the keeper and revenue distribution.

[Documentation index](README.md)

## The vault and its shares

Vault accounting separates customer assets, reserve HYPE and liquidity positions. Proportional shares and HYPE-denominated per-share results keep deposits and withdrawals distinct from trading profits.

## Position management and pool approval

Position management covers opening, resizing and closing approved liquidity positions. Pool permissions and exposure limits define the allowed allocation. Exact permissions are established by contract configuration, with verified references listed in Contracts.

## The keeper

The execution model uses an off-chain service to read pool conditions and submit management transactions. It is not a person selecting a custom strategy for each depositor. Operator permissions and supported actions belong in the contract reference.

## Performance accounting

The vault records actual contributed HYPE as each account’s fee basis. A redemption removes the corresponding basis and charges only realized proceeds above it. The 70/30 platform/holder distribution applies only after the performance fee is calculated and collected.

## Revenue distribution

HYDRA’s share of Montra tax fees uses Montra’s recipient split. Vault performance fee proceeds form a separate holder reward stream, with separate funding and eligibility accounting. The two sources must remain distinguishable so the same HYPE is never counted twice. Availability is listed in Contracts.

