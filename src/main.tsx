import "@sim/ui/ui.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";
import { boot, type Running } from "./boot.ts";
import { type BenchRow, runBench } from "./engine/index.ts";
import { INTEL_HINT } from "./shell/perf-overlay.tsx";
import { Shell } from "./shell/shell.tsx";

/** In-app benchmark results (active with ?bench). */
function Bench({ running }: { readonly running: Running }) {
  const [state, setState] = useState<{ rows: readonly BenchRow[]; note: string }>({ rows: [], note: "" });
  useEffect(() => {
    void runBench(running, (rows, note) => setState({ rows: [...rows], note })).then((rows) => {
      console.table(rows);
      (globalThis as { benchResults?: readonly BenchRow[] }).benchResults = rows;
    });
  }, [running]);
  const base = state.rows[0]?.gpuMs ?? 0;
  return (
    <section className="perf bench" aria-label="Benchmark">
      <div className="perf__head">
        <strong>benchmark</strong>
        <span>{state.note}</span>
      </div>
      <div className="perf__line">
        chip: {running.use<{ adapter: string }>("render")?.adapter || "unknown"} · {window.screen.width}×
        {window.screen.height} at {Math.round(window.devicePixelRatio * 100)}%
      </div>
      {/^intel/i.test(running.use<{ adapter: string }>("render")?.adapter ?? "") && (
        <div className="perf__line">{INTEL_HINT}</div>
      )}
      <table className="perf__systems">
        <tbody>
          {state.rows.map((row) => (
            <tr key={row.scenario}>
              <td>{row.scenario}</td>
              <td>gpu {row.gpuMs.toFixed(2)} ms</td>
              <td>{row !== state.rows[0] && base > 0 ? `${(row.gpuMs - base).toFixed(2)}` : ""}</td>
              <td>{Math.round(row.fps)} fps</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Root App component. */
export function App({ running }: { readonly running: Running }) {
  const [bench] = useState(() => new URLSearchParams(window.location.search).has("bench"));
  return (
    <>
      <Shell running={running} />
      {bench && <Bench running={running} />}
    </>
  );
}

// Bootstrap React & Engine
const canvas = document.getElementById("view");
const root = document.getElementById("root");
if (!(canvas instanceof HTMLCanvasElement) || !root) throw new Error("index.html is missing #view or #root");

const running = await boot(canvas);
if (import.meta.env.DEV) (window as unknown as { supersim?: typeof running }).supersim = running;
import.meta.hot?.dispose(() => running.stop());

createRoot(root).render(
  <StrictMode>
    <App running={running} />
  </StrictMode>,
);
