import { useEffect, useState } from "react";
import type { Running } from "../../../../boot.ts";

export interface StatusBarProps {
  readonly running: Running;
}

/**
 * The faint footer status line: mode/workspace, GPU backend, tier, and FPS refreshed twice a second.
 */
export function StatusBar({ running }: StatusBarProps) {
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

  return <footer className="status">{status}</footer>;
}
