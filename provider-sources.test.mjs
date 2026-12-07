import assert from "node:assert/strict";
import test from "node:test";
import plugin from "./dist/server.js";

test("aggregates custom BB sources and model groups without losing healthy readings", async () => {
  const hostId = "selected";
  const accountKey = "private-account-scope";
  const failed = "offline";
  const published = ["custom-provider", "pool", failed];
  const scope = { kind: "host", hostId };
  const inventory = [
    { id: "first-account", providerId: "custom", label: "Custom", scope },
    { id: "other-machine", providerId: "custom", label: "Custom", scope: { kind: "host", hostId: "other" } },
  ];
  const reads = [];
  let rpc;
  plugin({
    onDispose() {},
    rpc: { register(_, handlers) { rpc = handlers; } },
    hosts: { experimental_client: () => ({ call: async (method, _, options) => {
      assert.equal(options.hostId, hostId);
      assert.equal(method, "piLimits");
      return [{ providerId: "pi/vendor", label: "Pi · Vendor", windows: [
        { kind: "weekly", model: null, label: "Week", usedPercent: 10, resetsAt: null },
      ] }];
    } }) },
    sdk: {
      system: { config: async () => ({ primaryHostId: hostId }) },
      providers: { list: async () => [{ id: "pi", displayName: "Pi", available: true }] },
      plugins: {
        experimental_discoverRpc: async () => published.map(pluginId => ({ pluginId })),
        callRpc: async ({ method, pluginId, input, outputSchema }) => {
          if (pluginId === failed) throw Error("unavailable");
          if (method.endsWith("listResources")) return outputSchema.parse({ resources: pluginId === "pool"
            ? [{ ...inventory[0], id: "pooled", scope: { kind: "shared" } }] : inventory });
          reads.push(input.resourceId);
          const pooled = pluginId === "pool";
          return outputSchema.parse({ accountKey, observedAt: pooled ? 1 : 2, usage: {
            status: "ok", windows: [
              { id: "weekly", kind: "weekly", model: "custom-model", label: "Week", usedPercent: pooled ? 19 : 24, resetsAt: null },
              { id: "broken", kind: "weekly", model: "broken", label: "Week", usedPercent: null },
            ],
          } });
        },
      },
    },
  });
  const { providers } = await rpc.getProviderLimits();
  assert.deepEqual(reads.sort(), ["first-account", "pooled"]);
  assert.deepEqual(providers.map(p => [p.label, p.windows.length, p.windows[0].usedPercent]),
    [["Custom", 1, 24], ["Pi · Vendor", 1, 10]]);
  assert.ok(!JSON.stringify(providers).includes(accountKey));
});
