import "@sim/ui/ui.css";
import { Component, type ErrorInfo, type ReactNode, StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";
import { boot, type Running } from "./boot.ts";
import { type BenchRow, INTEL_HINT, runBench } from "./engine/index.ts";
import { Layout } from "./shell/layout/layout.tsx";

/** Error boundary to prevent white/blank screen if UI crashes */
class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  override state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[SuperSim] React UI crash:", error, info);
  }
  override render() {
    if (this.state.error) {
      return (
        <div style={{ position: "fixed", inset: 0, padding: 24, background: "#fcebeb", color: "#900", zIndex: 99999, overflow: "auto", pointerEvents: "auto" }}>
          <h2 style={{ margin: "0 0 12px" }}>Application Error</h2>
          <pre style={{ whiteSpace: "pre-wrap", background: "#fff", padding: 12, border: "1px solid #e0b4b4", borderRadius: 6 }}>
            {this.state.error.stack || this.state.error.message}
          </pre>
          <button onClick={() => location.reload()} style={{ marginTop: 12, padding: "8px 16px", cursor: "pointer", borderRadius: 4, border: "1px solid #999", background: "#fff" }}>
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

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
    <ErrorBoundary>
      <Layout running={running} />
      {bench && <Bench running={running} />}
    </ErrorBoundary>
  );
}

function setBootStatus(text: string) {
  const el = document.getElementById("boot-status");
  if (el) {
    const textNode = el.lastChild;
    if (textNode && textNode.nodeType === Node.TEXT_NODE) textNode.textContent = " " + text;
    else el.appendChild(document.createTextNode(" " + text));
  }
}

// Bootstrap React & Engine
async function init() {
  const canvas = document.getElementById("view");
  const root = document.getElementById("root");
  if (!(canvas instanceof HTMLCanvasElement) || !root) throw new Error("index.html is missing #view or #root");

  try {
    setBootStatus("Connecting and initializing engine...");
    console.log("[SuperSim] Booting engine...");
    const running = await boot(canvas);
    console.log("[SuperSim] Engine booted successfully:", running.backend());
    if (import.meta.env.DEV) (window as unknown as { supersim?: typeof running }).supersim = running;
    import.meta.hot?.dispose(() => running.stop());

    setBootStatus("Rendering interface...");
    createRoot(root).render(
      <StrictMode>
        <App running={running} />
      </StrictMode>,
    );
  } catch (err: unknown) {
    console.error("[SuperSim] Boot failure:", err);
    root.style.pointerEvents = "auto";
    root.innerHTML = `
      <div style="position:fixed;inset:0;padding:24px;background:#fcebeb;color:#900;font-family:sans-serif;z-index:99999;overflow:auto;pointer-events:auto;">
        <h2 style="margin:0 0 12px">SuperSim Failed to Start</h2>
        <pre style="white-space:pre-wrap;background:#fff;padding:12px;border:1px solid #e0b4b4;border-radius:6px;">${err instanceof Error ? err.stack || err.message : String(err)}</pre>
        <button onclick="location.reload()" style="margin-top:12px;padding:8px 16px;cursor:pointer;border-radius:4px;border:1px solid #999;background:#fff;">Reload Page</button>
      </div>
    `;
  }
}

void init();
