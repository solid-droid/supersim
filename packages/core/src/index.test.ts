import { expect, it } from "vitest";
import * as core from "./index.ts";

it("exports every public part of the kernel from the package entry", () => {
  const expected = [
    "createKernel",
    "createWorld",
    "defineComponent",
    "createEventBus",
    "defineEvent",
    "createScheduler",
    "createCommands",
    "defineCommand",
    "createConfig",
    "addDefaults",
    "readSection",
    "createPluginHost",
    "definePlugin",
    "createAssetStore",
    "defineAssetKind",
    "parseJsonc",
    "writeJson",
    "contentHash",
    "createJobs",
    "defineJob",
    "serveJobs",
    "createRandom",
    "createProfiler",
    "ok",
    "err",
  ];
  expect(expected.filter((name) => !(name in core))).toEqual([]);
});
