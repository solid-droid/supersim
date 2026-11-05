import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { HistoryView, getHistorySettingsButtons } from "./history";
import { clearHistory, moveToHistoryStep } from "../../runtime/history-state";
import { addStroke } from "../../runtime/stroke-state";

beforeEach(() => { moveToHistoryStep(0); clearHistory(); });

describe("History popover", () => {
  it("preserves all configured History settings buttons", () => {
    expect(getHistorySettingsButtons().map((button) => button.title))
      .toEqual(["Import", "Export", "New", "Save", "Clear", "Undo", "Redo"]);
  });

  it("renders a compact step grid with the cursor, undone rows and jump buttons", () => {
    addStroke({ uid: "tree", family: "tree", variant: "", shape: "point", seed: 1,
      points: [[0, 0, 0]], params: {} });
    moveToHistoryStep(0);
    const html = renderToStaticMarkup(createElement(HistoryView, { values: {}, onChange() {} }));
    expect(html).toContain("<table");
    expect(html).toContain("aria-current=\"step\"");
    expect(html).toContain("data-undone=\"true\"");
    expect(html).toContain("Go to history step 1");
    expect(html).toContain("tree - created");
    expect(html).toMatch(/disabled=""[^>]*>Undo/);
    expect(html).toContain(">Redo</button>");
  });
});
