# How the vault works

From a HYPE deposit to managed liquidity, accounting and a withdrawal.

[Documentation index](README.md)

## 1. Deposit HYPE and receive shares

A deposit joins the shared strategy at the current share value. Your shares represent your proportional interest in the reserve and liquidity positions, rather than a fixed promise to return the original deposit.

Shares are issued at the current value so a new deposit is not counted as profit for existing depositors. The HYDRA token is not required for this process.

## 2. Put eligible capital to work

A portion stays in HYPE to support withdrawals and future allocations. The rest can supply liquidity to approved HYPE-paired pools. The strategy defaults are a minimum 30% HYPE reserve and a 20% cap on exposure to any single non-HYPE token.

A pool must actually pay outside liquidity providers before fee income can be credited to an allocation. On Montra, the LP-fee activation milestone matters; trading activity alone does not establish an LP earning opportunity.

## 3. Manage positions as conditions change

The execution model separates monitoring from permissions. A keeper monitors pools and submits position-management transactions; pool approval and exposure rules define the allowed actions. Contracts is the reference for actual addresses and permissions.

A drop in activity is a reason to review a position, not a command to switch immediately. A replacement must qualify and justify entry, exit and execution costs. The strategy can resize one position or retain more HYPE instead of moving everything.

## 4. Account for results and fees

Results are measured in HYPE per share, including position value and costs. The 10% performance fee applies only to qualifying new net gains above the prior fee-paying high. A recovery from a loss is not charged again as fresh performance.

## 5. Request a withdrawal

The withdrawal policy has no fixed lockup. You choose how many shares to redeem and when to request it. Requests use available HYPE first, with liquidity positions reduced when necessary. The result depends on current asset value and executable prices, not just the original deposit.

Settlement depends on liquidity, execution and network conditions. A reserve supports withdrawals but is not a promise of instant settlement for every request. Check Contracts for transaction availability.

