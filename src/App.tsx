import { useEffect, useRef, useState } from "react";
import { createRenderFoundation, type RenderFoundation } from "./features/simulation/render-foundation";
import { PerformanceFooter } from "./features/world-builder/components/PerformanceFooter";
import { WorldBuilderOverlay } from "./features/world-builder/world-builder-overlay";

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [foundation, setFoundation] = useState<RenderFoundation>();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const foundation = createRenderFoundation(canvas);
    setFoundation(foundation);
    return () => {
      foundation.dispose();
    };
  }, []);

  return (
    <main className="app-shell">
      <canvas ref={canvasRef} className="app-canvas" aria-label="SuperSim viewport" />
      <WorldBuilderOverlay />
      <PerformanceFooter foundation={foundation} />
    </main>
  );
}
