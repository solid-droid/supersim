/// <reference types="vitest/config" />
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  base: "./",
  clearScreen: false,
  resolve: {
    alias: [
      { find: /^@sim\/plugin-([^/]+)\/(.*)$/, replacement: path.resolve(__dirname, "src/plugins/$1/$2") },
      { find: /^@sim\/plugin-([^/]+)$/, replacement: path.resolve(__dirname, "src/plugins/$1/index.ts") },
      { find: /^@sim\/core\/(.*)$/, replacement: path.resolve(__dirname, "src/core/$1") },
      { find: /^@sim\/core$/, replacement: path.resolve(__dirname, "src/core/index.ts") },
      { find: /^@sim\/schema\/(.*)$/, replacement: path.resolve(__dirname, "src/schema/$1") },
      { find: /^@sim\/schema$/, replacement: path.resolve(__dirname, "src/schema/index.ts") },
      { find: /^@sim\/ui\/(.*)$/, replacement: path.resolve(__dirname, "src/ui/$1") },
      { find: /^@sim\/ui$/, replacement: path.resolve(__dirname, "src/ui/index.ts") },
      { find: /^@sim\/brush-kit\/(.*)$/, replacement: path.resolve(__dirname, "src/brush-kit/$1") },
      { find: /^@sim\/brush-kit$/, replacement: path.resolve(__dirname, "src/brush-kit/index.ts") },
      { find: /^@sim\/client\/(.*)$/, replacement: path.resolve(__dirname, "src/client/$1") },
      { find: /^@sim\/client$/, replacement: path.resolve(__dirname, "src/client/index.ts") },
      { find: /^@sim\/testkit\/(.*)$/, replacement: path.resolve(__dirname, "src/testkit/$1") },
      { find: /^@sim\/testkit$/, replacement: path.resolve(__dirname, "src/testkit/index.ts") },
      { find: /^@sim\/brushes\/([^/]+)$/, replacement: path.resolve(__dirname, "public/brushes/$1/brush.ts") },
      { find: /^@sim\/brushes\/(.*)$/, replacement: path.resolve(__dirname, "public/brushes/$1") },
    ],
  },
  server: {
    port: 1470,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1471 } : true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: "es2022",
    rolldownOptions: {
      external: ["@opentelemetry/api"],
    },
  },
  define: {
    __SIM_PLAYER__: JSON.stringify(process.env.VITE_SIM_BUILD === "player"),
    __SQ_PLAYER__: JSON.stringify(process.env.VITE_SIM_BUILD === "player"),
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    execArgv: ["--expose-gc"],
  },
});
