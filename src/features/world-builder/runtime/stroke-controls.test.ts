import { beforeEach, describe, expect, it } from "vitest";
import { PerspectiveCamera, Scene, Vector3 } from "three";
import { createStrokeControls } from "./stroke-controls";
import { addStroke, getStrokeState } from "./stroke-state";
import { clearHistory, getHistoryState, moveToHistoryStep } from "./history-state";

beforeEach(() => { moveToHistoryStep(0); clearHistory(); });

describe("legacy stroke point controls", () => {
  function setup() {
    addStroke({ uid: "line", family: "line", variant: "", shape: "polyline", seed: 1,
      params: {}, points: [[0, 0, 0], [5, 0, 0]] });
    const camera = new PerspectiveCamera(45, 1, 0.1, 1000);
    camera.position.set(0, 10, 10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const scene = new Scene();
    let ground = new Vector3();
    const controls = createStrokeControls({
      canvas: { getBoundingClientRect: () => ({
        x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 1000, width: 1000, height: 1000, toJSON: () => ({}),
      }) },
      camera, scene, family: () => "line", inspect: () => false,
      ground: () => ground,
      heightAt: () => 0,
    });
    controls.sync();
    return { controls, scene, setGround(value: Vector3) { ground = value; } };
  }
  const event = { button: 0, pointerId: 1, clientX: 500, clientY: 500, altKey: false };

  it("hits a point within 14px, drags with 0.5m snapping and creates one undo step", () => {
    const { controls, setGround } = setup();
    expect(controls.down({ ...event, clientX: 513 })).toBe(true);
    setGround(new Vector3(2.2, 0, 1.8));
    controls.move(event);
    setGround(new Vector3(3.2, 0, 1.8));
    controls.move(event);
    expect(getStrokeState().strokes[0]?.points[0]).toEqual([3, 0, 2]);
    expect(getHistoryState().entries).toHaveLength(1);
    controls.finish();
    expect(getHistoryState().entries).toHaveLength(2);
    moveToHistoryStep(1);
    expect(getStrokeState().strokes[0]?.points[0]).toEqual([0, 0, 0]);
    controls.dispose();
  });

  it("rejects handles outside the legacy reach and cancels edits without a step", () => {
    const { controls, setGround, scene } = setup();
    expect(controls.down({ ...event, clientX: 515 })).toBe(false);
    expect(controls.down(event)).toBe(true);
    setGround(new Vector3(1.23, 0, 4.56));
    controls.move({ ...event, altKey: true });
    expect(getStrokeState().strokes[0]?.points[0]).toEqual([1.23, 0, 4.56]);
    controls.finish(true);
    expect(getStrokeState().strokes[0]?.points[0]).toEqual([0, 0, 0]);
    expect(getHistoryState().entries).toHaveLength(1);
    controls.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it("joins another stroke within 0.75m unless Alt is held", () => {
    const { controls, setGround } = setup();
    addStroke({ uid: "other", family: "line", variant: "", shape: "polyline", seed: 2,
      params: {}, points: [[10, 0, 10], [15, 0, 10]] });
    controls.sync();
    setGround(new Vector3(10.7, 0, 10));
    expect(controls.groundPoint(event)?.toArray()).toEqual([10, 0, 10]);
    expect(controls.groundPoint({ ...event, altKey: true })?.toArray()).toEqual([10.7, 0, 10]);
    setGround(new Vector3(10.8, 0, 10));
    expect(controls.groundPoint(event)?.toArray()).toEqual([11, 0, 10]);
    controls.dispose();
  });
});
