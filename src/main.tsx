import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import { boot } from "./boot.ts";
import "@sq/sim-ui/ui.css";
import "./app.css";

const canvas = document.getElementById("view");
const root = document.getElementById("root");
if (!(canvas instanceof HTMLCanvasElement) || !root) throw new Error("index.html is missing #view or #root");

// The engine starts once, outside React: React only draws the chrome and must not own the engine's lifetime.
const running = await boot(canvas);
// Development only: the running app is reachable from the browser console for debugging.
if (import.meta.env.DEV) (window as unknown as { supersim?: typeof running }).supersim = running;
import.meta.hot?.dispose(() => running.stop());

createRoot(root).render(
  <StrictMode>
    <App running={running} />
  </StrictMode>,
);
