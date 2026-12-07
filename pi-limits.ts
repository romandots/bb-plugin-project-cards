import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { ProviderLimits } from "./limits-contract";

const run = promisify(execFile);
const provider = "kimi-coding";
const defaultBase = "https://api.kimi.com/coding/v1";
const kimiBaseUrl = z.enum([defaultBase, "https://api.kimi.ai/coding/v1"]);

// Only resolve Pi credentials when the whole route uses Kimi's own origin.
// Custom models, gateways and authentication overrides can belong to another account.
const kimiConfig = z.strictObject({
  name: z.string().optional(),
  baseUrl: kimiBaseUrl.optional(),
  apiKey: z.string().refine(key => !key.startsWith("!")).optional(),
});
const piConfig = z.object({
  providers: z.object({ [provider]: kimiConfig.optional() }).optional(),
});

async function usageUrl(): Promise<string | null> {
  const oauthHost = process.env.KIMI_CODE_OAUTH_HOST || process.env.KIMI_OAUTH_HOST;
  if (oauthHost && !["https://auth.kimi.com", "https://auth.kimi.ai"].includes(oauthHost)) return null;
  const directory = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
  if (!isAbsolute(directory)) return null;
  try {
    const config = piConfig.safeParse(JSON.parse(await readFile(join(directory, "models.json"), "utf8")));
    if (!config.success) return null;
    return (config.data.providers?.[provider]?.baseUrl ?? defaultBase) + "/usages";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaultBase + "/usages";
    return null;
  }
}

const quotaFields = [
  ["limit_5h", "five-hour", "5 часов"],
  ["limit_7d", "weekly", "Неделя"],
  ["limit_month_total", "monthly", "Месяц · общий лимит"],
  ["limit_month_code", "monthly", "Месяц · код"],
] as const;

const quotaEntry = z.object({
  used_ratio: z.union([z.number(), z.string().trim().min(1)]).pipe(z.coerce.number<string | number>().nonnegative()),
  reset_time: z.iso.datetime({ offset: true }).nullable().catch(null),
});

export function kimiWindows(input: unknown): ProviderLimits["windows"] {
  const payload = z.object({ usages: z.record(z.string(), z.unknown()) }).safeParse(input);
  if (!payload.success) return [];
  return quotaFields.flatMap(([key, kind, label]) => {
    const entry = quotaEntry.safeParse(payload.data.usages[key]);
    if (!entry.success) return [];
    const usedPercent = entry.data.used_ratio * 100;
    if (!Number.isFinite(usedPercent)) return [];
    return [{ kind, label, model: null, usedPercent, resetsAt: entry.data.reset_time }];
  });
}

export async function readPiLimits(signal: AbortSignal): Promise<ProviderLimits[]> {
  try {
    const url = await usageUrl();
    if (!url) return [];
    const { stdout } = await run("pi", [
      "auth", "check", "--provider", provider, "--json", "--credentials", "--no-refresh",
    ], { signal, timeout: 8_000, maxBuffer: 32 * 1024, cwd: homedir() });
    const auth = z.object({
      provider: z.literal(provider), status: z.literal("ready"), credentials: z.string().min(1),
    }).safeParse(JSON.parse(stdout));
    if (!auth.success) return [];
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${auth.data.credentials}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    });
    if (!response.ok) return [];
    const windows = kimiWindows(await response.json());
    return windows.length ? [{ providerId: "pi/kimi-coding", label: "Pi · Kimi Code", windows }] : [];
  } catch {
    signal.throwIfAborted();
    // Neither credential command output nor provider errors should leave this host.
    return [];
  }
}
