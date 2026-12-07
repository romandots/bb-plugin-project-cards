import { z } from "zod";
import type { ProviderLimits } from "./limits-contract";

const usageSchema = z.object({
  command: z.object({ data: z.object({ groups: z.array(z.unknown()) }) }),
});
const groupSchema = z.object({ name: z.string().min(1), buckets: z.array(z.unknown()) });
const bucketSchema = z.object({
  id: z.string().min(1),
  window: z.string().min(1),
  remaining_fraction: z.number().min(0).max(1),
  reset_time: z.iso.datetime({ offset: true }).nullable().catch(null),
});

export function antigravityWindows(payload: unknown): ProviderLimits["windows"] {
  const { command } = usageSchema.parse(payload);
  const windows: ProviderLimits["windows"] = [];
  for (const rawGroup of command.data.groups) {
    const group = groupSchema.safeParse(rawGroup);
    if (!group.success) continue;
    for (const rawBucket of group.data.buckets) {
      const parsed = bucketSchema.safeParse(rawBucket);
      if (!parsed.success) continue;
      const bucket = parsed.data;
      windows.push({
        model: group.data.name,
        kind: bucket.window,
        label: bucket.window,
        usedPercent: (1 - bucket.remaining_fraction) * 100,
        resetsAt: bucket.reset_time && Date.parse(bucket.reset_time) > 0 ? bucket.reset_time : null,
      });
    }
  }
  return windows;
}
