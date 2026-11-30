import { ECONOMICS as E, splitCreatorRevenue, splitPerformanceGain } from "./economics";
import { VAULT_REFERENCES as V, APPROVED_BASKET } from "./vault-references";
import { addressUrl } from "./vault-chain";

export type DocSection = { h: string; p: string[]; links?: { label: string; href: string }[]; table?: { headers: string[]; rows: string[][] } };
export type DocChapter = { slug: string; title: string; summary: string; sections: DocSection[] };
const gain = splitPerformanceGain(100);
const creator = splitCreatorRevenue(100);
const volumeCreatorRevenue = 1_000_000 * E.creatorAfterLp / 100;
const volumeCreator = splitCreatorRevenue(volumeCreatorRevenue);

export const DOCS: DocChapter[] = [
  {
    slug: "overview", title: "Start here",
    summary: "Understand the liquidity service, the HYDRA token and how the two fit together.",
    sections: [
      { h: "Your HYPE, managed across trading pools", p: [
        "HYDRA brings HYPE into one shared strategy on Elysium. Instead of choosing and monitoring individual trading pools, you deposit HYPE and receive shares representing your portion of the strategy.",
        "The strategy supplies liquidity to eligible pools so traders can swap. Those trades generate fees for active liquidity providers. HYDRA evaluates the fee opportunity, available liquidity, paired assets and execution costs before allocating or moving capital.",
      ] },
      { h: "Two ways to participate", p: [
        "Depositing HYPE and holding the HYDRA token are different activities. You do not need to buy HYDRA to use the liquidity service. Buying HYDRA does not give you vault shares or a claim on customer deposits.",
      ], table: { headers: ["", "HYPE depositor", "HYDRA token holder"], rows: [
        ["What you hold", "Shares in the shared HYPE strategy", "The separate HYDRA token"],
        ["Source of returns", "Your share of strategy results after costs and fees", "Allocated HYPE revenue from token trading and platform fees"],
        ["What you control", "Deposit size and withdrawal requests", "How many tokens to hold or sell"],
      ] } },
      { h: "A product-supported revenue model", p: [
        `HYDRA’s received share of the ${E.tokenTradeFee}% Montra tax fees is split ${E.platformShare}% to the platform, ${E.tokenHolderShare}% to holders, ${E.buyAndBurnShare}% to buy and burn HYDRA, and ${E.treasuryShare}% to treasury. The liquidity service charges a ${E.performanceFee}% performance fee on qualifying new net gains, with ${E.performanceHolderShare}% of collected performance fees allocated to holders and ${E.performancePlatformShare}% to the platform.`,
        "The treasury’s role is to build protocol-owned capital and establish a measured track record in the same strategy. Product revenue provides a potential source of holder rewards independent of trading in HYDRA itself. Treasury and customer balances remain separate.",
      ] },
      { h: "Reading this documentation", p: [
        "The percentages describe fees and revenue allocations, not an APY. Vault access and distribution availability are listed in Contracts. The HYPE rewards chapter explains the separate token-trading and vault-fee payment streams.",
        "Start with How the vault works for the customer journey, Token economics for the revenue splits, and Fees and worked examples for the exact denominators. Withdrawals and Strategy rules explain how capital is managed.",
      ] },
    ],
  },
  {
    slug: "how-it-works", title: "How the vault works",
    summary: "From a HYPE deposit to managed liquidity, accounting and a withdrawal.",
    sections: [
      { h: "1. Deposit HYPE and receive shares", p: [
        "A deposit purchases an exact quantity of shares by adding the corresponding proportion of actual HYPE reserves, LP units and idle tokens. It is not priced using an operator’s reported portfolio value.",
        "Your HYPE input is a maximum budget. Unspent HYPE is refunded, and only the actual contribution becomes your fee basis. The HYDRA token is not required.",
        "Deposits and withdrawals use native HYPE on Elysium, chain ID 99901. Users pay Elysium execution gas; HYDRA sponsors the separate HyperEVM posting transaction. There is no configured customer deposit amount cap, subject to liquidity and successful execution.",
      ] },
      { h: "2. Put eligible capital to work", p: [
        "A portion stays in HYPE to support withdrawals and future allocations. New allocations must preserve the deployed contract's 30% HYPE reserve and 20% per token exposure limit. Market movements can subsequently change those ratios.",
        "A pool must actually pay outside liquidity providers before fee income can be credited to an allocation. On Montra, the LP-fee activation milestone matters; trading activity alone does not establish an LP earning opportunity.",
      ] },
      { h: "3. Manage positions as conditions change", p: [
        "The initial adapter uses a fixed basket of verified Montra pools with native HYPE quotes and active LP fees. The designated operator can invest or reduce the basket proportionally, subject to exposure and execution limits.",
        "It does not automatically rotate into other tokens. Changing the pool basket requires a separately reviewed deployment. Contracts is the reference for actual addresses and permissions.",
      ] },
      { h: "4. Account for results and fees", p: [
        `The ${E.performanceFee}% performance fee applies only when actual HYPE redemption proceeds exceed the cost basis allocated to the redeemed shares. An estimated portfolio value does not itself trigger a fee.`,
      ] },
      { h: "5. Request a withdrawal", p: [
        "The withdrawal policy has no fixed lockup. Each redemption unwinds its proportional LP holdings and cash share rather than taking other depositors’ cash first. Actual pool proceeds determine the payout.",
        "Settlement depends on liquidity, execution and network conditions. A reserve supports withdrawals but is not a promise of instant settlement for every request. Check Contracts for transaction availability.",
        "Choose a HYPE amount, estimated gains or all available shares. Review the actual shares, fee and protected minimum before signing. Estimated gains are not a separate guaranteed reward balance and withdrawing them does not guarantee preservation of principal.",
      ] },
    ],
  },
  {
    slug: "tokenomics", title: "Token economics",
    summary: "The 3% Montra tax fees, the 50/30/10/10 split of HYDRA’s share and the separate vault performance fee.",
    sections: [
      { h: "A HYPE-paired token on Montra", p: [
        `The token uses ${E.tokenTradeFee}% Montra tax fees on both buys and sells, paired with HYPE. HYDRA’s share is included in that total. It is not another fee added on top of 3%. These are pool trading fees, not a tax on ordinary transfers between wallets.`,
        "Use the official contract address when it is published. This website does not currently publish a verified HYDRA token address or provide a token purchase transaction.",
      ] },
      { h: "How Montra divides a trade", p: [
        "Montra’s published tier rates are shown below. The actual aggregate fee differs slightly after LP activation because the hook and LP fees compound. Additional quote-asset receipts from the locked seed are variable and are not assumed in these examples.",
      ], table: { headers: ["Of trading volume", "Before LP-fee activation", "After LP-fee activation"], rows: [
        ["Montra protocol", `${E.montraProtocol}%`, `${E.montraProtocol}%`],
        ["HYDRA’s share of Montra tax fees", `${E.creatorBeforeLp}%`, `${E.creatorAfterLp}%`],
        ["Active liquidity providers", "No LP fee", `${E.lpFeeAfterActivation}%`],
      ] } },
      { h: "Split HYDRA’s share, not the entire trade", p: [
        "The split below applies to HYDRA’s share of Montra tax fees actually received in HYPE, not the entire 3% tax. The platform allocation is separate from the holder rewards, buy and burn budget, and treasury capital.",
      ], table: { headers: ["Recipient", "Of HYDRA’s received share", "From 100 HYPE received"], rows: [
        ["Platform", `${E.platformShare}%`, `${creator.platform} HYPE`],
        ["Eligible token holders collectively", `${E.tokenHolderShare}%`, `${creator.holders} HYPE`],
        ["Buy and burn HYDRA", `${E.buyAndBurnShare}%`, `${creator.buyAndBurn} HYPE`],
        ["HYDRA treasury", `${E.treasuryShare}%`, `${creator.treasury} HYPE`],
      ] } },
      { h: "A second source of holder revenue", p: [
        `Separately, ${E.performanceHolderShare}% of collected vault performance fees is allocated to holders in HYPE and ${E.performancePlatformShare}% to the platform. These percentages divide the fee, not customer deposits or the entire customer gain.`,
        "Montra’s native token-fee distribution and the vault-funded distribution are separate mechanisms. The HYPE rewards chapter explains each source, how eligibility is accounted for and distribution availability.",
      ] },
      { h: "Buy and burn allocation", p: [
        `${E.buyAndBurnShare}% of HYDRA’s received share of Montra tax fees is allocated in HYPE to fund purchases of HYDRA followed by burns of the purchased tokens. This budget is separate from the ${E.treasuryShare}% treasury allocation and from customer deposits.`,
        "Buy and burn execution is Planned. A fee recipient wallet can receive HYPE, but receiving funds does not automatically buy or burn HYDRA. The process requires separate transactions or a verified execution contract. Never use a burn address as the HYPE fee recipient.",
        "Funding, purchases and burns must be supported by transaction records. Swap fees, gas and price impact affect how many tokens the budget can buy and burn. The allocation is not a promise that the token price will rise.",
      ] },
      { h: "Fixed launch terms", p: [
        "Montra documents fixed recipient shares for a splitter. Routing fees to a splitter or holders also fixes the trading fee from launch. These choices must be checked against the final launch configuration before signing; this page does not modify on-chain terms.",
        "The buy and burn budget and holder distributions are funded by HYDRA’s collected share of Montra tax fees. This model does not use rebases, bonds or a fixed promised yield.",
      ] },
    ],
  },
  {
    slug: "fees", title: "Fees and worked examples",
    summary: "See what each percentage applies to and how 100 HYPE of qualifying gains is divided.",
    sections: [
      { h: "The liquidity service performance fee", p: [
        `${E.performanceFee}% of realized HYPE proceeds above the redeemed shares’ allocated cost basis is the service fee, after pool execution costs.`,
        "Depositing more money does not create a gain. Gains already withdrawn are not charged again, and a redemption below its allocated cost basis has no performance fee.",
      ] },
      { h: "Example: 100 HYPE of qualifying gains", p: [
        "This is an accounting illustration, not a projection. Assume 100 HYPE of new fee-eligible gains after strategy costs and before the performance fee.",
      ], table: { headers: ["Step", "Amount", "Meaning"], rows: [
        ["Customers retain", `${gain.depositors} HYPE`, "90% of the qualifying gain"],
        ["Total service fee", `${gain.fee} HYPE`, "10% of the qualifying gain"],
        ["Of that fee: holders", `${gain.holders} HYPE`, "30% of the 10 HYPE fee, paid collectively"],
        ["Of that fee: platform", `${gain.platform} HYPE`, "70% of the 10 HYPE fee"],
      ] } },
      { h: "Example: token trading revenue", p: [
        `At 1,000,000 HYPE of combined monthly HYDRA buy and sell volume after LP activation, the published ${E.creatorAfterLp}% rate for HYDRA’s share implies approximately ${volumeCreatorRevenue.toLocaleString("en-US")} HYPE received from Montra tax fees. The 50/30/10/10 split would allocate approximately ${volumeCreator.platform.toLocaleString("en-US")} HYPE to the platform, ${volumeCreator.holders.toLocaleString("en-US")} to holders collectively, ${volumeCreator.buyAndBurn.toLocaleString("en-US")} HYPE to buy and burn HYDRA, and ${volumeCreator.treasury.toLocaleString("en-US")} HYPE to treasury.`,
        "This is assumed trading volume, not a prediction. It excludes compounding differences, variable seed receipts and applicable expenses. An individual holder receives only their eligible proportion of the holder allocation.",
      ] },
      { h: "Deposits, withdrawals and execution costs", p: [
        "The fee schedule includes no separate HYDRA deposit or withdrawal service fee. Network gas, pool trading charges, slippage and other execution costs can still apply. Strategy execution costs affect the shared results.",
        "The token’s 3% buy/sell tier is separate from the vault’s 10% performance fee. Buying HYDRA and depositing HYPE are not the same transaction. A token purchase and later sale at an unchanged price costs roughly 5.9% in the nominal two-sided fee alone, before other costs.",
      ] },
      { h: "Revenue share is not APY", p: [
        "30% to holders means 30% of an identified fee stream. It does not mean a 30% return on the token price or a 30% annual yield. Rewards depend on collected fees and your eligible share of holdings; token price changes can outweigh rewards.",
      ] },
    ],
  },
  {
    slug: "holder-rewards", title: "HYPE rewards",
    summary: "What holders receive, what funds the rewards and how the two payment paths differ.",
    sections: [
      { h: "Two identified revenue streams", p: [
        `The revenue schedule allocates ${E.tokenHolderShare}% of HYDRA’s received share of the ${E.tokenTradeFee}% Montra tax fees and ${E.performanceHolderShare}% of collected vault performance fees to holders collectively. Both allocations are denominated in HYPE.`,
        "A token holder does not receive a fixed daily payment, a guaranteed APY or ownership of customer deposits. Their reward depends on eligible token holdings and the revenue actually available to distribute.",
      ] },
      { h: "The native Montra payment path", p: [
        "Montra’s holder mechanism supports rewards in the pair’s asset, so a HYPE pair pays HYPE. Its documentation describes fee receipts being released over the next hour, with accrual based on eligible balances over time.",
        "Holders can claim according to Montra’s contract mechanics. Keeper-pushed payments depend on gas economics and may deduct the documented 0.25% delivery incentive from the amount pushed. Immediate automatic wallet delivery is not promised.",
        "Montra excludes certain system and pool balances from eligibility. Contract wallets can have additional claim requirements. The final token configuration and Montra’s current holder documentation determine the actual path.",
      ] },
      { h: "The platform-funded payment path", p: [
        "The vault calculates qualifying realized performance fees and splits collected fees between the immutable platform and manual holder payout wallets. The holder wallet receives 30% of the collected fee, not 30% of deposits or all gains.",
        "Holder distributions from that wallet are manual and separate from Montra's native token rewards. Funding the wallet is not proof that holders have been paid. Do not assume a claim contract, an automatic schedule or a verified distribution until actual payout records are published.",
      ] },
      { h: "What if the token stops trading?", p: [
        "The platform fee allocation provides a potential source of rewards from qualifying customer gains, independently of HYDRA token trading. If HYDRA receives no share of Montra tax fees and the platform collects no qualifying performance fees, neither stream produces new rewards.",
        "Treasury investment gains remain treasury assets unless a separate, disclosed distribution rule applies. They are not automatically an additional holder payout.",
      ] },
    ],
  },
  {
    slug: "treasury", title: "Treasury and growth",
    summary: "Protocol-owned capital, a visible strategy track record and a clear separation from customer funds.",
    sections: [
      { h: `A dedicated ${E.treasuryShare}% allocation`, p: [
        `${E.treasuryShare}% of HYDRA’s received share of the ${E.tokenTradeFee}% Montra tax fees goes to the HYDRA treasury. Its purpose is to accumulate HYPE owned by HYDRA, maintain an operating buffer and support the product over time.`,
        "The platform allocation and buy and burn budget are separate. A treasury label does not establish legal custody, a multisig or withdrawal restrictions; the actual wallet addresses and controls must be published.",
      ] },
      { h: "Treasury capital uses the product", p: [
        "The treasury policy calls for a capped allocation of treasury-owned HYPE to the shared strategy. Its performance should be compared with simply holding HYPE, including execution costs, unrealized positions and realistic withdrawal value.",
        "Treasury participation provides evidence of execution using protocol-owned capital. Allocation size, the operating buffer and wallet controls belong in the published treasury parameters. No live treasury performance figures are currently provided on this site.",
      ] },
      { h: "What the growth cycle means", p: [
        "Token trading can fund holder rewards, platform operations, purchases and burns of HYDRA, and treasury capital. A useful liquidity service can attract customers. Qualifying customer gains produce service fees, a share of which supports holders while the platform funds ongoing operations and growth.",
        "The cycle depends on strategy results and product use. It is not a mechanism that guarantees buying pressure or makes token price appreciation inevitable.",
      ] },
      { h: "Keep the accounting separate", p: [
        "Customer deposits are not treasury income and cannot be counted as token reward funding. Treasury investment returns can grow protocol-owned assets; fees charged on HYDRA’s own treasury position are internal transfers, not new outside business revenue.",
        `The ${E.buyAndBurnShare}% buy and burn budget comes from HYDRA’s received share of Montra tax fees, not from treasury assets or customer deposits. It requires a separate purchase and burn process; allocating HYPE does not establish that any HYDRA has already been burned.`,
      ] },
    ],
  },
  {
    slug: "allocation", title: "Strategy rules",
    summary: "How opportunities qualify, what the keeper considers and why activity alone is not enough.",
    sections: [
      { h: "Start with an earning opportunity", p: [
        "A candidate must contain HYPE, support entry and exit at an acceptable cost and have active fees for outside liquidity providers. For a Montra pool, HYDRA must check that the LP fee activation milestone has been reached. A token’s own Montra tax allocation is not automatically available to an outside liquidity provider.",
        "Sustained liquidity, trading activity and a review of the paired asset matter. Thin, newly launched or unsuitable pools are not made eligible simply by a high fee tier or a burst of volume.",
      ] },
      { h: "Compare net outcomes", p: [
        "Expected trading fees must be considered alongside paired-token volatility, inventory changes, concentration, slippage, pool fees and gas. A busy pool can still leave an LP with less HYPE if the paired asset falls substantially.",
        "As a simplified illustration, 1,000,000 HYPE of volume at a 0.5% active LP fee produces roughly the equivalent of 5,000 HYPE in total LP fees. An average 10% share of the active liquidity during those trades would capture roughly 500 before costs and inventory changes, not the token’s separate 2.1% Montra tax allocation.",
      ] },
      { h: "Reserve and exposure limits", p: [
        "Strategy defaults set aside at least 30% of vault value as HYPE reserve and cap any single non-HYPE token at 20% of vault value. The Parameters chapter distinguishes these allocation settings from the fee schedule and operational thresholds.",
        "The reserve supports withdrawal requests and flexible allocation. An exposure cap limits concentration; neither setting insures customer capital.",
      ] },
      { h: "Who makes a move?", p: [
        "The execution model uses a keeper to evaluate approved opportunities and submit transactions within pool permissions and exposure bounds. Contracts is the reference for the actual operator permissions, deployed addresses and availability.",
        "Rebalancing should occur only when a qualifying improvement exceeds the full cost of moving. A cooldown limits unnecessary turnover. Moves can be partial, and leaving capital in HYPE is a valid outcome.",
      ] },
      { h: "Evidence before scaling", p: [
        "The strategy should be evaluated against historical trades with realistic active-liquidity shares, entry and exit costs and final HYPE withdrawal value. Failed and abandoned pools must be included rather than selecting only successful survivors.",
        "Historical evaluation and a capped treasury-funded live trial serve different purposes. Neither justifies a guaranteed APY.",
      ] },
    ],
  },
  {
    slug: "withdrawals", title: "Deposits and withdrawals",
    summary: "Your shares, the HYPE reserve and what determines the amount available to redeem.",
    sections: [
      { h: "You choose the amount", p: [
        "You choose your deposit size and when to request redemption. All depositors share the same pool allocations and strategy settings; the vault is not a screen for choosing a separate personal pool.",
        "There is no requirement to buy or lock the HYDRA token to participate in the HYPE strategy.",
        "There is no configured deposit amount cap per customer or across the vault. The manager's percentage budgets govern strategy allocations, not customer deposits. Actual execution and liquidity still constrain which transactions can succeed.",
      ] },
      { h: "Proportional cash and position exits", p: [
        "Each redemption removes the corresponding proportion of LP units and idle tokens, sells that entitlement for HYPE and adds its cash share. It does not consume the remaining depositors’ reserve to avoid selling its own positions.",
        "Liquidity conditions, executable prices, network operation and the final contract process determine settlement. No fixed instant-withdrawal guarantee or final processing deadline has been established.",
      ] },
      { h: "Your redeemable value", p: [
        "The amount reflects your shares’ current HYPE value after applicable costs and fees. It can be above or below the original deposit. The fee schedule includes no separate HYDRA withdrawal service fee, but execution and gas are not the same as a service fee.",
        "You can select a HYPE amount, estimated gains or all available shares. A fresh executable quote shows the actual net amount and minimum. If a quote is unavailable, you can request all available shares using your own positive minimum; that records a request, not an immediate payment. Pending requests can be claimed, cancelled or given a new minimum under the contract rules.",
      ] },
      { h: "Network transfers are a separate step", p: [
        "Redeeming a position into HYPE on Elysium is different from bridging HYPE to another network. Bridge availability, costs and settlement periods are governed by the bridge used, not by HYDRA’s reserve.",
        "Check the Vault page for access and Contracts for official addresses and transaction availability.",
      ] },
    ],
  },
  {
    slug: "parameters", title: "Parameters and status",
    summary: "The fee schedule, allocation defaults and reference points for operational settings.",
    sections: [
      { h: "Fee and revenue schedule", p: ["Each percentage applies to the stated fee stream or qualifying gain. These allocations are not a fixed investment return."], table: {
        headers: ["Setting", "Value"], rows: [
          ["HYDRA token buy / sell tier", `${E.tokenTradeFee}% on each trade, including Montra’s fee components`],
          ["HYDRA’s Montra tax share distribution", `${E.platformShare}% platform / ${E.tokenHolderShare}% holders / ${E.buyAndBurnShare}% buy and burn / ${E.treasuryShare}% treasury`],
          ["Vault performance fee", `${E.performanceFee}% of realized HYPE proceeds above the redeemed shares’ allocated cost basis`],
          ["Collected performance fee distribution", `${E.performancePlatformShare}% platform / ${E.performanceHolderShare}% holders`],
          ["Separate deposit / withdrawal service fee", "None; execution and network costs can apply"],
        ],
      } },
      { h: "Strategy defaults", p: ["The minimum HYPE reserve is 30% of vault value. Exposure to one non-HYPE token is capped at 20% of vault value. These allocation limits are separate from the token revenue split."] },
      { h: "Operational configuration", p: [
        "The deployed basket is ATH, YTR, UNSEEN and LiquidV. The service permits up to 10% of current verified vault assets per investment and 70% of current assets allocated per UTC day, less prior and pending allocations, with 15 minutes between investments. Proposals leave headroom for price changes. New allocations must also preserve the 30% reserve.",
        "The minimum strategy trade is 0.001 HYPE, not a customer deposit minimum. Small aggregate balances remain in HYPE until trades are economical. The operator's Elysium execution gas budget is 0.01 HYPE per UTC day. HyperEVM sponsorship has one shared 0.03 HYPE daily cap across all sponsored jobs; adding gas does not increase it.",
        "These service budgets are not additional onchain restrictions on a stolen operator key. Contract controls, operator permissions and service limits are distinct. There is no automatic rotation into a different token basket.",
      ] },
    ],
  },
  {
    slug: "architecture", title: "Automation and accounting",
    summary: "The roles of vault shares, position management, the keeper and revenue distribution.",
    sections: [
      { h: "The vault and its shares", p: ["Vault accounting separates customer assets, reserve HYPE and liquidity positions. Proportional shares and HYPE-denominated per-share results keep deposits and withdrawals distinct from trading profits."] },
      { h: "Position management and pool approval", p: ["Position management covers opening, resizing and closing approved liquidity positions. Pool permissions and exposure limits define the allowed allocation. Exact permissions are established by contract configuration, with verified references listed in Contracts."] },
      { h: "The keeper", p: ["The execution model uses an off-chain service to read pool conditions and submit management transactions. It is not a person selecting a custom strategy for each depositor. Operator permissions and supported actions belong in the contract reference."] },
      { h: "Performance accounting", p: ["The vault records actual contributed HYPE as each account’s fee basis. A redemption removes the corresponding basis and charges only realized proceeds above it. The 70/30 platform/holder distribution applies only after the performance fee is calculated and collected."] },
      { h: "Revenue distribution", p: ["HYDRA’s share of Montra tax fees uses Montra’s recipient split. Vault performance fee proceeds form a separate holder reward stream, with separate funding and eligibility accounting. The two sources must remain distinguishable so the same HYPE is never counted twice. Availability is listed in Contracts."] },
    ],
  },
  {
    slug: "contracts", title: "Launch status and contracts",
    summary: "What is available today, followed by contract addresses, permissions and allocation controls.",
    sections: [
      { h: "Official addresses", p: [
        "The existing vault and strategy execute on Elysium, chain ID 99901. The HYDRA token is launched separately through Montra. No verified HYDRA token address is published here yet; a name or ticker does not establish one.",
      ], links: [
        { label: `Vault: ${V.vault}`, href: addressUrl(V.vault) },
        { label: `Strategy: ${V.strategy}`, href: addressUrl(V.strategy) },
        { label: `Assigned operator: ${V.operator}`, href: addressUrl(V.operator) },
        { label: `Platform fee wallet: ${V.platform}`, href: addressUrl(V.platform) },
        { label: `Manual holder fee wallet: ${V.holders}`, href: addressUrl(V.holders) },
      ] },
      { h: "Approved strategy basket", p: ["The deployed strategy uses the fixed ATH, YTR, UNSEEN and LiquidV basket. These are paired assets, not the HYDRA token. Inclusion does not guarantee returns or remove token risk."],
        links: APPROVED_BASKET.map(pool => ({ label: `${pool.symbol}: ${pool.token}`, href: addressUrl(pool.token) })) },
      { h: "Permissions and fee destinations", p: [
        "The owner can replace the operator and open or close deposits. The assigned dedicated operator can invest or return strategy liquidity within the deployed reserve, exposure and execution protections. It cannot redirect the immutable platform or holder performance fee recipients.",
        "Fee collection pays only the designated recipients. The holder recipient is a manual payout wallet; its balance does not establish automatic distributions. A compromised operator key can still cause harmful trades within contract permissions. No independent audit or guarantee against loss is claimed.",
      ] },
      { h: "What to verify", p: ["For the token, verify the HYPE pair, Montra tax fee tier, HYDRA recipient shares and holder payout configuration. For the vault, verify share accounting, pool permissions, fee rules, withdrawal handling and any administrative controls."] },
      { h: "Access and availability", p: [
        "The Vault page and the live status panel show current service readiness and whether deposits are open. A deployed contract is not proof that funding is open. Wallet connection only reveals your public address; each deposit, withdrawal or request requires explicit wallet approval.",
        "Closing new deposits does not close the contract's withdrawal paths. Settlement still depends on liquidity, your minimum and transaction delivery. The dashboard tracks HyperEVM posting and Elysium execution separately; only a successful Elysium execution changes vault ownership.",
      ] },
      { h: "Source repository", p: [
        "The HYDRA source repository on GitHub is private. Public visitors cannot read it without repository access and may see a page not found message. A GitHub account alone does not grant access.",
        "Source availability is separate from deployed contract availability. A repository link is not proof of deployed or working vault contracts, an audit or enabled financial transactions.",
      ], links: [{ label: "HYDRA source on GitHub, private repository", href: "https://github.com/HydraOnElysium/HydraFi" }] },
    ],
  },
  {
    slug: "risks", title: "Understanding the strategy",
    summary: "Read the purpose of the controls alongside the trade-offs of supplying liquidity.",
    sections: [
      { h: "What the controls do", p: ["Pool screening, a HYPE reserve, concentration limits and cost-aware rebalancing define a selective allocation policy. A decision ledger explains the reasoning behind allocations. Controls manage exposure; they do not insure a return."] },
      { h: "Liquidity has a different result from holding", p: ["An LP position exchanges inventory as traders swap. If the paired token falls, a position can accumulate that token and lose HYPE value despite collecting fees. A concentrated position can also move outside its active range and stop earning fees."] },
      { h: "Execution and technical dependencies", p: ["Strategy outcomes depend on pool liquidity, slippage, fees, contract correctness, automation and network availability. Difficult markets may make an exit slower or more expensive. Contract failures can cause loss. No independent audit is represented by this website."] },
      { h: "Token rewards are variable", p: ["Holder distributions depend on collected revenue and eligible balances. The token can fall in value by more than the rewards received. Treasury assets are not a guaranteed redemption backing or token-price floor, and customer deposits are not available to support the token price."] },
      { h: "Evaluate results in context", p: ["Compare net HYPE per share with simply holding HYPE, over the same period and after realistic costs. Example arithmetic and percentage allocations are not APY forecasts. Detailed live results should be reported only when actual positions and transactions exist."] },
    ],
  },
  {
    slug: "glossary", title: "Plain-language glossary",
    summary: "The terms used in HYDRA’s product, token and revenue model.",
    sections: [
      { h: "Trading pool and liquidity provider", p: ["A trading pool holds assets that people swap between. A liquidity provider supplies assets to a position and can receive a share of applicable trading fees, while taking exposure to changes in those assets."] },
      { h: "Vault and shares", p: ["The vault is the shared asset-management contract. Vault shares record a depositor’s proportional interest in its assets. They are different from the HYDRA token."] },
      { h: "HYDRA’s share of Montra tax fees", p: ["The part of the 3% Montra tax fees assigned to HYDRA’s chosen recipients. The 50/30/10/10 HYDRA split applies to this received share, not the whole trade or the full 3% tax."] },
      { h: "Redeemed share cost basis", p: ["The proportion of an account’s actual HYPE contributions allocated to the shares being redeemed. Only actual redemption proceeds above this amount incur the performance fee."] },
      { h: "Keeper and rebalancing", p: ["The keeper is the service that monitors and submits management transactions. Rebalancing means changing the sizes or selection of positions within the shared rules."] },
      { h: "Active liquidity", p: ["Liquidity currently in the price range used by a trade. A share of total pool value is not necessarily the same as a share of the active liquidity earning that trade’s LP fee."] },
      { h: "Treasury and protocol-owned capital", p: ["Assets owned by HYDRA itself, funded separately from customer deposits. Investing treasury capital in the product does not make customer assets available for team spending."] },
      { h: "Revenue share versus APY", p: ["A revenue share divides money actually collected. APY describes an annualized investment return. A 30% share of fees is not a 30% annual return."] },
    ],
  },
];
