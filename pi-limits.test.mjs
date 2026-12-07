import assert from "node:assert/strict";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { kimiWindows, readPiLimits } from "./pi-limits.ts";

test("Kimi produces independent reported windows and preserves an explicit zero", () => {
  const windows = kimiWindows({ usages: {
    limit_5h: { used_ratio: "0.25", reset_time: "2026-12-07T12:00:00Z" },
    limit_7d: { used_ratio: 0 },
    limit_month_total: { used_ratio: "" },
    limit_month_code: { used_ratio: null },
  } });
  assert.deepEqual(windows.map(w => [w.kind, w.usedPercent, w.resetsAt]), [
    ["five-hour", 25, "2026-12-07T12:00:00Z"], ["weekly", 0, null],
  ]);
  assert.deepEqual(kimiWindows({}), []);
});

test("custom Kimi gateways are excluded before Pi credential resolution", async t => {
  const directory = await mkdtemp(join(tmpdir(), "bb-pi-limits-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const pi = join(directory, "pi");
  const marker = join(directory, "invoked");
  await writeFile(pi, '#!/bin/sh\ntouch "$PI_CODING_AGENT_DIR/invoked"\n', { mode: 0o700 });
  const previousPath = process.env.PATH;
  const previousDir = process.env.PI_CODING_AGENT_DIR;
  t.after(() => {
    process.env.PATH = previousPath;
    if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousDir;
  });
  process.env.PATH = directory + ":" + previousPath;
  process.env.PI_CODING_AGENT_DIR = directory;
  await writeFile(join(directory, "models.json"), JSON.stringify({
    providers: { "kimi-coding": { baseUrl: "https://gateway.example/coding/v1" } },
  }));
  assert.deepEqual(await readPiLimits(AbortSignal.timeout(1_000)), []);
  await assert.rejects(access(marker), { code: "ENOENT" });
});
