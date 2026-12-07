import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { hostContract, providerSchema, windowSchema, type ProviderLimits } from "./limits-contract";

const sdkTimeoutMs = 25_000;
const listMethod = "provider-usage.v1.listResources";
const getMethod = "provider-usage.v1.getResource";

const inventorySchema = z.object({
  resources: z.array(z.object({
    id: z.string().min(1),
    providerId: z.string().min(1),
    label: z.string().min(1),
    scope: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("host"), hostId: z.string() }),
      z.object({ kind: z.literal("shared") }),
    ]),
  })),
});
const publishedWindowSchema = windowSchema.extend({ id: z.string().min(1) });
const readingSchema = z.object({
  accountKey: z.string().nullish(),
  observedAt: z.number().int().nonnegative().nullable(),
  usage: z.object({ status: z.string(), windows: z.array(z.unknown()).optional() }),
});

export const rpcContract = defineRpcContract({
  getProviderLimits: {
    input: z.strictObject({}),
    output: z.strictObject({ providers: z.array(providerSchema) }),
  },
});

type LimitsResponse = { providers: ProviderLimits[] };

type AccountReading = {
  key: string;
  observedAt: number;
  limits: Omit<ProviderLimits, "windows"> & { windows: z.infer<typeof publishedWindowSchema>[] };
  hostProviderId?: string;
};

// One offline source must not discard healthy accounts. Total collection failure
// still reaches the sidebar's unavailable state.
async function collect<T>(jobs: Promise<T[]>[]): Promise<T[]> {
  const results = await Promise.allSettled(jobs);
  if (results.length && results.every(result => result.status === "rejected")) {
    throw new Error("Provider limits unavailable");
  }
  return results.flatMap(result => result.status === "fulfilled" ? result.value : []);
}

export default function plugin(bb: BbPluginApi) {
  const lifecycle = new AbortController();
  const host = bb.hosts.experimental_client({ contract: hostContract });
  let inFlight: Promise<LimitsResponse> | undefined;
  bb.onDispose(() => lifecycle.abort());

  async function readPublished(hostId: string, signal: AbortSignal): Promise<AccountReading[]> {
    const sources = await bb.sdk.plugins.experimental_discoverRpc({ method: listMethod, signal });
    return collect(sources.map(async ({ pluginId }) => {
      const { resources } = await bb.sdk.plugins.callRpc({
        pluginId, method: listMethod, input: {}, outputSchema: inventorySchema, signal,
      });
      const relevant = resources.filter(({ scope }) => scope.kind === "shared" || scope.hostId === hostId);
      return collect(relevant.map(async resource => {
        const { accountKey, observedAt, usage } = await bb.sdk.plugins.callRpc({
          pluginId, method: getMethod,
          input: { resourceId: resource.id, refresh: false }, outputSchema: readingSchema, signal,
        });
        if (usage.status !== "ok") return [];
        const windows = (usage.windows ?? []).flatMap(window => {
          const parsed = publishedWindowSchema.safeParse(window);
          return parsed.success ? [parsed.data] : [];
        });
        if (!windows.length) return [];
        return [{
          key: accountKey ? JSON.stringify(["account", accountKey]) : JSON.stringify(["resource", pluginId, resource.id]),
          observedAt: observedAt ?? 0,
          limits: { providerId: resource.providerId, label: resource.label, windows },
          hostProviderId: resource.scope.kind === "host" ? resource.providerId : undefined,
        }];
      }));
    }));
  }

  async function readHost(hostId: string, signal: AbortSignal): Promise<ProviderLimits[]> {
    const catalog = await bb.sdk.providers.list({ hostId, signal });
    const jobs: Promise<ProviderLimits[]>[] = [];
    for (const provider of catalog) {
      if (!provider.available) continue;
      if (provider.id === "acp-antigravity") {
        jobs.push(host.call("antigravityLimits", {}, { hostId, signal }).then(windows =>
          windows.length ? [{ providerId: provider.id, label: provider.displayName, windows }] : []));
      }
      if (provider.id === "pi") jobs.push(host.call("piLimits", {}, { hostId, signal }));
    }
    return collect(jobs);
  }

  async function readLimits(): Promise<LimitsResponse> {
    const signal = AbortSignal.any([lifecycle.signal, AbortSignal.timeout(sdkTimeoutMs)]);
    const { primaryHostId: hostId } = await bb.sdk.system.config({ signal });
    if (!hostId) return { providers: [] };

    const [published, local] = await Promise.allSettled([readPublished(hostId, signal), readHost(hostId, signal)]);
    lifecycle.signal.throwIfAborted();
    if ((published.status === "rejected" || local.status === "rejected") &&
        !(published.status === "fulfilled" && published.value.length) &&
        !(local.status === "fulfilled" && local.value.length)) {
      throw new Error("Provider limits unavailable");
    }
    const accounts = new Map<string, AccountReading[]>();
    const publishedHost = new Set<string>();
    if (published.status === "fulfilled") {
      for (const reading of published.value) {
        if (reading.hostProviderId) publishedHost.add(reading.hostProviderId);
        const existing = accounts.get(reading.key);
        if (existing) existing.push(reading);
        else accounts.set(reading.key, [reading]);
      }
    }

    const providers: ProviderLimits[] = [];
    for (const readings of accounts.values()) {
      // Keep source display order but prefer the newest observation of each window.
      const { providerId, label } = readings[0].limits;
      const windows = new Map<string, ProviderLimits["windows"][number]>();
      for (const { limits } of readings.sort((a, b) => b.observedAt - a.observedAt)) {
        for (const { id, ...window } of limits.windows) {
          const windowKey = JSON.stringify([id, window.model]);
          if (!windows.has(windowKey)) windows.set(windowKey, window);
        }
      }
      providers.push({ providerId, label, windows: Array.from(windows.values()) });
    }
    if (local.status === "fulfilled") {
      providers.push(...local.value.filter(group => !publishedHost.has(group.providerId)));
    }
    // Neither source-local resource IDs nor issuer account keys belong in the client.
    return { providers: providers.map((group, index) => ({ ...group, providerId: `group-${index}` })) };
  }

  bb.rpc.register(rpcContract, {
    getProviderLimits() {
      inFlight ??= readLimits().finally(() => { inFlight = undefined; });
      return inFlight;
    },
  });
}
