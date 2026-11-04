import { createUlidSource, definePlugin, type Eid, Transform } from "@sim/core";
import type { CameraService } from "@sim/plugin-camera";
import { type RenderService, SHAPE_KINDS, Shape, type ShapeKind, type ViewHost } from "@sim/plugin-render";
import type { UiRegistry } from "@sim/ui";
import {
  Box,
  Circle,
  Cone,
  Cylinder,
  Eraser,
  type LucideIcon,
  MousePointerClick,
  Move3d,
  Palette,
  Pyramid,
  Timer,
  Triangle,
  Wrench,
} from "lucide-react";
import { EntityState, GM_COMMANDS, readState } from "./commands.ts";
import { createGizmo, type GizmoMode } from "./gizmo.ts";
import type { SelectionService } from "./index.ts";
import { Inspector, type PartOf } from "./inspector.tsx";
import { type BuildLike, PALETTE, QuickBar, quickTarget } from "./quick.tsx";
import { TimeControls } from "./time-controls.tsx";
import { ToolSettings } from "./tool-settings.tsx";

/** The pinned option that shows the picked tool's or the inspected thing's settings. */
export const TOOL_SETTINGS = "gm.toolSettings";
const INSPECT = "gm.inspect";
const PANELS = [
  { panel: "tool", label: "Transform", icon: Move3d, order: 0 },
  { panel: "colour", label: "Palette", icon: Palette, order: 10 },
  { panel: "utilities", label: "Utils", icon: Wrench, order: 20 },
] as const;
const ERASE = "gm.erase";

const SHAPE_ICONS: Readonly<Record<ShapeKind, LucideIcon>> = {
  box: Box,
  sphere: Circle,
  cylinder: Cylinder,
  cone: Cone,
  pyramid: Pyramid,
  wedge: Triangle,
};
/** A press that moves less than this (px) is a tap (select / place), not a camera drag. */
const TAP_SLOP = 5;
/** Where duplicates land relative to their originals (m). */
const DUPLICATE_OFFSET = 1.5;

const toolId = (kind: ShapeKind) => `gm.shape.${kind}`;

export const gmModule = definePlugin({
  commands: GM_COMMANDS,
  setup(ctx) {
    const render = ctx.use<RenderService>("render");
    const host = ctx.use<ViewHost>("host.view");
    const ui = ctx.use<UiRegistry>("ui");
    if (!render || !host || !ui)
      throw new Error('game master tools need the "render", "host.view" and "ui" services');
    const { world, commands } = ctx;
    const newUid = createUlidSource();

    // Selection: a service so other plugins (and the assistant later) can read and change it.
    const selected: { eids: readonly Eid[] } = { eids: [] };
    const listeners = new Set<() => void>();
    const selection: SelectionService = {
      get: () => selected.eids,
      set(eids) {
        selected.eids = eids;
        render.highlight(eids);
        // The gizmo only grabs things you can move by hand (not generated pieces, animals or your avatar).
        const only = eids.length === 1 ? eids[0] : undefined;
        gizmo.attach(only !== undefined && editable(only) ? only : undefined);
        for (const listener of listeners) listener();
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    ctx.provide("selection", selection);

    const gizmo = createGizmo({
      world,
      commands,
      render,
      camera: ctx.use<CameraService>("camera"),
      canvas: host.canvas,
    });
    const gizmoMode: { value: GizmoMode } = { value: "translate" };

    const alive = () => selected.eids.filter((eid) => world.exists(eid));
    // Generated things are looked up by component name: the gm tools don't depend on the build plugin.
    const transient = (eid: Eid) => ctx.components.all().some((def) => def.transient && world.has(eid, def));
    const strokeOf = (eid: Eid): string | undefined => {
      const piece = ctx.components.get("Piece");
      return piece && world.has(eid, piece)
        ? String((world.get(eid, piece) as { stroke: string }).stroke)
        : undefined;
    };
    /** A shape you placed by hand: movable, editable, deletable as itself. */
    const editable = (eid: Eid) => !transient(eid) && world.has(eid, Transform) && world.has(eid, Shape);
    const partOf = (eid: Eid): PartOf | undefined => {
      const stroke = strokeOf(eid);
      const strokeDef = ctx.components.get("Stroke");
      const strokeEid = stroke === undefined ? undefined : world.eidOf(stroke);
      if (stroke === undefined || !strokeDef || strokeEid === undefined) return undefined;
      const { family, variant } = world.get(strokeEid, strokeDef) as { family: string; variant: string };
      const build = ctx.use<{
        family(id: string): { readonly label: string } | undefined;
        presets(family: string): readonly { readonly id: string; readonly label: string }[];
      }>("build");
      return {
        stroke,
        family: (build?.family(family)?.label ?? family).toLowerCase(),
        variant,
        variants: build?.presets(family) ?? [],
      };
    };
    const remove = () => {
      const eids = alive();
      if (eids.length === 0) return;
      // A generated piece takes its whole stroke with it; hand-placed shapes go as themselves.
      const strokes = [...new Set(eids.map(strokeOf).filter((uid): uid is string => uid !== undefined))];
      const shapes = eids.filter(editable).map((eid) => world.uidOf(eid));
      if (strokes.length) commands.issue("build.removeStroke", { uids: strokes });
      if (shapes.length) commands.issue("gm.delete", { uids: shapes });
      selection.set([]);
    };
    const duplicate = () => {
      const copies = alive()
        .filter(editable)
        .map((eid) => {
          const state = readState(world, eid);
          const [x, y, z] = state.position;
          return {
            ...state,
            uid: newUid(),
            position: [x + DUPLICATE_OFFSET, y, z + DUPLICATE_OFFSET] as const,
          };
        });
      if (copies.length === 0) return;
      commands.issue("gm.spawn", { entities: copies });
      selection.set(copies.map((copy) => world.eidOf(copy.uid) ?? -1).filter((eid) => eid >= 0));
    };

    // What the next hand-placed shape gets: picked in the palette panel while a shape tool is picked (else a soft colour).
    const nextShape = {
      colour: undefined as string | undefined,
      height: 1,
      scale: 1,
      rotation: 0,
    };
    const place = (kind: ShapeKind, x: number, z: number) => {
      const uid = newUid();
      const colour = nextShape.colour ?? PALETTE[Math.floor(ctx.random.next() * 7)] ?? PALETTE[0];
      const entity = {
        ...EntityState.default(),
        uid,
        kind,
        colour,
        position: [x, 0, z] as const,
        rotation: [0, nextShape.rotation, 0] as const,
        scale: [nextShape.scale, nextShape.height, nextShape.scale] as const,
      };
      if (commands.issue("gm.spawn", { entities: [entity] }).ok) selection.set([world.eidOf(uid) ?? -1]);
    };

    // Taps: place with the picked shape tool, otherwise select (shift adds or removes). Drags stay the camera's.
    const press = { x: 0, y: 0, onHandle: false };
    const onDown = (event: PointerEvent) => {
      press.x = event.clientX;
      press.y = event.clientY;
      press.onHandle = gizmo.isOverHandle();
    };
    const onUp = (event: PointerEvent) => {
      if (event.button !== 0 || press.onHandle) return;
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP) return;
      const tool = ui.activeTool;
      if (tool === ERASE) {
        const eid = render.pick(event.clientX, event.clientY);
        if (eid === undefined) return;
        selection.set([eid]);
        remove();
        selection.set([]);
        return;
      }
      const kind = SHAPE_KINDS.find((shape) => tool === toolId(shape));
      if (kind) {
        const point = render.pickGround(event.clientX, event.clientY);
        if (point) place(kind, point.x, point.z);
        return;
      }
      const eid = render.pick(event.clientX, event.clientY);
      if (eid === undefined) selection.set(event.shiftKey ? selected.eids : []);
      else if (!event.shiftKey) selection.set([eid]);
      else
        selection.set(
          selected.eids.includes(eid) ? selected.eids.filter((e) => e !== eid) : [...selected.eids, eid],
        );
      if (eid !== undefined) ui.openOption(TOOL_SETTINGS);
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")
      )
        return;
      if (event.key === "Delete" || event.key === "Backspace") remove();
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
        event.preventDefault();
        duplicate();
      } else if (event.key === "Escape") {
        selection.set([]);
        ui.setActiveTool(undefined);
      }
    };
    host.canvas.addEventListener("pointerdown", onDown);
    host.canvas.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKey);

    // The palette panel follows the selection and the picked tool.
    const subscribeQuick = (listener: () => void) => {
      const stops = [selection.subscribe(listener), ui.subscribe(listener)];
      return () => {
        for (const stop of stops) stop();
      };
    };

    ctx.addSystem({ name: "gizmo", phase: "render", order: 800, run: () => gizmo.sync() });

    const isShapeTool = (tool: string | undefined) => SHAPE_KINDS.some((kind) => toolId(kind) === tool);
    /** What the shape colour and height act on: a hand-placed shape, or the next one a shape tool places. */
    const shapeTarget = () => {
      const eids = selected.eids.filter((eid) => world.exists(eid));
      const plain = eids.length > 0 ? eids.every(editable) : isShapeTool(ui.activeTool);
      return plain
        ? quickTarget({
            world,
            commands,
            selected: () => selected.eids,
            editable,
            strokeOf(eid) {
              const uid = strokeOf(eid);
              const def = ctx.components.get("Stroke");
              const strokeEid = uid === undefined ? undefined : world.eidOf(uid);
              if (uid === undefined || !def || strokeEid === undefined) return undefined;
              const { family, variant, params } = world.get(strokeEid, def) as {
                family: string;
                variant: string;
                params: object;
              };
              return { uid, family, variant, params: params ?? {} };
            },
            build: () => ctx.use<BuildLike>("build"),
            activeTool: () => ui.activeTool,
            nextShape,
            isShapeTool: (tool) => SHAPE_KINDS.some((kind) => toolId(kind) === tool),
          })
        : undefined;
    };

    const removers = [
      ...SHAPE_KINDS.map((kind) =>
        ui.addTool({
          id: toolId(kind),
          label: kind[0]?.toUpperCase() + kind.slice(1),
          icon: SHAPE_ICONS[kind],
          group: "shapes",
          favourite: kind === "box" || kind === "sphere",
        }),
      ),
      // Inspect and erase are tools like the brushes: picked in the top row, used on the world.
      ui.addTool({
        id: INSPECT,
        label: "Inspect",
        icon: MousePointerClick,
        group: "select",
        favourite: true,
        order: -20,
      }),
      ui.addTool({ id: ERASE, label: "Erase", icon: Eraser, group: "select", favourite: true, order: -10 }),
      ui.addSection({
        id: "gm.inspect",
        order: 10,
        body: () =>
          selected.eids.some((eid) => world.exists(eid)) ? (
            <Inspector
              world={world}
              commands={commands}
              components={ctx.components}
              partOf={partOf}
              selection={selection}
              gizmo={{
                mode: () => gizmoMode.value,
                setMode(mode) {
                  gizmoMode.value = mode;
                  gizmo.setMode(mode);
                },
              }}
              duplicate={duplicate}
              remove={remove}
            />
          ) : null,
      }),
      // Three panels made of sections: settings, colours and on/off utilities of the picked tool or inspected thing.
      ...PANELS.map(({ panel, label, icon, order }) =>
        ui.addOption({
          id: panel === "tool" ? TOOL_SETTINGS : `gm.${panel}`,
          label,
          icon,
          pinned: true,
          order,
          body: () => <ToolSettings panel={panel} ui={ui} subscribe={subscribeQuick} />,
        }),
      ),
      // Plain shapes have no brush tunables: their colour (inspected or next), and the next one's height.
      ui.addSection({
        id: "gm.shape.colour",
        panel: "colour",
        order: 10,
        body: () =>
          shapeTarget() ? <QuickBar part="colour" subscribe={subscribeQuick} target={shapeTarget} /> : null,
      }),
      ui.addSection({
        id: "gm.shape.height",
        order: 5,
        body: () =>
          isShapeTool(ui.activeTool) && selected.eids.length === 0 ? (
            <QuickBar part="height" subscribe={subscribeQuick} target={shapeTarget} />
          ) : null,
      }),
      ui.addOption({
        id: "gm.time",
        label: "Time",
        icon: Timer,
        order: 50,
        body: () => <TimeControls scheduler={ctx.scheduler} />,
      }),
    ];

    return () => {
      for (const removeItem of removers) removeItem();
      host.canvas.removeEventListener("pointerdown", onDown);
      host.canvas.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey);
      render.highlight([]);
      gizmo.dispose();
    };
  },
});
