import assert from "node:assert/strict";
import test from "node:test";
import {
  GATEWAY_PROBE_ADDRESS, GATEWAY_PROBE_DATA, GATEWAY_PROBE_RESULT, isGatewayProbe,
} from "../src/gateway-identity";
import { setupElysium } from "../src/browser";

test("wallets that block custom RPC namespaces can verify the gateway without signing", async () => {
  const methods: string[] = [];
  await setupElysium({
    async request({ method, params }) {
      methods.push(method);
      if (method === "eth_chainId") return "0x1863d";
      if (method === "eth_call") {
        assert.ok(isGatewayProbe(params!));
        return GATEWAY_PROBE_RESULT;
      }
      throw new Error("Unsupported wallet method");
    },
  }, "https://example.com/api/hydra/chain/rpc");
  assert.deepEqual(methods, ["eth_chainId", "eth_call"]);
});

test("the gateway probe only matches its exact read-only request", () => {
  const call = { to: GATEWAY_PROBE_ADDRESS, data: GATEWAY_PROBE_DATA };
  assert.ok(isGatewayProbe([call, "latest"]));
  assert.ok(isGatewayProbe([call, "0x20fab1"]));
  assert.ok(isGatewayProbe([call]));
  assert.ok(isGatewayProbe([{ to: call.to, input: call.data }, "0x20fab1"]));
  assert.ok(!isGatewayProbe([{ ...call, input: "0x12345678" }, "latest"]));
  assert.ok(!isGatewayProbe([{ ...call, value: "0x1" }, "latest"]));
  assert.ok(!isGatewayProbe([{ ...call, data: "0x" }, "latest"]));
  assert.ok(!isGatewayProbe([{ ...call, to: "0x0000000000000000000000000000000000000000" }, "latest"]));
  assert.ok(!isGatewayProbe([call, "pending"]));
  assert.ok(!isGatewayProbe([call, "latest", {}]));
});

test("wallet setup succeeds when MetaMask rewrites latest to a numbered block", async () => {
  const methods: string[] = [];
  await setupElysium({
    async request({ method, params }) {
      methods.push(method);
      if (method === "eth_chainId") return "0x1863d";
      if (method === "eth_call") {
        const forwarded = [params![0], "0x20fab1"];
        assert.ok(isGatewayProbe(forwarded));
        return GATEWAY_PROBE_RESULT;
      }
      throw new Error("Unexpected wallet request");
    },
  }, "https://example.com/api/hydra/chain/rpc");
  assert.deepEqual(methods, ["eth_chainId", "eth_call"]);
});

test("failed gateway setup reports the actual read instead of hiding it", async () => {
  await assert.rejects(setupElysium({
    async request({ method }) {
      if (method === "eth_chainId") return "0x1863d";
      if (method === "eth_call") return "0x";
      return null;
    },
  }, "https://example.com/api/hydra/chain/rpc"), /RPC read returned 0x/);
});
