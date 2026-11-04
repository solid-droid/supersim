import type { ViewHost } from "@sim/plugin-render";

/**
 * Creates the engine ViewHost for a canvas.
 * Handles display pixel ratio calculation and resize observer listener callbacks.
 */
export function createViewHost(canvas: HTMLCanvasElement): ViewHost {
  return {
    canvas,
    pixelRatio: () => (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1),
    onResize(listener: () => void) {
      if (typeof ResizeObserver === "undefined") {
        listener();
        return () => {};
      }
      const observer = new ResizeObserver(() => listener());
      observer.observe(canvas);
      listener();
      return () => observer.disconnect();
    },
  };
}
