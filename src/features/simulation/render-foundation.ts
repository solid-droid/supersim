import { createScheduler } from "../../core";
import { startFrameLoop, type FrameLoop } from "../../app/bootstrap/frame-loop";
import { createWorldBuilderScene } from "../world-builder/world-builder-scene";

export interface RenderFoundation {
  dispose(): void;
}

export function createRenderFoundation(canvas: HTMLCanvasElement): RenderFoundation {
  const scene = createWorldBuilderScene(canvas);
  const onResize = () => scene.resize();
  window.addEventListener("resize", onResize);

  const scheduler = createScheduler({
    profile: false,
    stepHz: 60,
    onError: (system, error) => console.error(`Simulation system "${system.name}" failed`, error),
  });
  scheduler.add({
    name: "render.foundation",
    phase: "render",
    run: (tick) => scene.render(tick.time, tick.dt),
  });

  const loop: FrameLoop = startFrameLoop((deltaSeconds) => scheduler.frame(deltaSeconds));

  return {
    dispose() {
      loop.stop();
      scene.dispose();
      window.removeEventListener("resize", onResize);
    },
  };
}
