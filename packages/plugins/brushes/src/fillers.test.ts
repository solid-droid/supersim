import { fill, mergeWindows } from "@sq/sim-brushes/window";
import type { SocketSpec } from "@sq/sim-plugin-build";
import { describe, expect, it } from "vitest";

const windowFiller = { fill };

const socket = (key: string, x: number, y = 1.5): SocketSpec => ({
  key,
  type: "window",
  position: [x, y, 0],
  yaw: 0,
  width: 0.9,
  height: 1.2,
  depth: 0.35,
});

describe("windows", () => {
  it("merges close windows on the same wall and floor into one multi-panel window", () => {
    const groups = mergeWindows([socket("a", 0), socket("b", 1.2), socket("c", 6), socket("d", 0, 4)]);
    expect(groups.map((group) => [group.panels, Number(group.width.toFixed(2))]).sort()).toEqual([
      [1, 0.9],
      [1, 0.9],
      [2, 2.1],
    ]);
  });

  it("fills sockets with frame, glass and sill, and arches when asked", () => {
    const square = windowFiller.fill([socket("a", 0)]);
    expect(square.map((piece) => piece.key)).toEqual(
      expect.arrayContaining(["a:frame", "a:glass", "a:sill"]),
    );
    const arched = windowFiller.fill([{ ...socket("a", 0), style: "arched" }]);
    expect(arched.some((piece) => piece.key === "a:arch")).toBe(true);
  });
});
