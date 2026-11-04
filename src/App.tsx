import { useEffect, useRef } from "react";
import { createRenderFoundation } from "./features/simulation/render-foundation";
import { WorldBuilderOverlay } from "./features/world-builder/world-builder-overlay";

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const foundation = createRenderFoundation(canvas);
    return () => {
      foundation.dispose();
    };
  }, []);

  return (
    <main className="app-shell">
      <canvas ref={canvasRef} className="app-canvas" aria-label="SuperSim viewport" />
      <WorldBuilderOverlay />
    </main>
  );
}
