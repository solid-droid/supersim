# SuperSim architecture

> **As-built documentation.** The current repository and running implementation are described first below. The older
> v2 design notes are retained after this overview as aspirational background; they are not an inventory of files or
> a claim that every planned subsystem is implemented.

The current browser/desktop frontend is a React application with a Three.js world-builder scene. Public brush
collections provide their own JSONC profiles and TypeScript implementations. A small TypeScript runtime supplies
shared primitives such as a phased scheduler, event channels, and result types. Rust crates and the Tauri shell
coexist in this repository, but are not part of the browser startup and rendering path described here.

This is a snapshot of the code, not a feature roadmap. Update it when the implementation changes. The feature backlog
is in [PENDING-FEATURES.md](../src/features/world-builder/PENDING-FEATURES.md); environment-tool design is tracked in
[environment-plan.md](environment-plan.md). The wider product direction and historic v2 design are documented later
in this file and in [plan.md](plan.md).

## Current implementation

### Runtime at a glance

```text
index.html
  └─ src/main.tsx
      └─ React <App />
          ├─ Three.js canvas
          │   └─ createRenderFoundation()
          │       ├─ startFrameLoop() ── requestAnimationFrame
          │       ├─ core scheduler ── render.foundation system
          │       └─ createWorldBuilderScene()
          │           ├─ terrain, lighting, camera, strokes and placed meshes
          │           ├─ pointer/keyboard input and stroke controls
          │           └─ public brush runtime
          ├─ WorldBuilderOverlay
              └─ WorldBuilderLayout (React UI)
                  ├─ collection sources/results and selected tool
                  ├─ config-backed tool/settings bars and popovers
                  ├─ brush tunables and Inspect controls
                  └─ brush history, undo/redo and step navigation
          └─ PerformanceFooter (backend and measured FPS)
```

The React layout and the imperative Three.js scene are separate runtime surfaces. They coordinate through small
external stores rather than rendering the scene through React. Scene creation and disposal are tied to the canvas
component lifecycle.

### Repository map

```text
src/
  main.tsx, App.tsx, app.css       Browser entry, React shell, application-wide styles
  app/bootstrap/                   Frame-loop helper
  brush-kit/                       Contracts and shared helpers for authored brushes
  core/                            Generic scheduler, event bus and result type
  features/
    simulation/                    Render foundation and scheduler wiring
    world-builder/                 World-builder UI, scene and runtime
  shared/
    DesignSystem/                  Shared buttons and tables
    components/                    Popovers, icon registry and overlay support
    form/                          Configurable React forms and form contracts
    stores/                         In-memory collection source and result stores
public/
  brushes/catalog.json             Default brush collection manifest
  brushes/<brush>/                 Brush JSONC profile, TypeScript module and declared helpers
docs/                               Design notes, plans and implementation documentation
src_old/                            Preserved legacy source/reference tree
crates/                             Rust workspace crates
src-tauri/                          Tauri desktop shell
dist/, target/                      Generated web and Rust build output; do not edit by hand
```

The current `src/` is deliberately smaller than the product vision recorded in the older sections below. There is no
current `packages/` directory matching the old proposed monorepo map. `src_old/` is a reference, not a dependency of
the new app. Brush algorithms belong in `public/brushes/`; `src/brush-kit/` defines the generic interface and
`src/features/world-builder/` owns integration, rendering, input and editing.

#### `src/` directory details

| Area | Responsibility | Main files |
| --- | --- | --- |
| `main.tsx`, `App.tsx`, `app.css` | Mount React, own the canvas lifetime, compose the canvas and overlay, and define global styles. | `src/main.tsx`, `src/App.tsx`, `src/app.css` |
| `app/bootstrap/` | Browser animation-loop adapter. | `frame-loop.ts` |
| `brush-kit/` | Data contracts for strokes, pieces, surfaces, crossings, terrain operations, context, and animation; pure brush helpers. | `index.ts` |
| `core/` | Renderer/UI-independent result, event bus, and phased simulation scheduler. | `result.ts`, `events.ts`, `scheduler.ts` |
| `features/simulation/` | Builds the current frame loop and registers the world-builder renderer with the scheduler. | `render-foundation.ts` |
| `features/world-builder/` | Feature composition and authoritative browser scene implementation. | `world-builder-overlay.tsx`, `world-builder-scene.ts`, `world-builder-config.ts` |
| `features/world-builder/layout/` | Config-driven bars/panels; source loading; collection-tool selection; scene-state and history wiring. | `layout.tsx`, `config.json` |
| `features/world-builder/components/` | Collection, history, Inspect and brush-tunable UI; component configs and view contracts. | `CollectionView/`, `HistoryView/`, `InpspectView/`, `BrushTunablesPopover.tsx`, `types.ts` |
| `features/world-builder/runtime/` | Brush loading, scene state, strokes, history, input/editing controls, terrain replay, crossings, and focused tests. | `public-brush-runtime.ts`, `stroke-state.ts`, `history-state.ts`, `stroke-controls.ts`, `brush-terrain.ts`, `brush-crossings.ts` |
| `shared/form/` | Form data contracts, defaults/conversion utilities, config form and React form renderer. | `types.ts`, `utils.ts`, `config-form.ts`, `ConfigForm.tsx`, `form.tsx` |
| `shared/stores/` | In-memory, subscription-based collection sources and loaded-item state. | `sources.ts`, `loaded-items.ts` |
| `shared/DesignSystem/` | Reusable button and table primitives. | `Button/`, `Table/` |
| `shared/components/` | Shared popover and icon infrastructure. | `more-settings/`, `overlay-kit/` |

### Startup and frame flow

1. `index.html` loads `src/main.tsx`; the entry verifies the root element and mounts `<App />` in React `StrictMode`.
2. `App` creates a `RenderFoundation` for its canvas in an effect and disposes it when the component unmounts.
3. `createRenderFoundation` creates the world-builder scene, attaches a resize listener, creates a scheduler, and registers
   `render.foundation` in the render phase.
4. `startFrameLoop` requests animation frames and caps each elapsed-frame delta to `MAX_FRAME_SECONDS` (0.25s).
   The scheduler advances at a nominal 60 Hz with a bounded catch-up count and invokes the render system once per frame.
5. `scene.render` handles dirty stroke/selection rebuilds, animation updates, smoothed camera motion, lighting targets,
   terrain normals, and the Three.js draw.
6. On teardown, the loop stops, scene listeners and subscriptions are removed, scene-owned GPU resources are disposed,
   and the window resize listener is removed.

The world-builder status footer reads the active renderer backend and samples the count of successfully rendered frames
against elapsed wall-clock time every 500 ms. It does not enable scheduler profiling or report a quality tier that the
current runtime does not provide.

`src/core/scheduler.ts` supports input, simulation, physics, late, network and render phases, ordering, optional timing,
fixed-step accumulation, and per-system failure reporting. The current render foundation registers only one system; the
presence of more phases is a kernel capability, not evidence that separate physics/network systems are currently wired.
The event bus in `src/core/events.ts` offers typed buffered channels/readers; the current world-builder flow primarily
uses direct store subscriptions instead.

### World-builder UI and state flow

`WorldBuilderOverlay` is a thin alias for `WorldBuilderLayout`. The layout reads its bar/panel definitions from
`layout/config.json`, and view definitions from component-local JSON configs. It composes dynamic buttons and popovers
from the loaded collection, favorites/pinned tools, history and selected brush metadata.

The layout coordinates three kinds of state:

- React-local state for current bar/panel selection, active popovers, favorites, pinned/temporary collection tools,
  form values and overflow controls.
- The source and loaded-item stores in `src/shared/stores/`, consumed through `useSyncExternalStore`. These stores are
  in-memory; adding a collection source in the UI does not itself persist it across reloads.
- The world-builder scene store in `runtime/scene-state.ts`, which publishes the selected tool, its tunables and
  Inspect mode to the scene via subscriptions.

Collection loading flow:

1. A user adds or refreshes a local public path or remote URL in the Collection popover.
2. The layout resolves the source path, fetches and parses a catalog, and extracts its name, version and brush entries.
3. Each entry is mapped to a UI item and passed to `loadCatalogBrushes`. Profile metadata supplies labels, groups,
   icons, shape/filler type, settings, tunables, defaults, presets, spacing and reactions.
4. Results (including per-entry load errors) populate the loaded-items store. Filler-only entries remain available to
   the runtime but are not selectable as drawing tools.
5. Selecting an item updates the dynamic tool selection and publishes its runtime ID to scene state. The scene uses the
   runtime ID rather than relying on a global hard-coded brush registry.
6. Selecting an inspected stroke can route its owning brush settings to the tunables UI; edits to that stroke update the
   stroke record, while edits without a selected stroke set defaults for the next stroke.

Tool and view UI is metadata-driven in common paths, but `WorldBuilderLayout` is still the central integration module
and contains the source loading and callback orchestration. Do not treat all UI as independently discovered plugins.

### Brush collection and runtime flow

`public/brushes/catalog.json` is the default collection manifest. It lists brush directory paths, display metadata,
versions and the files each module may import. A brush directory usually contains:

- `brush.jsonc`: authored profile (shape or socket-filler type, tunable declarations/defaults, presets, settings groups,
  icons, spacing, and optional cross-brush reactions).
- `brush.ts`: module exporting the implementation hooks used by the scene.
- Additional `.ts` helpers explicitly named in the catalog entry.

`runtime/public-brush-runtime.ts` fetches each profile and its declared source files, parses JSONC, compiles TypeScript
with Sucrase, resolves declared relative imports and the `@sim/brushes/<family>` / `@sim/brush-kit` imports, then
validates required `generate()` or `fill()` exports. The loader maintains a runtime profile/module map keyed by a
canonical collection directory URL; the profile also retains the authored family name used by brush contracts and
history labels. This split lets the same family name occur in distinct collection sources.

**Trust boundary:** collection brush TypeScript is executable code. The loader uses dynamic function evaluation for
catalog-declared modules, so only load collections from sources the user trusts. The catalog is a declaration and
module boundary, not a sandbox.

Brush code implements the generic contracts from `src/brush-kit/index.ts`:

- `generate(stroke, context)` returns pieces or pieces plus sockets.
- `fill(sockets, stroke, context)` handles a matching socket type.
- `ground` replays terrain height/path/water operations.
- `initialParams(points, context)` derives initial values such as a surface level from the existing world.
- `surfaces(stroke, context)` describes custom surfaces such as water.
- `createAnimation(stroke, context)` returns mutable pieces and a per-frame update hook.
- `context` provides height and field sampling, nearby strokes, reactions/crossings and deterministic random values.

Only hooks needed by a brush need to be implemented. Brush families should use configuration data for authored
defaults/options and generic runtime contracts instead of adding brush-name-specific scene switches. A new helper module
must be added to that brush's `files` list.

### Drawing, terrain, rendering and editing flow

1. Pointer down in drawing mode raycasts the terrain and snapshots the currently selected tool/settings. Point spacing
   comes from the brush profile. Pointer movement samples the terrain; cancellation, Escape, blur and pointer-cancel
   discard a draft. Shape-specific minimum point counts are checked before commit.
2. On commit, the scene creates an immutable stroke record containing a UID, canonical brush runtime ID, shape,
   world-space points, merged parameters and a seed. `initialParams` may derive extra parameters. The record—not
   rendered meshes—is the saved working representation.
3. `stroke-state.ts` validates unique IDs and minimum points, updates the current document revision, selection and
   stroke list, and records the corresponding history action.
4. A changed stroke revision causes `rebuildStrokes` to replay terrain operations in stroke order, refresh terrain
   colors/normals, rebuild custom surfaces, generate brush pieces, fill sockets, and recreate or reuse animation state.
   Generated meshes carry their owning stroke UID for selection and inspection.
5. Terrain is currently a fixed 400-by-400 world grid with 220 subdivisions per axis. Height, path and water fields are
   in-memory float arrays. `brush-terrain.ts` replays operations using a stable pre-stroke snapshot when requested and
   samples fields bilinearly. Each document change currently rebuilds the terrain and generated output; incremental
   terrain invalidation/cache parity is not implemented.
6. The camera supports orbit, zoom, keyboard movement, pointer pan and two-finger pan/zoom. A bounded moving horizon/grid,
   fixed scene lighting/fog and shadowed Three.js meshes provide the current presentation.
7. Inspect is a selection mode, not a popover. It raycasts generated meshes and also checks ground-operation footprints;
   selected stroke points get draggable handles. Point movement, snapping/join behavior, Alt bypass and cancel behavior
   are handled by `runtime/stroke-controls.ts`.

The scene rebuilds the geometry from stroke intent after edits and history navigation; it does not persist live Three.js
objects as the document. Per-brush failures are logged while rebuilding, so a failed brush should be diagnosed from the
console/catalog load result rather than assumed to have rendered successfully.

### Undo, redo and settings history

`runtime/history-state.ts` stores an ordered timeline of stroke and settings entries plus undo/redo closures and a
cursor. Jumping to a history step invokes the required actions in order. A new action after undo truncates the redo
branch. `runtime/stroke-state.ts` records create/edit/remove operations, while layout callbacks add tunable/settings
actions. Selection changes and cancelled edits do not create history entries. `HistoryView` presents the timeline as a
grid/list with direct step navigation, undo and redo controls.

This is current in-memory editing history. It is not a durable document save/history service. The UI also exposes save,
import and export controls in the layout, but the existence of those controls should not be read as proof of a server,
cloud or collaborative persistence backend.

### Shared forms and UI configuration

`src/shared/form/types.ts` defines typed form fields, nested form layouts, options, callbacks and custom render templates.
`ConfigForm.tsx`, `form.tsx` and their helpers render and coordinate those definitions. Form defaults and setting-to-form
conversion are shared utilities. Collection view, history view, Inspect view and the top-level layout keep their UI
metadata in JSON configs and pass common form values and callbacks through the layout.

The shared DesignSystem currently consists of small reusable primitives rather than a separate UI package. Icons are
resolved through the shared icon registry. World-builder-specific UI remains in its feature folder.

### Tests, tooling and conventions

- TypeScript is strict (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`,
  `noUnusedParameters`, `verbatimModuleSyntax`) and targets modern ES with bundler module resolution.
- Use named exports; import types with `import type`. Avoid `any`, preserve null/undefined distinctions and use explicit
  interfaces for module boundaries.
- Biome is configured with two-space indentation, double quotes, semicolons and trailing commas; import organization
  is enabled. Follow the local file's established format.
- Vitest tests are colocated as `*.test.ts`; pure contracts and runtime behavior have the easiest unit-test boundary.
  Focused coverage lives alongside core events/results/scheduler and world-builder state, history, controls, terrain,
  crossings and catalog loading.
- Browser/WebGL behavior needs a browser check in addition to unit tests. Verify the canvas, brush catalog load, a
  representative committed stroke and console errors; HTTP success alone does not establish that rendering works.
- Primary package commands: `npm run dev`, `npm run dev:app`, `npm run typecheck`, `npm test -- <test-paths>`,
  `npm run build`, and `npm run build:player`.
- `README.md` contains older package names and setup claims that do not exactly match the current `src/` layout. Check
  `package.json`, `vite.config.ts` and the manifests before relying on an old command or directory description.

### Repository areas outside the frontend path

- `crates/sim-core`, `sim-ai`, `sim-server`, `sim-native`, and `sim-hub` are Rust workspace members defined in
  `Cargo.toml`. Their source is separately owned by those crates; do not infer that a Rust service participates in the
  canvas loop just because it is present in the repository.
- `src-tauri/` is the Tauri application shell. Its native integration is distinct from the browser entry path; web
  startup remains `index.html` → `src/main.tsx`.
- `src_old/` holds the legacy implementation used as a porting/reference source. New feature code belongs in current
  `src/` or in its authored public content area; avoid introducing runtime imports from `src_old/`.
- `docs/` includes architecture and product/implementation plans. Treat planning docs as intent, and verify behavior in
  current source before describing a feature as implemented.

---

## Previous v2 target design (aspirational reference)

The sections below preserve the earlier v2 product and architecture proposal. Their broad principles and future system
ideas remain useful, but their proposed `apps/`, `packages/`, and `data/` paths are not the current repository map.
For current code ownership and working flows, use **Current implementation** above.

---

## 1. Principles that shape every decision

| # | Principle | What it means for the code |
| --- | --- | --- |
| P1 | Ultra minimal core | The kernel knows nothing about rendering, walls, minds or networks. Everything else is a plugin. |
| P2 | Off costs nothing | A disabled plugin is not downloaded, not parsed, not ticked. Systems with no matching entities don't run. |
| P3 | One schema per thing | A plugin declares each setting and component field once. UI, files, JSON Schema, validation, network sync, tiers, age curves and AI tools are all derived from it. |
| P4 | Files are the truth | Authored content is plain JSONC + TS files. The app is an editor and a runtime over those files. |
| P5 | Strokes, not geometry | We save intent (strokes, params, seeds). Geometry is always regenerated. |
| P6 | One implementation, many policies | A game master and a player run the same commands; capabilities and limits decide what's allowed. |
| P7 | Phone first for performance | Every feature has a budget and a Low tier. If it can't run on a mid-range Android phone, it doesn't ship. |
| P8 | Server decides what matters | Anything that can be cheated (money, items, roles, access) is decided by a server, never a client or peer. |
| P9 | Elegant, quiet UI | The world fills the screen; views show a few controls; everything else is one tap away. |

---

## 2. System overview

```
┌──────────────────────────────────────────── SuperSim client (Tauri / browser) ───────────────────────────────────┐
│  Shell (React, thin): floating buttons that expand · settings sheet · schema forms · toasts · touch/mouse input  │
│  ─────────────────────────────────────────────────────────────────────────────────────────────────────────────── │
│  View plugins (lazy):  World Builder · Work Bench · Personality Studio · Designer · Player View ·                │
│                        Multiverse · Story Board · Sound Studio                                                   │
│  ─────────────────────────────────────────────────────────────────────────────────────────────────────────────── │
│  Feature plugins (lazy): render · look · build · wall.* · road.* · terrain · sky · mind.* · physics · audio ·    │
│                          graph · net · policy · age · possession · fields · …                                     │
│  ─────────────────────────────────────────────────────────────────────────────────────────────────────────────── │
│  Kernel (sim-core): world (ECS) · schema · plugin host · scheduler · events · commands/undo · config ·           │
│                     assets · serialization · jobs · random · clock · profiler                                      │
│  ─────────────────────────────────────────────────────────────────────────────────────────────────────────────── │
│  Platform adapter:  Tauri (fs, watch, native Rust) | Browser (hub over HTTP/WS) | Headless (Bun, server)          │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
        │  WebSocket / WebTransport (binary)                     │  WebRTC data channels (P2P groups)
        ▼                                                        ▼
┌──────── Region server (headless SuperSim under Bun) ────────┐   ┌──────── Other clients ────────┐
│  kernel + server/both plugins · authority · replication     │   └────────────────────────────────┘
└──────────────────────────────┬──────────────────────────────┘
                               │ local RPC
┌──────────────────────────────▼──────────────────────────────┐
│  SuperQvrn hub (Rust): login · player DB (SQLite) · ledger ·  │
│  signalling + TURN (coturn) · package registry · audit log    │
└───────────────────────────────────────────────────────────────┘
```

The same kernel and plugins run in three places: the client (with rendering), the headless region server (without),
and the client + host mode (both in one process).

---

## 3. Repository layout

Everything that belongs to SuperSim v2, in one list. Each area keeps SuperSim in its own `supersim` folder.

```
apps/supersim/                      the one app (shell + build flavours), dev server on port 1470
  src/shell/                        React chrome: floating UI, workspaces, schema forms, input
  src/platform/                     adapters: tauri.ts, browser.ts, headless.ts (+ gpu probe)
  src/builds/                       gm.ts / player.ts / server.ts: which plugins each build includes
  src-tauri/                        Tauri 2 (Windows, Android): fs, watcher, native commands
packages/supersim/                  all SuperSim TypeScript packages
  schema/    @sim/schema         schema DSL: types, validation, JSON Schema, binary encoding, migrations
  core/      @sim/core           kernel: world, events, scheduler, commands, config, plugin host, assets
  testkit/   @sim/testkit        test helpers: allocation probe, headless world, perf runner
  ui/        @sim/ui             floating UI kit, SchemaForm, panels, tables
  plugins/<id>/                     one folder per first-party plugin (render, world, camera, build, wall, …)
crates/supersim/                    all SuperSim Rust crates
  sim-native/                       generators, mesh ops, spatial index → WASM and native (Tauri)
  sim-hub-ext/                      SuperSim services on the hub (auth tokens, player DB, ledger, registry)
data/sim/                           v2 projects (legacy keeps data/supersim/)
docs/supersim/                      plan · architecture · implementation · engineering
biome.json, tsconfig.sim.json,      repo-root config used only by SuperSim v2 (lint/format scope,
tsconfig.sim-kernel.json            strict TypeScript, no-DOM kernel settings)
```

Legacy, kept separate and never imported: `apps/supersimlegacy` (dev ports 1420/1421), `packages/sim-engine`.

Notes:

- `sim-core` and `sim-schema` have zero runtime dependencies except bitECS. They run in browsers, workers and Bun.
- The existing hub crates (`sim-hub`, `sim-server`, `sim-store`) are reused where they fit; `sim-hub-ext` adds only
  SuperSim-specific services. To verify in phase 0 what they already provide.
- Legacy (`apps/supersimlegacy`, `packages/sim-engine`) is never imported. Code is copied in deliberately, with
  tests, and a note in the decision log.

---

## 4. Kernel (`sim-core`)

Target: under ~15 KB gzipped, no rendering, no DOM. Every module below is small and replaceable.

### 4.1 World and entities

- **ECS:** bitECS (0.4) for storage and queries. Numeric component fields are struct-of-arrays typed arrays.
- **Identity:** every entity has a stable **uid** (ULID string) used in files, network and references, and a
  runtime **eid** (number) used by bitECS. The kernel keeps a two-way map.
- **Non-numeric fields** (strings, lists, refs, blobs) live in side tables keyed by eid, declared by the same schema.
- **Ownership:** each entity records its **authority** (`local`, `server`, or a peer/player id) for networking.
- **Storage (built):** numbers, booleans and vectors (`float`, `int`, `bool`, `vec2`, `vec3`, `range`) are typed arrays
  per field (`Float32Array`, `Int32Array`, `Uint8Array`; vectors as one array per axis); other fields are side tables.
  Arrays start at a set capacity and double when needed, so systems read `world.store(C).field` at the start of
  each run and never keep the array across frames. Component names are unique per world (they key queries,
  files and the network). Queries are registered once with bitECS and return its dense array (no allocation).

```ts
interface World {
  create(uid?: Uid): Eid;
  destroy(eid: Eid): void;
  add<C>(eid: Eid, comp: ComponentDef<C>, init?: Partial<C>): void;
  remove(eid: Eid, comp: ComponentDef<any>): void;
  get<C>(eid: Eid, comp: ComponentDef<C>): Readonly<C>;      // view, no allocation in hot paths
  set<C>(eid: Eid, comp: ComponentDef<C>, patch: Partial<C>): void;
  query(...comps: ComponentDef<any>[]): Query;                 // cached, iterates eids
  uidOf(eid: Eid): Uid; eidOf(uid: Uid): Eid | undefined;
}
```

### 4.2 Schema system (`sim-schema`)

One DSL describes settings, component fields and asset files.

```ts
const WallParams = s.struct({
  height:    s.float(2.4, { min: 0.5, max: 12, step: 0.1, unit: "m", ui: "handle", sync: "server" }),
  moss:      s.float(0.2, { min: 0, max: 1, age: "rise" }),         // can follow an age curve
  stoneSize: s.range(0.2, 0.5, { min: 0.05, max: 2 }),
  colour:    s.color("#c9b79c", { palette: "stone" }),
  density:   s.float(1, { tiers: { low: 0.5, medium: 0.8, high: 1 } }),
}, { version: 2, migrate: { 1: (v) => ({ ...v, moss: v.mossAmount }) } });
```

| Field metadata | Used by |
| --- | --- |
| type, default, min/max/step, unit, enum, palette | validation, UI, JSON Schema |
| `ui` hints (slider, handle, colour wheel, curve, hidden) | schema forms and in-world handles |
| `sync`: `local` / `owner` / `server` | replication (§14) |
| `tiers` | quality tiers (§17) |
| `age` curve slot | age system (§10.5) |
| `cap` capability for editing it | policy (§15) |
| `version` + `migrate` | loading old files |

Files record a struct's format version under `$format` (separate from an asset's content `version` in the
meta-main). Files without `$format` are treated as current; files from a newer format load with a warning.

Outputs: TS types (inferred), defaults, a fast validator, **JSON Schema files** for IDE autocomplete, form
descriptions, binary encoders for networking (quantized by step/precision).

### 4.3 Plugin host

```ts
definePlugin({
  id: "wall", version: "0.1.0",
  needs: ["build", "render"],              // resolved and loaded first
  runs: "both",                            // client | server | both
  gmOnly: false,                           // excluded from player builds when true
  settings: WallSettings,                  // schema
  components: { Wall, WallPiece },
  systems: [{ phase: "sim", query: [Wall], run: tickWall, budgetMs: 0.2 }],
  commands: [placeWall, tuneWall],         // each with a capability id
  assets: [{ kind: "wall-variant", ext: ".wall.jsonc", schema: WallVariant }],
  tools: [wallBrush], panels: [], sounds: [],
  tiers: { low: { maxPiecesPerFrame: 200 } },
  setup(ctx) { /* register, subscribe */ return () => { /* dispose */ }; },
});
```

- Plugins are ES modules loaded with dynamic `import()`. The manifest is read without loading the code, so the host
  can resolve dependencies, builds and capabilities cheaply.
- **Lifecycle:** resolve → load → `setup(ctx)` → running → dispose (on disable or hot reload). Hot reload disposes and
  re-sets-up the plugin while keeping world data.
- **Context (`ctx`)** is the only door into the kernel: world, events, commands, config, assets, jobs, clock, random,
  services. Plugins never import each other; they use **services** (named, typed interfaces another plugin provides),
  components and events.
- **Services:** `ctx.provide("terrain.height", impl)` / `ctx.use("terrain.height")`. Missing optional services degrade
  gracefully.

### 4.4 Scheduler and clock

- **Fixed simulation step** (default 60 Hz desktop, 30 Hz Low tier, server tick per zone 10–60 Hz) plus a variable
  render step with interpolation.
- **Phases:** `input → sim → physics → late → net → render`. Plugins register systems into phases with an order hint.
- A system runs only if its query is non-empty or it's marked `always`.
- **Time scale** is resolved per entity from time fields (§10.6): the scheduler passes each system a `dt` per group,
  so slowed zones and frozen targets need no special code.
- **Budgets:** each system declares `budgetMs`; the profiler records actual time and flags overruns.

### 4.5 Events

- Typed channels: `defineEvent<Payload>("build.piece.appeared")`.
- Per-frame ring buffers with pooled payloads (no allocation in steady state). Consumers read during their phase.
- Events crossing the network are declared `net: true` and encoded by schema.

### 4.6 Commands, undo and authorization

Every change to authored or world state is a **command**: from a brush, a schema form, a script, MCP, or the network.

```ts
defineCommand({
  id: "wall.place", cap: "build.wall.place",
  args: s.struct({ stroke: StrokeSchema, variant: s.ref("wall-variant") }),
  cost: (args, ctx) => ({ stone: strokeLength(args.stroke) * 4 }),   // used by policy (§15)
  apply(args, ctx) { /* create entities */ return inverse; },      // returns an inverse for undo
});
```

Pipeline: `issue → authorize (policy) → predict locally → (send to authority) → confirm / reject → journal`.

- **Undo** is per actor (each game master has their own stack). Players get a refund window instead (policy).
- The **journal** feeds the audit log (game master actions), replays, and the beta/publish diff.
- Offline/local worlds authorize locally with the game master policy (`*`).

### 4.7 Config layering

`built-in defaults (read-only) → project → world → zone → entity override`, resolved per key with change
notifications. Every layer is a file (§5). Quality tier values are a layer too.

### 4.8 Assets

- An **asset kind** = extension + schema + owning plugin + loader. The registry indexes the project folder and
  built-in packs.
- **Built-ins** are read-only; "Make a copy" creates a project asset with a new id and a `copiedFrom` link.
- References between assets use ids (`"mind:grumpy-bridge"`), resolved lazily.
- Code assets (`.ts`) belong to their data asset (`brick.wall.jsonc` + `brick.wall.ts`).

### 4.9 Serialization

- JSONC read (comments, trailing commas) and a **stable writer** (key order from schema, 2-space indent, small
  diffs). Legacy's `json-writer` is the starting point.
- Unknown keys are preserved on save (forward compatibility); versioned migrations on load.

### 4.10 Jobs (workers)

- A tiny job API: `ctx.jobs.run(kind, input, { priority, transfer })` → promise. A worker pool sized by device
  (1–2 on phones, up to cores-1 on desktop).
- Inputs/outputs are typed arrays and transferables; `SharedArrayBuffer` where cross-origin isolation is available
  (Tauri: yes; browser: needs COOP/COEP headers from the dev server and hub).
- Job kinds are registered by plugins and may be TS or WASM (`sim-native`) implementations behind one interface.

### 4.11 Random, profiler, platform

- **Random:** seeded, splittable (per stroke, per piece, per entity) so rebuilds and network replays match.
- **Profiler:** per-system time, per-plugin memory estimate, draw calls and triangles (from render), allocations in
  tests. Feeds the perf HUD and Work Bench cost panel.
- **Platform adapter** interface the kernel and plugins depend on:

```ts
interface Platform {
  kind: "tauri" | "browser" | "headless";
  fs: ProjectFs;               // read/write/list within allowed roots
  watch(root: string, cb: (changes: FileChange[]) => void): Unsubscribe;
  native?: NativeBridge;       // Tauri commands (Rust), absent in browser/headless
  gpu?: GpuInfo;               // probe result for tiers
  net: NetTransports;          // ws, webtransport?, webrtc?
  storage: KeyValue;           // device prefs (not authored content)
}
```

---

## 5. Data and files

### 5.1 Project layout (default, configurable)

```
data/sim/<project>/
  project.jsonc                 name, version, plugins (+versions), builds, default world
  settings.jsonc                project-level settings layer
  worlds/<world>/
    world.jsonc                 world settings, places, enabled plugins override
    strokes.jsonc               strokes (the source of truth for built things), chunked by cell if large
    entities.jsonc              placed entities (uid, components, mind instance refs)
    zones.jsonc                 zones and their rules
  components/   *.wall.jsonc, *.window.jsonc, …, + .ts generators
  bodies/       *.body.jsonc (forms, body actions)
  abilities/    *.ability.jsonc (+ .ts)
  tools/        *.tool.jsonc (+ .ts)
  minds/        *.mind.jsonc
  missions/     *.mission.jsonc
  screens/      *.screen.jsonc, widgets/*.widget.jsonc
  sounds/       *.sound.jsonc, *.music.jsonc, recordings/*.ogg
  looks/        *.look.jsonc
  roles/        *.role.jsonc, policies/*.policy.jsonc, recipes/*.recipe.jsonc
  places/       *.universe.jsonc, *.planet.jsonc, *.area.jsonc
  .schemas/     generated JSON Schemas (for IDEs), not hand-edited
```

- Every file has `"$schema": "../.schemas/<kind>.json"` so VS Code validates and autocompletes.
- **Evolved state** (mind instances, ages, ownership, ledgers) is runtime state: saved in the world's state file
  locally on explicit Save, and in the server's database online. Authored assets never change by themselves.

### 5.2 Live reload

File watcher (Tauri native or hub in browser) → debounce → parse + validate → on success, swap the asset and notify
dependents (e.g. regenerate pieces using a changed wall variant); on failure, keep the last good version and show a
non-blocking error card with the line and message.

### 5.3 Saving

No autosave. Save writes changed files only, after a confirm (or "Save as copy"). The app tracks dirty files and
shows them in the save sheet. Game master edits made online are commands to the server, not file writes (§16).

---

### 5.3a Project folder (built in P1.4)

A project is a folder: `data/sim/<project>/` on the hub machine (through `sq.fs.*`), chosen with `?project=`.

- `world.jsonc`: every entity as its uid plus each registered component, written through the component's schema
  (decimals rounded to 5 places, sorted by uid for small diffs). Unknown components are reported on load.
- `settings.jsonc`: the project settings layer, flat `plugin.field` keys, with `$schema` pointing at
  `.schemas/settings.json` (generated from every running plugin's settings schema) so VS Code autocompletes.
- Saving is explicit with a confirm listing the files; only files whose text changed are written; Save as copy
  writes every file to another project. Edits made outside the app reload live; a broken file keeps the last
  good version; a world edited outside while there are unsaved changes here asks which to keep.

### 5.4 Meta-main: index, versions and cloud assets

```jsonc
// main.meta.jsonc
{
  "$schema": ".schemas/meta-main.json",
  "game": "glade-of-echoes", "version": "1.4.0", "channel": "live",      // or "beta"
  "app": { "min": "0.9.0" },
  "plugins": { "wall": "0.3.1", "mind": "0.2.0" },
  "assets": [
    { "id": "wall:mossy-stone", "kind": "wall-variant", "version": "7",
      "hash": "sha256:…", "src": "components/mossy-stone.wall.jsonc",       // local path or https://… (hub/CDN)
      "code": { "hash": "sha256:…", "src": "components/mossy-stone.wall.js" },
      "deps": ["mat:stone@3"], "lazy": "area" }
  ],
  "worlds": [{ "id": "glade", "src": "worlds/glade/" }],
  "parent": "1.3.2",                                                       // previous version (rollback)
  "gameKey": "ed25519-pub:…",                                              // game identity (fingerprint of the game public key)
  "signature": "ed25519:…"                                                 // over the canonical file, by a game god (live and beta)
}
```

- **Game identity:** `gameKey` is the identity, not the `game` name. Session handshake (hub, P2P, server) exchanges
  `{ gameKey, version, metaHash }` and verifies `signature` against `gameKey`. Same key + same hash → join; same key +
  different hash → update (or join if `compat` ranges allow); different key → refuse ("different game"); unsigned or
  bad signature → local/private GM sessions only. Forking a game generates a new key pair. Game god private keys are
  stored by the hub (encrypted) and in the OS keystore on GM devices; key rotation is a signed record in the
  meta-main chain (`parent`).

- **Resolver:** asset ids resolve through the active meta-main (plus optional per-world pins `id@version`). The asset
  registry (§4.8) reads it instead of scanning folders when a game is loaded from a meta-main.
- **Sources:** local file paths (game master projects), the hub, or a CDN URL. A content-addressed cache
  (`hash → bytes`) on each device makes updates download only changed assets; the cache is shared across versions.
- **Atomic update:** fetch new meta-main → verify signature → fetch needed assets (lazy entries on demand) → verify
  hashes → switch. The previous meta-main stays active until the switch.
- **Version bumps:** saving an asset whose canonical content hash changed increments its `version` and appends a
  history record (`author, time, note, hash`) to the asset's sidecar history (`*.history.jsonc`, or the hub
  history online). Code changes bump the owning asset.
- **Game master build** can open any meta-main (local, live, beta, a past version) and switch at runtime; the
  **player build** embeds one at build time and only updates it from the hub.
- **Channels:** live and beta are two meta-main files; the beta flag makes a GM's runtime use beta entries where they
  exist and live for the rest.

## 6. Rendering (`render`, `look`, `gi` plugins)

- **Renderer:** three.js `WebGPURenderer` (`three/webgpu`), automatic WebGL2 fallback. Pinned three.js version.
- **Shaders:** TSL only, from a shared **node library** (`look` plugin): toon/soft lighting, colour ramps, wobble,
  wind, age blends (moss, rust, cracks as parameters), outline, hue-shifted shadows.
- **ECS → scene sync:** render-side components (`Renderable`, `InstanceOf`, `LightRef`) map entities to:
  - an **instancing manager**: one `InstancedMesh`/`BatchedMesh` per (geometry, material) with per-instance
    attributes (colour jitter, age, wear, seed), so thousands of stones are a few draw calls;
  - static chunks merged per cell when stable, re-split on edit.
- **Post pipeline:** three's node-based post-processing in TSL: AO (GTAO), fog, sun shafts, DOF / tilt-shift,
  colour grade, outline, pixel-art. Each pass declares tier support.
- **Lights:** registry with clustering (WebGPU) or limited forward lights (WebGL2), day/night switching.
- **GI:** staged: sky/sun + AO + hemisphere fill → irradiance probe grid updated over frames (WebGPU compute) →
  research track for ray-marched GI. The world must look good with GI off.
- **Frame:** `render` phase culls (frustum + distance + cell), updates instance buffers dirty ranges only, renders,
  then post. Dynamic resolution on mobile.

---

## 7. Building pipeline (`build` + component plugins)

### 7.1 Data

```ts
interface Stroke {
  id: Uid; family: string; variant: string;           // "wall", "wall.brick"
  shape: "polyline" | "area" | "point";
  points: Float32Array;                               // x,y,z,(width),(height) per point, packed
  params: Record<string, unknown>;                    // variant params (validated by schema)
  flags: number; seed: number; owner?: ActorId;
}
```

### 7.2 Generators

A variant's generator is a **pure function**:

```ts
type Generator = (input: {
  stroke: Stroke; params: Params; seed: number;
  ctx: GenContext;                                    // terrain height, neighbour summaries, fields, tier
}) => PieceSet;                                        // instances (by prefab), meshes, sockets, fields, colliders
```

- Pure + seeded → reproducible on any machine (server can regenerate colliders without a GPU).
- Runs in a worker via jobs (TS first, WASM when hot). A **preview** generator (cheap, same frame) and a **full**
  generator (≤ ~100 ms for an edited region).

### 7.3 Dependency graph and rebuild scheduler

- Each piece set records the strokes, cells and fields it read. Changing a stroke marks dependents dirty.
- The scheduler processes dirty work by priority (under cursor first), within a per-frame budget, cancelling
  outdated jobs. Results arrive as pieces → diffed against current pieces → feel hooks fire for added/changed/removed.

### 7.4 Spatial index, neighbours, sockets, fields

- **Spatial index:** 2D cell grid + per-cell BVH over stroke segments and piece bounds, with height ranges.
- **Neighbour events:** after a stroke changes, the index finds overlapping strokes; families declare **reactions**
  as data ("`road` crossing `wall` → request socket `door` at intersection"), so no family imports another.
- **Sockets:** typed slots (`door`, `window`, `roof`, `lamp`…) produced by generators; filled by any plugin whose
  manifest declares that socket type.
- **Fields:** per-wall distance fields (window damage), terrain masks (paths cut grass), wetness. Stored as vertex
  attributes or small textures; readable by generators and TSL.

### 7.5 Feel hooks

`piece.appeared / changed / removed` events carry material tags; `look` animates (grow, settle, morph) and `audio`
plays the mapped sounds. Construction sites (player builds) stretch the same animation over build time.

---

## 8. Entities: bodies, forms, controllers

- **Body** (`*.body.jsonc`): a set of components + forms + **body actions** (walk, fly, creak, glow…) it can perform.
- **Form:** a named component set (mesh/skeleton/controls/camera). Transform = swap forms with a transition; identity,
  mind, inventory and stats stay on the entity.
- **Controller:** exactly one active per entity: `mind` (AI), `player:<id>`, `gm:<id>`, or `none`. Possession =
  switching the controller. The quiet mind still observes (memories keep forming).
- **Spirit:** a lightweight entity representing an unbound player (joining, after death).
- **Camera (`camera` plugin):** a `CameraRig` interface (`update(target, dt, input) → pose`) with rigs as small
  plugins: orbit, fly, third, first, top, side, cinematic. One active rig per viewer; outside Player mode it is always the builder rig (orbit + fly), and the camera button shows only in Player mode (bottom right, above the assistant); switching blends pose (position,
  look target, up, FOV) over a short time. **Allowed modes** = intersection of the possessed form's camera list,
  zone rules and role grants (policy), overridden by Story Board camera cards (set / lock / unlock / shot) while they
  run; game masters bypass with the `camera.any` capability. Camera state is local; spectate streams the pose of
  the spectated player.

---

## 9. Graph runtime and code

- **One graph runtime** (`graph` plugin) for behaviour, abilities, tool logic, mind effects, missions, Designer
  links and player logic pieces. Graphs are JSONC; nodes are typed and come from plugins; graphs compile to
  closures once (no per-frame interpretation overhead).
- **Code assets** (`.ts`): in the game master build, transpiled in-app with esbuild-wasm (lazy-loaded only in the
  Work Bench) or by the IDE/Vite in dev. Published packages ship **pre-compiled JS**, so player builds never contain a
  compiler.
- Code runs with a `ctx` API (no raw kernel internals). Trust model: code is authored by game masters and reaches
  players only after game god approval (§16). A stricter sandbox (worker isolation) is a later option (§21).

---

## 10. Gameplay systems

### 10.1 Abilities, tools, items

- **Ability** (`*.ability.jsonc` + optional `.ts`/graph): requirements (to learn, equip, use), cost, cooldown,
  targeting, effect graph, granted capabilities and body actions.
- **Tool / item** (`*.tool.jsonc`): a body (look), use-requirements, abilities it grants while held, durability (an
  age-driven field), recipe refs.
- **Recipes:** inputs → output, time, workstation, requirements. Executed by the server (§15).

### 10.2 Minds (`mind.*` plugins)

- `Mind` component (fixed size): OCEAN floats, quirk ids, needs (≤5), memory ring (capped, e.g. 16/8 for light minds),
  relationship ledger (side table), goals, schedule ref, story beats.
- Pipeline per world event: perception gate → relevance (traits) → importance → merge → capped insert; decay is
  computed on read.
- **Decision:** utility scoring over options from body actions + abilities; schedule as default; effects rules
  (criteria → body action) evaluated when inputs change, not every tick.
- **LOD:** focus / near / far / sleeping with per-tier budgets; sleeping minds fast-forward on wake.
- **Respond:** topic → template selection with mood/memory slots; `mind.llm` (optional) replaces phrasing only.
- **Instances:** mind asset (authored, read-only at runtime) + instance state (evolved, saved with the world / server).

### 10.3 Story Board (`story` plugin: missions, story, automations, schedulers)

Board graphs (mission, story, screen flow, automation, scheduler, world event) on the graph runtime; schedulers use a game
clock + real-time cron, run server-side for live games. Mission state per participant (server-side online); triggers via events; rewards via
commands (so they pass policy and ledger).

### 10.4 Possession (`possession` plugin)

Controller switching, join/death flow, re-possession trials as a pluggable **challenge** interface (designed later).
Rules from roles and zones.

### 10.5 Age (`age` plugin)

- `Age { born: time, rateLog ref, stage }`. Effective age = integral of rate over time, computed on read and cached
  per frame for visible entities only.
- Fields with an `age` curve read `curve(effectiveAge)`; stage thresholds trigger a regenerate.
- Ageing and restoring are commands (`time.age.entity|group|area`, `restore.*`) with costs and requirements.

### 10.6 Fields: time, force, space (`fields` plugin)

- **Time fields:** shapes with a time scale; the scheduler resolves per-entity `dt`.
- **Force fields:** shapes with a force law, applied in the physics phase (Rapier).
- **Space links:** portals/teleports via the spatial index and network re-homing.
- All created by abilities or game masters through commands; server-authoritative online.

### 10.7 Places (`places` plugin)

Universe → world/planet → area → zone as assets; each a config layer (gravity, sky, time rate, Look). Alternate
realities = an overlay of stroke/entity diffs on a base world; switching reality applies or removes the overlay.

### 10.8 AI assistant (`assistant` plugin + `mcp` plugin)

The assistant can do **anything a game master can do**, because it only acts through commands (the same surface
`mcp` exposes): every action is policy-checked, journaled, shows in history and can be undone.

- **Context, gathered per turn (cheap first, rich on demand):**
  - **Screen:** current workspace, open panel / dock, picked tool, selection (ids + schema values), camera pose.
  - **What you see:** a downscaled **viewport snapshot** (render target read-back) and, for UI, the panel/dock state
    as structured data; attached when the model supports images or when the user asks about "this".
  - **World:** a compact summary (places, counts by family, nearby entities, active boards), queried through
    read-only tools rather than dumped.
  - **Recent:** last N history steps, errors and warnings, perf counters (fps, frame budget), net state.
  - **Files:** active meta-main, the asset being edited, its schema.
- **Models (`assistant.model` providers):** off; **local** (WebGPU in-browser models, or a local server such as
  llama.cpp / Ollama via Tauri); **remote** (user's own key, any OpenAI-compatible or Anthropic endpoint).
  **Routing** per task: small local model for quick edits, bigger/remote for planning, vision for "look at this".
- **Agents:** the assistant can **spawn sub-agents** for long or parallel jobs ("dress the whole village",
  "write 5 side quests"), each with its own scope, budget (steps, time, tokens) and allowed command set; they run
  in the background, report progress in the chat card, and their changes arrive as a **reviewable batch** (one
  history group: accept / undo).
- **Permissions:** per command class: auto, ask first, never. Defaults: build/edit auto; delete, publish to beta,
  player changes, spending, network actions = ask first. Players' assistant (if enabled in a game) is limited by
  their role like any player.
- **Memory:** per game master notes and preferences (files), per-world notes; opt-in, viewable, deletable.
- **Extensibility:** external MCP servers can be added as extra tools (e.g. a docs search); plugins register
  their own assistant tools and context providers.
- **Everything is config files:** look and feel, providers, routing, permissions, agents (schemas, live reload).

---

## 11. UI architecture (shell + view plugins)

- **Shell** (React): view host, dock (tools of active plugins), command palette, schema form renderer, sheets/cards,
  toasts, layout grammar (phone portrait/landscape, tablet, desktop), input router (touch gestures, mouse, keyboard,
  gamepad).
- **Views** are plugins contributing: layout regions, tools, panels, and sub-views. Lazy-loaded; closed views hold
  no React tree and no subscriptions.
- **SchemaForm** renders any schema with the same rules everywhere (scrolls itself, rows shrink, 44 px touch targets).
- **In-world UI:** handles and gizmos are plain three.js, driven by `build` handle declarations.
- **Designer screens (runtime):** widgets render to canvas/three (charts) or light DOM (forms); data sources pull at set
  rates; transforms are small pure functions; links are graph edges.

---

## 12. Audio (`audio` plugin, Sound Studio view)

Web Audio engine: buses (music, sfx, voice, ambience, ui) → master; 3D panners for emitters; effect chains per sound,
bus or zone; procedural recipes rendered once to cached buffers (in a worker); adaptive music as stems with
state-driven gains and beat-quantized transitions; voice limits per bus. Headless servers load no audio plugin.

---

## 13. Physics (`physics` plugin)

Rapier (WASM) in the physics phase; colliders from generator output (pieces) and bodies; queries (ray, overlap,
sweep) as a service; force fields applied here; deterministic enough for prediction (same step, same inputs), not
lockstep-deterministic across machines.

---

## 14. Networking (`net` plugin + region server)

### 14.1 Topology

| Mode | Authority | Transport |
| --- | --- | --- |
| Local / offline | the local process | none |
| Client + host (P2P group) | the host peer | WebRTC data channels; hub signalling; TURN fallback |
| Online world | region server (headless SuperSim under Bun) | WebSocket (binary) now, WebTransport later |

The hub (Rust) issues signed **session tokens** at login; region servers verify them and fetch roles/grants.

### 14.2 Replication

- Derived from schema `sync` flags: `server` fields are sent by the authority; `owner` fields by the controlling
  client (validated); `local` never.
- **Interest management:** world cells; each client subscribes to cells around its body/camera (+ explicit
  subscriptions, e.g. a game master viewing a far zone).
- **Snapshots:** per tick, per client: changed fields of entities in interest, delta against last acked snapshot,
  quantized by schema precision, bit-packed. Per-zone tick rates.
- **Commands** travel client → server as `{ id, args, seq }`; server replies confirm/reject (+ corrections).
- **Prediction:** owner predicts its own body and its commands; reconciliation on correction; others interpolated.
  Arenas (P2P) may use rollback.

### 14.3 Scaling

One region server per world at first; then zones/areas split across processes with hand-off at borders; places
(§10.7) map naturally onto servers.

---

## 15. Permissions and policy (`policy` plugin)

- **Capabilities:** dotted ids from commands (`build.wall.place`), with wildcards (`build.*`, `*`).
- **Grants:** from role, body, held items, progression (titles/levels), temporary grants (game master), and zone
  flags. Effective set = union of grants, minus zone denials.
- **Limits** attached to grants: where (zones/plots), what (catalogue), how much (quotas), cost (ledger), time and
  workers, tuning ranges, refund window.
- **Evaluation:** `authorize(actor, command, args) → allow | deny(reason) | allow-with(cost, time)`. Pure and fast;
  runs on the client for preview (red ghost) and on the server for truth.
- **Game modes** (Creative, Survival, Adventure) are policy presets (`*.policy.jsonc`).
- **Game masters:** roles with scoped `*` (world, zone, event, moderator, builder). Unlimited inside scope; every
  action audited.

---

## 16. Persistence, players and publishing (hub side)

### 16.1 Player database (SQLite on the hub)

Tables (outline): `accounts`, `roles`, `account_roles`, `grants` (with expiry), `titles`, `inventory`,
`ledger` (append-only: account, amount, currency, reason, ref, time), `progress`, `playstyle` (opt-in aggregates),
`bans`, `audit_log`, `world_state` (evolved entity state per world, chunked), `mind_instances`.

### 16.2 Game master collaboration

Commands from game masters go through the region server like any command; presence (cursor, selection, editing
lock) is an ephemeral channel; soft locks are advisory per entity/stroke; undo stacks are per actor.

### 16.3 Publishing pipeline

```
Local (author's files)
  └─ publish to beta → package: zip(files + compiled JS + assets) + manifest(id, version, deps, plugins, author,
                        sha256 per file) → hub registry, channel "beta"
       └─ beta flag on (any GM/god) → their runtime loads beta packages on top of live
       └─ game god review: diff vs live, automated checks (schema, tests, phone perf profile, size)
            └─ approve → signed (ed25519, game god key) → channel "live" → servers + clients pull
            └─ reject (notes) / withdraw
  rollback: switch "live" to the previous signed version (one step)
```

- Each approval writes a new **live meta-main** (§5.4) listing the package's assets with versions and hashes; beta
  writes the **beta meta-main**. Rollback re-points live to the parent meta-main.
- Clients and servers only load **signed** live packages; beta packages load only for authenticated GMs/gods with
  the beta flag on.
- Data-only packages hot-load; packages with code apply on next session/server restart.

---

## 17. Platforms, builds and tiers

### 17.1 Builds

| Build | Includes | How |
| --- | --- | --- |
| Game master | all plugins, all views, esbuild-wasm (lazy) | `apps/supersim/src/builds/gm.ts` |
| Player | `gmOnly: false` plugins only, play views, no compilers | `builds/player.ts`; Vite tree-shakes the rest |
| Server | `runs: server | both` plugins, headless platform | `builds/server.ts`; bundled for Bun, no three.js |

Build flavour is a compile-time constant; powers are still granted by the server at runtime.

### 17.2 Platforms

Windows (Tauri, WebView2) and Android (Tauri, system WebView) first; browser second; others best-effort. Android
WebGPU availability is probed at start; WebGL2 fallback always works.

### 17.3 Quality tiers

GPU probe + frame-time controller pick Low / Medium / High. Each plugin's `tiers` block and schema `tiers` metadata
give per-tier values. Dynamic resolution on mobile; rendering pauses when idle/backgrounded.

---

## 18. Performance architecture

| Budget (initial, to be measured) | Phone (Low/Medium) | Desktop iGPU |
| --- | --- | --- |
| Frame | 33 ms (30 fps) | 16.6 ms (60 fps) |
| Kernel + sim systems | ≤ 4 ms | ≤ 3 ms |
| Minds | ≤ 0.5 ms | ≤ 1 ms |
| Build rebuild (main thread share) | ≤ 2 ms | ≤ 2 ms |
| Draw calls (typical glade) | ≤ 150 | ≤ 400 |
| Cold start to empty world | ≤ 2 s | ≤ 1 s |
| Shell + kernel + render JS (gz) | ≤ 250 KB | same |

Tools: per-system timings, allocation counter in tests (`sim-testkit`), perf scenes run headless in CI with
recorded budgets, and a manual phone check per milestone.

---

## 19. Testing strategy

- **Unit:** kernel modules, schema, policy evaluation, generators (pure, seeded → snapshot tests of piece sets).
- **Headless world tests:** `sim-testkit` runs a world with plugins and a fake platform (no GPU).
- **Perf tests:** scripted scenes measuring system time, allocations, piece counts.
- **Render checks:** headless Chrome with real GPU flags (legacy's CDP harness) for screenshots and fps.
- **Net tests:** server + N simulated clients in one process; latency/loss injection.
- **Device checks:** Windows laptop + mid-range Android each milestone.

---

## 20. Decision log

| # | Date | Decision | Why |
| --- | --- | --- | --- |
| D1 | 2026-10-28 | three.js `WebGPURenderer` + TSL only; Babylon dropped | One engine, one shader source; legacy pain |
| D2 | 2026-10-28 | Tauri 2 from day one; Rust via WASM and native | Windows + Android, low-level power |
| D3 | 2026-10-28 | Kernel tiny; `build` services as a foundation plugin | Ultra minimal core |
| D4 | 2026-10-29 | Strokes are the saved truth; geometry regenerated | Small files, undo, alternate realities |
| D5 | 2026-10-29 | One app, game master / player / server builds | No duplicate code; powers from server |
| D6 | 2026-10-29 | Capabilities + policy for all commands | Builder powers as player abilities, safe multiplayer |
| D7 | 2026-10-29 | Everything is JSONC + TS files with exported JSON Schemas | IDE editing, live reload |
| D8 | 2026-10-29 | Publish to beta → game god approval → signed live packages | Safe distribution, rollback |
| D9 | 2026-10-29 | Defaults assumed for open questions: data in `data/sim/`; TS scripts first, graph runtime from phase 5; MCP from phase 1 | Unblock planning; revisit if the user decides otherwise |
| D10 | 2026-10-29 | A meta-main file indexes and versions every asset; GM builds pick one, player builds embed one and update it; assets local or cloud, content-addressed | Small updates, cloud assets, rollback, per-asset versions |
| D11 | 2026-10-29 | Game identity is the game key (signature public key), not the name; handshake compares key + meta-main hash | Know if peers are on the same game and version; forks become distinct games |
| D12 | 2026-10-29 | AI assistant acts only through commands (MCP surface), with screen + viewport + world context, local/remote models, sub-agents, per-command permissions; its own Assistant workspace | "Do anything" safely: undoable, policy-checked, configurable |

---

## 21. Suggestions and ideas

Collected while coding; reviewed at each phase end. (Empty at start.)

| Date | Idea | Status |
| --- | --- | --- |
| 2026-10-29 | Worker-isolated sandbox for game master code (stricter than trust + approval) | Later |
| 2026-10-29 | Ray-marched GI research track (after probe GI) | Later |

- **2026-10-29 (P0.13):** on a 10 km camera trip in Chrome (WebGPU, perf overlay on) the JS heap grew ~6 KB per
  frame. Our own systems are measured allocation-free in tests; next step is to profile `WebGPURenderer.render` and
  the overlay in the browser's allocation profiler and keep the per-frame budget near zero.
