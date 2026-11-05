import { beforeEach, describe, expect, it } from "vitest";
import type { StrokeView } from "@sim/brush-kit";
import {
  addSettingHistory, clearHistory, getHistoryState, moveToHistoryStep, redoHistory, undoHistory,
} from "./history-state";
import {
  addStroke, beginPointEdit, getStrokeState, removeSelectedStrokes, selectStrokes, setStrokeParams,
} from "./stroke-state";

const building: StrokeView = {
  uid: "building-1", family: "building", variant: "", shape: "area", seed: 42,
  points: [[0, 0, 0], [8, 0, 0], [8, 0, 6]], params: { floors: 2 },
};

beforeEach(() => {
  moveToHistoryStep(0);
  clearHistory();
  selectStrokes([]);
});

describe("brush history", () => {
  it("restores geometry and selected-stroke settings when jumping in either direction", () => {
    addStroke(building);
    selectStrokes([building.uid]);
    setStrokeParams(building.uid, { floors: 4 });
    const edit = beginPointEdit(building.uid, 1);
    edit.move([10, 0, 0]);
    edit.move([12, 0, 0]);
    expect(getHistoryState().entries).toHaveLength(2);
    edit.finish();
    expect(getHistoryState().entries).toHaveLength(3);
    expect(getStrokeState().strokes[0]?.points[1]).toEqual([12, 0, 0]);
    moveToHistoryStep(1);
    expect(getStrokeState().strokes[0]).toEqual(building);
    moveToHistoryStep(3);
    expect(getStrokeState().strokes[0]?.params.floors).toBe(4);
    expect(getStrokeState().strokes[0]?.points[1]).toEqual([12, 0, 0]);
    moveToHistoryStep(0);
    expect(getStrokeState().strokes).toEqual([]);
    redoHistory();
    expect(getStrokeState().strokes[0]).toEqual(building);
    expect(getHistoryState().cursor).toBe(1);
  });

  it("discards the redo branch after a new change", () => {
    addStroke(building);
    setStrokeParams(building.uid, { floors: 3 });
    undoHistory();
    setStrokeParams(building.uid, { floors: 5 });
    expect(getHistoryState().entries).toHaveLength(2);
    redoHistory();
    expect(getStrokeState().strokes[0]?.params.floors).toBe(5);
    expect(getHistoryState().cursor).toBe(2);
  });

  it("records only strokes and settings, not selection or cancelled drags", () => {
    addStroke(building);
    selectStrokes([building.uid]);
    const edit = beginPointEdit(building.uid, 1);
    edit.move([20, 0, 0]);
    edit.finish(true);
    setStrokeParams(building.uid, { floors: 2 });
    expect(getStrokeState().strokes[0]).toEqual(building);
    expect(getHistoryState().entries.map((entry) => entry.kind)).toEqual(["stroke"]);
  });

  it("undoes and redoes deletion of the entire owning stroke", () => {
    addStroke(building);
    selectStrokes([building.uid]);
    removeSelectedStrokes();
    expect(getStrokeState().strokes).toEqual([]);
    undoHistory();
    expect(getStrokeState().strokes[0]).toEqual(building);
    redoHistory();
    expect(getStrokeState().strokes).toEqual([]);
  });

  it("includes next-brush settings in the same timeline", () => {
    let floors = 2;
    floors = 4;
    addSettingHistory("building.floors", 4, () => { floors = 2; }, () => { floors = 4; });
    addStroke({ ...building, params: { floors } });
    moveToHistoryStep(0);
    expect(floors).toBe(2);
    expect(getStrokeState().strokes).toEqual([]);
    moveToHistoryStep(2);
    expect(floors).toBe(4);
    expect(getStrokeState().strokes[0]?.params.floors).toBe(4);
  });

  it("rejects invalid jumps without changing the current step", () => {
    addStroke(building);
    for (const step of [-1, 2, NaN, 0.5]) expect(() => moveToHistoryStep(step)).toThrow("Invalid history step");
    expect(getHistoryState().cursor).toBe(1);
    expect(getStrokeState().strokes[0]).toEqual(building);
  });

  it("enforces the legacy point, polyline and area minimums", () => {
    for (const shape of ["point", "polyline", "area"] as const) {
      const minimum = shape === "point" ? 1 : shape === "polyline" ? 2 : 3;
      expect(() => addStroke({ ...building, shape, points: building.points.slice(0, minimum - 1) })).toThrow("Not enough points");
    }
    expect(getHistoryState().entries).toHaveLength(0);
    expect(getStrokeState().strokes).toHaveLength(0);
  });

  it("keeps all retained steps reachable, including beyond the former display cap", () => {
    for (let index = 0; index < 510; index++) addStroke({ ...building, uid: `stroke-${index}` });
    moveToHistoryStep(0);
    expect(getStrokeState().strokes).toHaveLength(0);
    moveToHistoryStep(510);
    expect(getStrokeState().strokes).toHaveLength(510);
  });
});
