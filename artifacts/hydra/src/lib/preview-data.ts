export type Risk = "moderate" | "elevated" | "excluded";
export type PreviewPool = {
  id: string; pair: string; category: string; risk: Risk; status: "Candidate" | "Under review" | "Excluded";
  color: string; reason: string; checks: [string, boolean | null][];
};

export const POOLS: PreviewPool[] = [
  { id: "core-hype-usdc", pair: "HYPE / USDC", category: "Core", risk: "moderate", status: "Candidate", color: "hsl(158 78% 72%)",
    reason: "An example of a deep, consistently traded HYPE pair, subject to the 20% cap on exposure to any one non-HYPE asset.",
    checks: [["Contains HYPE", true], ["Sustained depth and volume", true], ["Paired token reviewed", true], ["Within exposure cap", true]] },
  { id: "lst-khype-hype", pair: "kHYPE / HYPE", category: "Liquid staking", risk: "moderate", status: "Candidate", color: "hsl(172 50% 48%)",
    reason: "Correlated pair with lower expected price divergence. Depeg risk of the staking token is the main consideration.",
    checks: [["Contains HYPE", true], ["Sustained depth and volume", true], ["Paired token reviewed", true], ["Within exposure cap", true]] },
  { id: "ecosystem-kntq-hype", pair: "KNTQ / HYPE", category: "Ecosystem", risk: "elevated", status: "Under review", color: "hsl(140 30% 50%)",
    reason: "Active ecosystem pair with uneven depth. A candidate for a small allocation only if depth holds across the observation window.",
    checks: [["Contains HYPE", true], ["Sustained depth and volume", null], ["Paired token reviewed", null], ["Within exposure cap", true]] },
  { id: "rejected-thin-hype", pair: "THIN / HYPE", category: "New listing", risk: "excluded", status: "Excluded", color: "hsl(8 70% 58%)",
    reason: "Recently launched token with thin liquidity. Excluded regardless of advertised fee rate, because exits could not be made at a reasonable cost.",
    checks: [["Contains HYPE", true], ["Sustained depth and volume", false], ["Paired token reviewed", false], ["Within exposure cap", true]] },
];

export type PreviewEntry = { id: string; type: "Screen" | "Allocate" | "Rebalance" | "Hold" | "Exclude"; title: string; detail: string };

export const ENTRIES: PreviewEntry[] = [
  { id: "e3", type: "Hold", title: "Lower volume, no switch", detail: "Activity in HYPE / USDC declined. No qualifying alternative offered an improvement after execution costs, so the allocation was left unchanged." },
  { id: "e1", type: "Screen", title: "Eligibility assessment", detail: "Four HYPE pools assessed against depth, volume consistency and token review. Two candidates, one under review, one excluded." },
  { id: "e2", type: "Allocate", title: "Initial allocation within limits", detail: "Reserve held above the 30% minimum. Remaining capital split across candidate pools with no paired token above 20% of vault value." },
  { id: "e4", type: "Rebalance", title: "Partial move between candidates", detail: "A portion of one position moved to a steadier candidate after the expected benefit exceeded exit and entry costs. Cooldown started." },
  { id: "e5", type: "Exclude", title: "New listing rejected", detail: "THIN / HYPE failed the depth requirement. Not eligible regardless of its advertised fee rate." },
];
