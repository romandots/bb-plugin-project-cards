import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { experimental_defineHostEntry } from "@get-bb/plugin-sdk";
import { antigravityWindows } from "./antigravity";
import { hostContract } from "./limits-contract";
import { readPiLimits } from "./pi-limits";

const run = promisify(execFile);

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    piLimits: (_, { signal }) => readPiLimits(signal),
    async antigravityLimits(_, { signal }) {
      try {
        const { stdout } = await run("agy", ["usage", "--json"], {
          signal,
          timeout: 15_000,
          maxBuffer: 512 * 1024,
        });
        return antigravityWindows(JSON.parse(stdout));
      } catch {
        signal.throwIfAborted();
        // CLI errors can include account details. Keep them on the host.
        return [];
      }
    },
  },
});
