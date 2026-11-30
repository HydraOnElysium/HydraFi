/**
 * Publish only independently verified HYDRA addresses and payout records here.
 * A documented Montra feature is not proof that HYDRA is configured to use it.
 * Null means unreported, not zero. Do not substitute illustrative fee examples.
 */
type RewardAmounts = {
  collectedHype: number | null;
  allocatedHype: number | null;
  paidHype: number | null;
};

type TokenRewards = {
  verifiedTokenAddress: string | null;
  montraTokenUrl: string | null;
  distributionsUrl: string | null;
  montraDocsUrl: string;
  trading: RewardAmounts;
  vault: RewardAmounts & { status: "Planned" };
};

export const TOKEN_REWARDS: TokenRewards = {
  verifiedTokenAddress: null,
  montraTokenUrl: null,
  distributionsUrl: null,
  montraDocsUrl: "https://montramarkets.xyz/docs/holders",
  trading: {
    collectedHype: null,
    allocatedHype: null,
    paidHype: null,
  },
  vault: {
    status: "Planned",
    collectedHype: null,
    allocatedHype: null,
    paidHype: null,
  },
};
