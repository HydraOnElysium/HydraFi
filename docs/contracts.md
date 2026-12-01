# Launch status and contracts

What is available today, followed by contract addresses, permissions and allocation controls.

[Documentation index](README.md)

## Official addresses

The existing vault and strategy execute on Elysium, chain ID 99901. The HYDRA token is launched separately through Montra. No verified HYDRA token address is published here yet; a name or ticker does not establish one.

[Vault: 0x1837b6eA2E8432c04C0a6Bf2ddd6dD16f43988a9](https://elysium.kinetiq.xyz/address/0x1837b6eA2E8432c04C0a6Bf2ddd6dD16f43988a9)

[Strategy: 0x2E278f313EA37A456932c14d6d893CB477FF3b5A](https://elysium.kinetiq.xyz/address/0x2E278f313EA37A456932c14d6d893CB477FF3b5A)

[Assigned operator: 0x4B514f580BCD01EBec2EDa53616DC9Ca61aF5f93](https://elysium.kinetiq.xyz/address/0x4B514f580BCD01EBec2EDa53616DC9Ca61aF5f93)

[Platform fee wallet: 0xC0553d2A1Db9926b88FF1406f41419D3218E1B3B](https://elysium.kinetiq.xyz/address/0xC0553d2A1Db9926b88FF1406f41419D3218E1B3B)

[Manual holder fee wallet: 0x00439157cA8a6948Ab5cca4512c9591A1109bC91](https://elysium.kinetiq.xyz/address/0x00439157cA8a6948Ab5cca4512c9591A1109bC91)

## Approved strategy basket

The deployed strategy uses the fixed ATH, YTR, UNSEEN and LiquidV basket. These are paired assets, not the HYDRA token. Inclusion does not guarantee returns or remove token risk.

[ATH: 0x0bac12a9e7ff67ab697b14c546a54e2f8624272b](https://elysium.kinetiq.xyz/address/0x0bac12a9e7ff67ab697b14c546a54e2f8624272b)

[YTR: 0x5ebd8efb0ff0387702365ec0baccda20621f54eb](https://elysium.kinetiq.xyz/address/0x5ebd8efb0ff0387702365ec0baccda20621f54eb)

[UNSEEN: 0x6d1523348ad84210ee51d08676618ff5dd2b2819](https://elysium.kinetiq.xyz/address/0x6d1523348ad84210ee51d08676618ff5dd2b2819)

[LiquidV: 0xd12609ddb1cd18280c7c14fb2cb5091cfea37f2d](https://elysium.kinetiq.xyz/address/0xd12609ddb1cd18280c7c14fb2cb5091cfea37f2d)

## Permissions and fee destinations

The owner can replace the operator and open or close deposits. The assigned dedicated operator can invest or return strategy liquidity within the deployed reserve, exposure and execution protections. It cannot redirect the immutable platform or holder performance fee recipients.

Fee collection pays only the designated recipients. The holder recipient is a manual payout wallet; its balance does not establish automatic distributions. A compromised operator key can still cause harmful trades within contract permissions. No independent audit or guarantee against loss is claimed.

## What to verify

For the token, verify the HYPE pair, Montra tax fee tier, HYDRA recipient shares and holder payout configuration. For the vault, verify share accounting, pool permissions, fee rules, withdrawal handling and any administrative controls.

## Access and availability

The Vault page and the live status panel show current service readiness and whether deposits are open. A deployed contract is not proof that funding is open. Wallet connection only reveals your public address; each deposit, withdrawal or request requires explicit wallet approval.

Closing new deposits does not close the contract's withdrawal paths. Settlement still depends on liquidity, your minimum and transaction delivery. The dashboard tracks HyperEVM posting and Elysium execution separately; only a successful Elysium execution changes vault ownership.

## Source repository

The HYDRA source repository on GitHub is private. Public visitors cannot read it without repository access and may see a page not found message. A GitHub account alone does not grant access.

Source availability is separate from deployed contract availability. A repository link is not proof of deployed or working vault contracts, an audit or enabled financial transactions.

[HYDRA source on GitHub, private repository](https://github.com/HydraOnElysium/HydraFi)

