import { defineConfig } from "vitest/config";

// --expose-gc lets allocation tests (sim-testkit heapGrowth) start from a clean heap.
export default defineConfig({ test: { execArgv: ["--expose-gc"] } });
