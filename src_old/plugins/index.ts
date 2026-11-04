import type { PluginEntry } from "@sim/core";

// 1. Environment & Rendering
export { renderPlugin } from "./render/index.ts";
export { worldPlugin } from "./world/index.ts";
export { skyPlugin } from "./sky/index.ts";
export { lookPlugin } from "./look/index.ts";
export { cameraPlugin } from "./camera/index.ts";
export { terrainPlugin } from "./terrain/index.ts";
export { groundPlugin } from "./ground/index.ts";
export { waterPlugin } from "./water/index.ts";

// 2. Procedural World Building & Brushes
export { buildPlugin } from "./build/index.ts";
export { brushesPlugin } from "./brushes/index.ts";
export { gmPlugin } from "./gm/index.ts";
export { wallPlugin } from "./wall/index.ts";
export { agePlugin } from "./age/index.ts";
export { propsPlugin } from "./props/index.ts";
export { workbenchPlugin } from "./workbench/index.ts";

// 3. Simulation & Gameplay
export { lifePlugin } from "./life/index.ts";
export { playerPlugin } from "./player/index.ts";
export { mindPlugin } from "./mind/index.ts";
export { combatPlugin } from "./combat/index.ts";
export { fieldsPlugin } from "./fields/index.ts";
export { zonesPlugin } from "./zones/index.ts";
export { graphPlugin } from "./graph/index.ts";

// 4. System, Networking & AI
export { policyPlugin } from "./policy/index.ts";
export { publishPlugin } from "./publish/index.ts";
export { filesPlugin } from "./files/index.ts";
export { mcpPlugin } from "./mcp/index.ts";
export { assistantPlugin } from "./assistant/index.ts";

import { agePlugin } from "./age/index.ts";
import { assistantPlugin } from "./assistant/index.ts";
import { brushesPlugin } from "./brushes/index.ts";
import { buildPlugin } from "./build/index.ts";
import { cameraPlugin } from "./camera/index.ts";
import { combatPlugin } from "./combat/index.ts";
import { fieldsPlugin } from "./fields/index.ts";
import { filesPlugin } from "./files/index.ts";
import { gmPlugin } from "./gm/index.ts";
import { graphPlugin } from "./graph/index.ts";
import { groundPlugin } from "./ground/index.ts";
import { lifePlugin } from "./life/index.ts";
import { lookPlugin } from "./look/index.ts";
import { mcpPlugin } from "./mcp/index.ts";
import { mindPlugin } from "./mind/index.ts";
import { playerPlugin } from "./player/index.ts";
import { policyPlugin } from "./policy/index.ts";
import { propsPlugin } from "./props/index.ts";
import { publishPlugin } from "./publish/index.ts";
import { renderPlugin } from "./render/index.ts";
import { skyPlugin } from "./sky/index.ts";
import { terrainPlugin } from "./terrain/index.ts";
import { wallPlugin } from "./wall/index.ts";
import { waterPlugin } from "./water/index.ts";
import { workbenchPlugin } from "./workbench/index.ts";
import { worldPlugin } from "./world/index.ts";
import { zonesPlugin } from "./zones/index.ts";

/** Environment and 3D rendering plugins. */
export const ENVIRONMENT_PLUGINS: readonly PluginEntry[] = [
  renderPlugin,
  worldPlugin,
  skyPlugin,
  lookPlugin,
  cameraPlugin,
  terrainPlugin,
  groundPlugin,
  waterPlugin,
];

/** World building, brush and tool editing plugins. */
export const BUILD_PLUGINS: readonly PluginEntry[] = [
  buildPlugin,
  brushesPlugin,
  gmPlugin,
  wallPlugin,
  agePlugin,
  propsPlugin,
  workbenchPlugin,
];

/** Entity simulation, player control, and gameplay plugins. */
export const SIMULATION_PLUGINS: readonly PluginEntry[] = [
  lifePlugin,
  playerPlugin,
  mindPlugin,
  combatPlugin,
  fieldsPlugin,
  zonesPlugin,
  graphPlugin,
];

/** System, file persistence, agent and capability plugins. */
export const SYSTEM_PLUGINS: readonly PluginEntry[] = [
  policyPlugin,
  publishPlugin,
  filesPlugin,
  mcpPlugin,
  assistantPlugin,
];

/** All active Game Master client plugins. */
export const ALL_GM_PLUGINS: readonly PluginEntry[] = [
  ...ENVIRONMENT_PLUGINS,
  ...BUILD_PLUGINS,
  ...SIMULATION_PLUGINS,
  ...SYSTEM_PLUGINS,
];
