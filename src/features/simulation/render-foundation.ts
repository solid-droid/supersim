import { type FrameLoop, startFrameLoop } from "../../app/bootstrap/frame-loop";
import { createScheduler } from "../../core";
import { createWorldBuilderScene, type WorldBuilderScene } from "../world-builder/world-builder-scene";

export interface RenderFoundation {
  readonly backend: WorldBuilderScene["backend"];
  readonly frameCount: number;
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
  let frameCount = 0;
  scheduler.add({
    name: "render.foundation",
    phase: "render",
    run: (tick) => {
      scene.render(tick.time, tick.dt);
      frameCount++;
    },
  });

  const loop: FrameLoop = startFrameLoop((deltaSeconds) => scheduler.frame(deltaSeconds));

  return {
    backend: scene.backend,
    get frameCount() {
      return frameCount;
    },
    dispose() {
      loop.stop();
      scene.dispose();
      window.removeEventListener("resize", onResize);
    },
  };
}
