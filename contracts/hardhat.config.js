export default {
  networks: {
    local: {
      type: "edr-simulated",
      chainType: "l1",
      chainId: 31337,
      hardfork: "cancun",
    },
    montraFork: {
      type: "edr-simulated",
      chainType: "l1",
      chainId: 99901,
      hardfork: "cancun",
      forking: { url: "https://rpc.montramarkets.xyz" },
    },
  },
};
