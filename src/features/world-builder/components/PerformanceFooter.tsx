import { useEffect, useState } from "react";
import { calculateFrameRate } from "../../simulation/frame-rate";
import type { RenderFoundation } from "../../simulation/render-foundation";

interface PerformanceFooterProps {
  readonly foundation: Pick<RenderFoundation, "backend" | "frameCount"> | undefined;
}

export function PerformanceFooter({ foundation }: PerformanceFooterProps) {
  const [fps, setFps] = useState<number>();

  useEffect(() => {
    setFps(undefined);
    if (!foundation) return;
    let previousFrames = foundation.frameCount;
    let previousTime = performance.now();
    const timer = window.setInterval(() => {
      const currentFrames = foundation.frameCount;
      const currentTime = performance.now();
      const nextFps = calculateFrameRate(currentFrames - previousFrames, currentTime - previousTime);
      previousFrames = currentFrames;
      previousTime = currentTime;
      setFps(nextFps);
    }, 500);
    return () => window.clearInterval(timer);
  }, [foundation]);

  const status =
    foundation && fps !== undefined
      ? `world-builder \u00b7 ${foundation.backend} \u00b7 ${fps} fps`
      : "starting...";
  return <footer className="world-builder-status">{status}</footer>;
}
