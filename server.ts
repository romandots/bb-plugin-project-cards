import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const sdkTimeoutMs = 25_000;

const windowSchema = z.object({
  kind: z.string().default("custom"),
  model: z.string().nullable().default(null),
  label: z.string().min(1),
  usedPercent: z.number().nonnegative(),
  resetsAt: z.iso.datetime({ offset: true }).nullable().catch(null),
});

const providerSchema = z.strictObject({
  providerId: z.string().min(1),
  label: z.string().min(1),
  windows: z.array(windowSchema).min(1),
});

export const rpcContract = defineRpcContract({
  getProviderLimits: {
    input: z.strictObject({}),
    output: z.strictObject({ providers: z.array(providerSchema) }),
  },
});

type LimitsResponse = { providers: z.infer<typeof providerSchema>[] };

export default function plugin(bb: BbPluginApi) {
  const lifecycle = new AbortController();
  let inFlight: Promise<LimitsResponse> | undefined;

  bb.onDispose(() => lifecycle.abort());

  async function readLimits(): Promise<LimitsResponse> {
    const signal = AbortSignal.any([lifecycle.signal, AbortSignal.timeout(sdkTimeoutMs)]);
    const { primaryHostId: hostId } = await bb.sdk.system.config({ signal });
    if (!hostId) return { providers: [] };

    const [catalog, usage] = await Promise.all([
      bb.sdk.providers.list({ hostId, capability: "usage", signal }),
      bb.sdk.system.usageLimits({ hostId, signal }),
    ]);

    const providers: LimitsResponse["providers"] = [];
    for (const provider of catalog) {
      const reading = usage[provider.id];
      if (!provider.available || reading?.status !== "ok") continue;

      const windows = [];
      for (const window of reading.windows) {
        const parsed = windowSchema.safeParse(window);
        if (parsed.success) windows.push(parsed.data);
      }
      if (windows.length > 0) {
        providers.push({ providerId: provider.id, label: provider.displayName, windows });
      }
    }
    return { providers };
  }

  bb.rpc.register(rpcContract, {
    getProviderLimits() {
      inFlight ??= readLimits().finally(() => { inFlight = undefined; });
      return inFlight;
    },
  });
}
