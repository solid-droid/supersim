import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startFrameLoop } from "../../app/bootstrap/frame-loop";
import { createWorldBuilderScene } from "../world-builder/world-builder-scene";
import { createRenderFoundation } from "./render-foundation";

vi.mock("../../app/bootstrap/frame-loop", () => ({ startFrameLoop: vi.fn() }));
vi.mock("../world-builder/world-builder-scene", () => ({ createWorldBuilderScene: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", new EventTarget());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setupFoundation() {
  const scene = {
    backend: "webgl2" as const,
    resize: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
  };
  const stop = vi.fn();
  const captured: { step?: (deltaSeconds: number) => void } = {};
  vi.mocked(createWorldBuilderScene).mockReturnValue(scene);
  vi.mocked(startFrameLoop).mockImplementation((step) => {
    captured.step = step;
    return { stop };
  });
  const foundation = createRenderFoundation({} as HTMLCanvasElement);
  if (!captured.step) throw new Error("Frame loop was not started");
  return { foundation, scene, stop, step: captured.step };
}

describe("render foundation performance", () => {
  it("reports the scene backend and counts successful rendered frames", () => {
    const { foundation, scene, stop, step } = setupFoundation();
    expect(foundation.backend).toBe("webgl2");
    expect(foundation.frameCount).toBe(0);
    step(1 / 60);
    step(1 / 60);
    expect(scene.render).toHaveBeenCalledTimes(2);
    expect(foundation.frameCount).toBe(2);
    window.dispatchEvent(new Event("resize"));
    expect(scene.resize).toHaveBeenCalledTimes(1);
    foundation.dispose();
    window.dispatchEvent(new Event("resize"));
    expect(scene.resize).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledOnce();
    expect(scene.dispose).toHaveBeenCalledOnce();
  });

  it("does not count frames after the render system fails", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { foundation, scene, step } = setupFoundation();
    const error = new Error("render failed");
    scene.render.mockImplementationOnce(() => {
      throw error;
    });
    step(1 / 60);
    step(1 / 60);
    expect(foundation.frameCount).toBe(0);
    expect(scene.render).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith('Simulation system "render.foundation" failed', error);
    foundation.dispose();
  });
});
