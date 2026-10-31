import { Box } from "lucide-react";
import { describe, expect, it } from "vitest";
import { createUiRegistry, EVERY_WORKSPACE, inWorkspace } from "./registry.ts";

describe("ui registry", () => {
  it("collects tools and options from plugins and tells the shell", () => {
    const ui = createUiRegistry();
    let changes = 0;
    ui.subscribe(() => changes++);
    const removeTool = ui.addTool({
      id: "gm.box",
      label: "Box",
      icon: Box,
      group: "shapes",
      favourite: true,
    });
    ui.addOption({ id: "b", label: "B", icon: Box, order: 2, body: () => null });
    ui.addOption({ id: "a", label: "A", icon: Box, order: 1, body: () => null });
    expect(ui.tools().map((tool) => tool.id)).toEqual(["gm.box"]);
    expect(ui.options().map((option) => option.id)).toEqual(["a", "b"]);
    ui.setActiveTool("gm.box");
    removeTool();
    expect(ui.activeTool).toBeUndefined(); // a removed tool can't stay picked
    expect(changes).toBe(5);
  });

  it("keeps tools and options in their workspace, and drops a picked tool on leaving it", () => {
    const ui = createUiRegistry();
    ui.addTool({ id: "wall", label: "Wall", icon: Box, group: "structure" });
    ui.addTool({ id: "probe", label: "Probe", icon: Box, group: "test", workspace: "bench" });
    ui.addOption({ id: "save", label: "Save", icon: Box, workspace: EVERY_WORKSPACE, body: () => null });
    ui.addOption({ id: "code", label: "Code", icon: Box, workspace: "bench", body: () => null });
    const ids = (items: readonly { id: string; workspace?: string }[], workspace: string) =>
      items.filter((item) => inWorkspace(item, workspace)).map((item) => item.id);
    expect(ids(ui.tools(), "world")).toEqual(["wall"]);
    expect(ids(ui.options(), "bench")).toEqual(["save", "code"]);
    ui.setActiveTool("wall");
    ui.setWorkspace("bench");
    expect(ui.workspace).toBe("bench");
    expect(ui.activeTool).toBeUndefined();
    ui.addCanvas({ workspace: "bench", render: () => null });
    expect(ui.canvas("bench")).toBeDefined();
    expect(ui.canvas("world")).toBeUndefined();
  });

  it("passes an option request to the shell once", () => {
    const ui = createUiRegistry();
    ui.openOption("gm.inspector");
    expect(ui.takeRequestedOption()).toBe("gm.inspector");
    expect(ui.takeRequestedOption()).toBeUndefined();
  });
});
