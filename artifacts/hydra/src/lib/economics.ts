/** Agreed product terms for the launch design, not deployed contract settings. */
export const ECONOMICS = {
  tokenTradeFee: 3,
  creatorBeforeLp: 2.6,
  creatorAfterLp: 2.1,
  montraProtocol: 0.4,
  lpFeeAfterActivation: 0.5,
  platformShare: 50,
  tokenHolderShare: 30,
  buyAndBurnShare: 10,
  treasuryShare: 10,
  performanceFee: 10,
  performancePlatformShare: 70,
  performanceHolderShare: 30,
} as const;

export function splitPerformanceGain(qualifyingGain: number) {
  const fee = qualifyingGain * ECONOMICS.performanceFee / 100;
  const holders = fee * ECONOMICS.performanceHolderShare / 100;
  return { depositors: qualifyingGain - fee, fee, holders, platform: fee - holders };
}

export function splitCreatorRevenue(creatorRevenue: number) {
  return {
    platform: creatorRevenue * ECONOMICS.platformShare / 100,
    holders: creatorRevenue * ECONOMICS.tokenHolderShare / 100,
    buyAndBurn: creatorRevenue * ECONOMICS.buyAndBurnShare / 100,
    treasury: creatorRevenue * ECONOMICS.treasuryShare / 100,
  };
}
