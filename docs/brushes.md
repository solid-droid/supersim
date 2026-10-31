# Brushes as files

Every brush (a build family: wall, fence, tree, road, raise ground…) is a folder of two files. The engine has no
brush code of its own; it loads these files and registers each one as a family. You can open them in VS Code,
copy one to make a new brush, or import another brush's helpers.

```
<brushes>/<id>/
  brush.jsonc   data: label, icon, group, shape, spacing, material, reactions, tunables, presets
  brush.ts      algorithm: generate(stroke, ctx), optional initialParams(points, ctx), optional ground (terrain)
```

## Where they live

- **Built-in brushes:** `packages/supersim/brushes/<id>/` (package `@sq/sim-brushes`). Read-only references:
  the app never writes them. Bundled into every build as compiled code (player builds carry no compiler).
- **Project brushes:** `data/sim/<project>/brushes/<id>/`. Loaded at runtime (compiled with sucrase in the game
  master build), reloaded live when the files change (an edit saved in VS Code rebuilds the strokes).
  A project brush with a built-in's id replaces it for that project.
- **Copy a brush:** the Brushes panel (More options → Brushes) copies a built-in (or project) brush into the
  project as `<id>-copy`, with all its files, and adds `brushes/tsconfig.json` so VS Code checks it. **open** opens
  brush.ts in VS Code (needs the hub, which knows the workspace path).
- The wall plugin offers the wall brush a WebAssembly stone layer (`accelerator("wall.stones")`); the terrain
  applies the terrain brushes' `ground` ops; the zones, life and props plugins keep their engine parts (entry
  rules, animals, lights) and read the brushes' strokes.
- **Socket fillers** are brushes too: a brush.jsonc with `"fills": "window"` (instead of a shape) and a brush.ts that
  exports `fill(sockets, stroke, ctx)`. Windows and doors are built-in fillers (the door imports the window's helpers).
- **Brush code** (Work Bench): edit a project brush's files in the app with a live preview; nothing is written until
  **save brush** (no autosave). **new** starts a brush from a template. Old settings-based code families get a
  one-click move to brush files.

## brush.ts

```ts
import { type BrushContext, type PieceSpec, rand, type StrokeView } from "@sq/brush-kit";
// Another brush's helpers (built-in): its brush.ts exports are importable.
import { stoneCourse } from "@sq/sim-brushes/wall";

export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] { … }
export function initialParams(points, ctx) { … }        // optional
export const ground = { reach(params) {…}, sample(s, params) {…} };   // optional: terrain brushes
```

- `@sq/brush-kit`: the types and shared helpers (seeded random, footprint fitting, gaps, ground falloff),
  plus optional accelerators (`accelerator("wall.stones")`: WebAssembly when it loaded, else undefined).
- Both specifiers resolve in VS Code: `data/` sits inside the repository, so the workspace `node_modules` serves
  them, with full types.
- Project brushes can import each other with `../<id>/brush`.

## brush.jsonc

```jsonc
{
  "label": "Dry stone wall",
  "icon": "brick-wall",                 // a lucide icon name
  "group": "structure",
  "shape": "polyline",                  // polyline | area | point
  "spacing": 0.5,
  "material": "stone",
  "reactions": [{ "with": "road", "make": "opening" }],
  "tunables": {
    "height": { "type": "float", "default": 1.2, "min": 0.3, "max": 6, "unit": "m" },
    "colourA": { "type": "color", "default": "#a59c8f" }
  },
  "presets": [{ "id": "dry-stone", "label": "Dry stone", "values": {} }]
}
```

Tunable types: `float`, `int`, `bool`, `color`, `string`, `enum` (with `options`).
