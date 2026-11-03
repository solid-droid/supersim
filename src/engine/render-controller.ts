import type { RenderServiceLike } from "./types.ts";

export interface ServiceLocator {
  use<T>(name: string): T | undefined;
}

/**
 * Pauses or resumes the 3D world renderer (e.g. when covered by another workspace or custom canvas).
 */
export function setRendererPaused(locator: ServiceLocator, paused: boolean): void {
  locator.use<RenderServiceLike>("render")?.setPaused?.(paused);
}

/**
 * Returns the currently active renderer graphics backend (e.g., "webgpu", "webgl2", "starting").
 */
export function getRendererBackend(locator: ServiceLocator): string {
  return locator.use<RenderServiceLike>("render")?.backend ?? "starting";
}

/**
 * Returns the graphics adapter name (chip info) if reported by the renderer.
 */
export function getRendererAdapter(locator: ServiceLocator): string {
  return locator.use<RenderServiceLike>("render")?.adapter ?? "";
}
