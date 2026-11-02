/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  base: "./",
  clearScreen: false,
  server: {
    port: 1470,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1471 } : true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: { target: "es2022" },
  // Player builds leave out what only game masters use (the brush compiler, plan P7.11): a constant the bundler
  // folds, so that code isn't in the player bundle at all.
  define: { __SIM_PLAYER__: JSON.stringify(process.env.VITE_SIM_BUILD === "player"), __SQ_PLAYER__: JSON.stringify(process.env.VITE_SIM_BUILD === "player") },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
