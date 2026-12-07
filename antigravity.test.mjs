import assert from "node:assert/strict";
import test from "node:test";
import { antigravityWindows } from "./antigravity.ts";

test("reads the actual remaining fraction for each Antigravity quota group", () => {
  const reset = "2026-12-14T10:30:00Z";
  const data = { groups: [{ name: "Gemini Models", buckets: [
    { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.25, reset_time: reset },
    { id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
    { id: "unknown", window: "custom", remaining_fraction: null },
  ] }] };
  assert.deepEqual(antigravityWindows({ command: { data } }), [
    { model: "Gemini Models", kind: "weekly", label: "weekly", usedPercent: 75, resetsAt: reset },
    { model: "Gemini Models", kind: "5h", label: "5h", usedPercent: 0, resetsAt: null },
  ]);
});
