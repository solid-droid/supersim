import type { PluginEntry } from "@sq/sim-core";
import { policyPlugin } from "@sq/sim-plugin-policy";

/**
 * Plugins in the headless server build. Only plugins with `runs: "server" | "both"` belong here, and this file must
 * never import client plugins: bundlers follow their `import()` calls and would pull three.js into the server.
 */
export const SERVER_PLUGINS: readonly PluginEntry[] = [policyPlugin];
