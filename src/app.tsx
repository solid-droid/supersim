import { useEffect, useState } from "react";
import { type BenchRow, runBench } from "./bench.ts";
import type { Running } from "./boot.ts";
import { INTEL_HINT } from "./shell/perf-overlay.tsx";
import { Shell } from "./shell/shell.tsx";

/** The faint footer line: mode, GPU backend and fps, refreshed twice a second (never per frame). */
function useStatus(running: Running): string {
  const [status, setStatus] = useState("starting…");
  useEffect(() => {
    const last = { frames: running.frames.value, time: performance.now() };
    const timer = setInterval(() => {
      const now = performance.now();
      const fps = Math.round(((running.frames.value - last.frames) * 1000) / (now - last.time));
      last.frames = running.frames.value;
      last.time = now;
      setStatus(`${running.ui.workspace} · ${running.backend()} · ${running.kernel.tier} · ${fps} fps`);
    }, 500);
    return () => clearInterval(timer);
  }, [running]);
  return status;
}

/** The benchmark's results while it runs (only with ?bench). */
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

/** The chrome over the world: the floating shell and the footer line. */
export function App({ running }: { readonly running: Running }) {
  const status = useStatus(running);
  const [bench] = useState(() => new URLSearchParams(window.location.search).has("bench"));
  return (
    <>
      <Shell running={running} />
      {bench && <Bench running={running} />}
      <footer className="status">{status}</footer>
    </>
  );
}
