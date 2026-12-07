import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const windowSchema = z.object({
  kind: z.string().default("custom"),
  model: z.string().nullable().default(null),
  label: z.string().min(1),
  usedPercent: z.number().nonnegative(),
  resetsAt: z.iso.datetime({ offset: true }).nullable().catch(null),
});

export const providerSchema = z.strictObject({
  providerId: z.string().min(1),
  label: z.string().min(1),
  windows: z.array(windowSchema).min(1),
});

export type ProviderLimits = z.infer<typeof providerSchema>;

export const hostContract = defineRpcContract({
  piLimits: {
    input: z.strictObject({}),
    output: z.array(providerSchema),
  },
  antigravityLimits: {
    input: z.strictObject({}),
    output: z.array(windowSchema),
  },
});
