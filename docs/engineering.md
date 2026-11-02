# SuperSim v2: engineering plan (how we write the code)

Companion to [architecture.md](architecture.md) (what the system is) and [implementation.md](implementation.md)
(the order we build it in). This file says **how** the code is shaped, so it stays simple to read, has no
duplication, and stays fast. It is a living document: changes go in the decision log of architecture.md.

---

## 1. Goals, in order

1. **Correct and simple.** Anyone can open a file and understand it in one read.
2. **Fast where it matters.** The frame loop, generators and rendering follow strict performance rules (§6).
   Everything else optimizes for clarity.
3. **One way to do each thing.** One source of truth per concept; no copy-pasted logic (§4).
4. **Measured, not guessed.** Performance and allocation budgets are tests, not opinions (§8).

---

## 2. Layers and dependency rules

Code depends **downward only**. No cycles, no reaching sideways.

```
apps/supersim (shell, builds, platform adapters)          ← React lives only here and in sim-ui
   ↓
packages/supersim/ui (floating UI kit, SchemaForm, panels, tables)
packages/supersim/plugins/* (features: render, build, wall, mind, story, assistant, …)
   ↓
packages/supersim/core (kernel: world, commands, scheduler, plugins, assets, events, jobs)
   ↓
packages/supersim/schema (schema DSL: types, validation, JSON Schema, encode/decode)

crates/supersim/sim-native      (Rust: generators, mesh ops, spatial index → WASM + native)
```

| Rule | Why | Enforced by |
| --- | --- | --- |
| `sim-schema` and `sim-core` import no DOM, no three.js, no React | Run in workers, Bun server, tests | tsconfig `lib` without DOM + lint import rules |
| Plugins import `sim-core` / `sim-schema` / `sim-ui`, **never another plugin** | Plugins stay swappable | lint rule; plugins talk through **services** and **events** declared in manifests |
| Exception: a plugin's **contract** from its `index.ts` (service types, component and event definitions, e.g. `RenderService`, `Shape`) | Contracts are plain data and types; the implementation stays behind the lazy `import()`, so plugins stay decoupled | review: never import another plugin's `plugin.ts` |
| Only `render`-side plugins import three.js | Server build stays three-free | lint rule + bundle check test |
| Nothing imports legacy (`apps/supersimlegacy`, `packages/sim-engine`) | Clean break | lint rule |
| Each package exposes one `index.ts`; deep imports are banned | Small public surfaces | `package.json` `exports` + lint |

---

## 3. How a module looks

### 3.1 Folder per feature, file per concept

```
packages/supersim/plugins/wall/
  plugin.ts          manifest + setup/dispose (the only entry point)
  schema.ts          settings and component schemas (one place)
  commands.ts        the wall's commands (draw, edit, delete …)
  generate.ts        pure generator: stroke + settings → pieces (calls sim-native when heavy)
  systems.ts         per-frame systems, if any
  view.ts            what it adds to workspaces (tools, options) as data
  assets/            built-in variants (read-only JSONC)
  wall.test.ts       behaviour tests
```

- **Small files, small functions.** A file holds one idea; a function does one thing and fits on a screen.
  Long functions are split by naming the steps, not by adding layers.
- **Pure core, thin edges.** Generators, schema logic and rules are pure functions (input → output). Side effects
  (GPU, files, network, time) live at the edges in adapters and are injected.
- **Data over classes.** Plain objects and functions. Classes only where something owns a lifecycle and resources
  (renderer adapters, workers, pools).
- **Explicit over clever.** No magic proxies, decorators or metaprogramming. If it needs a long comment to explain
  the trick, don't use the trick.

### 3.2 Naming

- Files and folders `kebab-case`; types `PascalCase`; functions and variables `camelCase`; constants
  `SCREAMING_SNAKE` only for true compile-time constants.
- Names say what, not how: `wallPiecesFromStroke`, not `processData2`.
- Booleans read as questions: `isDirty`, `hasMind`. Units in names where ambiguous: `durationMs`, `heightM`.
- Named exports only (no default exports), so names match everywhere.

### 3.3 Errors

- **Expected failures** (bad file, missing asset, offline, permission denied) return a small `Result` value and
  are shown to the user as a card. They never crash the frame loop.
- **Bugs** (broken invariants) throw, are caught at the plugin boundary, the plugin is disabled with an error card,
  and the world keeps running.
- Validation happens once, at the edge (file load, network receive, command issue), using the schema. Inner code
  trusts validated data.

### 3.4 Comments

Code says **what**; comments say **why** (a constraint, a trade-off, a link to a decision). Public functions of
each package get a one-line doc comment. No commented-out code; git keeps history.

---

## 4. No duplication: one source of truth per concept

The design already gives us single sources; the code must keep them single.

| Concept | Single source | Generated or derived from it |
| --- | --- | --- |
| Settings, components, assets | **schema DSL** (`sim-schema`) | TS types, UI forms, JSON Schema for VS Code, validation, network sync flags, binary encoding, migrations |
| Every change to the world | **command** (`sim-core`) | undo / history, journal, network replication, MCP / assistant tools, permissions, key bindings, palette |
| Every workspace's UI | **workspace definition** (data) | the shell renders it with the one floating UI kit: corner buttons, favourites row, options column, panel, dock (plan §3.5) |
| Favourites, pins, layouts | **user config files** | header rows, option columns, assistant context |
| Assets and versions | **meta-main** | Library table, resolver, updates, publishing |
| Visual tokens (radius, spacing, colours) | **`@sim/tokens`** | CSS variables for every component |

Rules:

- **Rule of three.** Write it once; on the second copy, note it; on the third, extract it. Don't abstract on
  guesses.
- **Workspaces are data, not code.** A new workspace is a definition object (canvas component, mode button,
  favourites, options, panel bodies). The draft wireframe already works this way; the shell has **one**
  implementation of every floating control.
- **Shared helpers live in the lowest layer that needs them.** Math, pools, ids, time, `Result` in `sim-core`;
  UI pieces in `sim-ui`; Rust geometry in `sim-native`.
- **Port, don't import, from legacy.** When a legacy idea is reused, it is rewritten into the new structure with
  tests, and noted in the decision log.

---

## 5. TypeScript settings and style

- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
  `verbatimModuleSyntax`, `isolatedModules`. Target ES2023, ES modules only.
- No `any`. `unknown` at boundaries, narrowed by schema validation.
- Types follow data: derive TS types from schemas (`Infer<typeof wallSchema>`) instead of writing them twice.
- Prefer `readonly` for inputs; mutate only in clearly named hot-path functions.
- Project references (`tsc -b`) per package for fast incremental typechecks.

---

## 6. Performance rules

### 6.1 Hot path (anything that runs every frame or per entity)

- **Data in typed arrays.** Components are bitECS structure-of-arrays (`Float32Array` etc.). Systems loop over
  query results with plain `for` loops.
- **Zero allocations per frame.** No `new`, object or array literals, closures, `map/filter/forEach`, string
  building or spread inside systems. Use pooled scratch vectors and pre-sized buffers. Checked by the allocation
  probe in tests.
- **Cache everything that doesn't change**: queries, lookups, uniforms, materials.
- **Decimals in V8 (measured):** a captured `let` holding a decimal is re-boxed on every write, and a function that
  returns a decimal boxes it unless inlined. Keep changing decimals in object fields or typed arrays, write hot
  callbacks with block bodies (`(t) => { x[0] += t.dt; }`, not `(t) => (x[0] += t.dt)`), and expect
  `performance.now()` to box (the scheduler's `profile` switch turns system timing off).
- **Budgets per system** (architecture §18); the scheduler records time per system and the perf HUD shows it.
- **Events, not polling.** Plugins react to typed events (pooled ring buffers) instead of scanning the world.

### 6.2 Heavy work off the main thread

- Generators, meshing, spatial queries and pathing run in **workers**, heavy kernels in **Rust → WASM**
  (`sim-native`), native on Tauri where it pays off. Data crosses as typed arrays (transferable or
  `SharedArrayBuffer`), never as object graphs.
- Jobs are cancellable and diffed: a dragged handle regenerates only the touched pieces.

### 6.3 Rendering

- Instancing (`InstancedMesh`) for repeats and `BatchedMesh` for many shapes with one material: draw calls are
  the main cost on WebGPU today.
- One shared TSL node library for looks; no per-object shader variants.
- GPU compute (TSL) for particles, grass and other mass effects.
- Dynamic resolution and quality tiers; render on demand when nothing moves (battery on phones).

### 6.4 UI

- React draws only the chrome. The world, gizmos and charts draw on canvas / WebGPU.
- No React state updates per frame. UI reads world data through throttled subscriptions (for example 10 Hz for
  numbers), and only for what is visible.
- Panels and lists virtualize long content (Library table, history).

### 6.5 Startup and size

- Plugins load lazily; a disabled plugin is never imported. Player and server builds tree-shake builder code.
- Bundle-size budget per build, checked in CI.

---

## 7. Rust (`sim-native`, hub extensions)

- `cargo fmt`, `cargo clippy -D warnings` (with a short allow-list), edition 2024.
- Pure functions over slices; a thin `wasm-bindgen` layer that only converts typed arrays. The same crate builds
  to WASM (browser, Android WebView) and native (Tauri).
- No `unsafe` without a comment proving it's sound, and a test.
- Benchmarks (`criterion`) for every kernel that runs per frame or per drag.

---

## 8. Testing

| Level | What | Tool |
| --- | --- | --- |
| Unit | pure functions: schema, generators, rules, math | Vitest (Bun), `cargo test` |
| World | headless world from `sim-testkit`: commands, undo, systems, plugins loading | Vitest |
| Golden | generator output for fixed inputs (pieces, hashes) | Vitest snapshots of compact data |
| Allocation and perf | zero-alloc probes, frame budgets on a reference scene | `sim-testkit` probes, `criterion` |
| App smoke | the shell boots, workspaces switch, a wall can be drawn | dev server + browser preview, later Playwright |

- Tests describe behaviour (`"dragging a handle regenerates only nearby pieces"`), one behaviour per test.
- Every bug fix comes with a test that fails before the fix.
- A step is done when the definition of done in implementation.md is met (tests, perf, docs).

---

## 9. Tooling

| Need | Choice | Why |
| --- | --- | --- |
| Runtime, package manager | **Bun** (already used) | fast installs and test runs |
| Bundler, dev server | **Vite** (already used) | standard, fast HMR |
| Tests | **Vitest** (already used) | shared with legacy setup |
| Lint + format | **Biome** | one fast tool for lint, format and import sorting; replaces ESLint + Prettier; import-boundary rules via `noRestrictedImports` |
| Typecheck | `tsc -b` with project references | incremental; can switch to the Go-based compiler later |
| Rust | `cargo fmt`, `clippy`, `criterion` | standard |
| One command | `bun run check` = typecheck + lint + tests | same locally and in CI |

No git hooks are forced; `bun run check` is expected before every commit.

---

## 10. Review checklist (every change)

- Does it follow the layer rules (§2) and live in the lowest sensible layer?
- Is there now a second copy of anything (§4)? Is the schema or command the single source?
- Any allocation, closure or array method in a per-frame path (§6.1)?
- Does every change to world state go through a command (so undo, network, AI and permissions work)?
- Are expected failures shown as cards, not crashes (§3.3)?
- Tests for the behaviour; perf numbers if it touches the hot path; docs updated if a decision changed.

---

## 11. First build steps

Order from implementation.md, phase −1 and phase 0, with these adjustments:

1. **Tooling**: Biome config, root `check` script, tsconfig base with the §5 flags, project references.
2. **Scaffold** `sim-schema`, `sim-core`, `sim-ui`, `sim-testkit`, `supersim/plugins/` and `apps/supersim`
   (Vite + React, port 1470), with lint boundary rules from §2.
3. **Kernel** (P0.1–P0.10) test-first: schema DSL, world, events, scheduler, commands + undo, config, plugin
   host, assets + meta-main, jobs, testkit.
4. **Shell v0** follows the floating UI of plan §3.5 (not the older dock / palette layout): one UI kit in
   `sim-ui`, workspaces as data, World Builder first.
5. **Render, world, camera, perf HUD** plugins; builds (gm / player / server).
6. Spikes (Android WebGPU, TSL post, SharedArrayBuffer) run alongside steps 1–3, since they decide tiers.

Sources consulted for tooling and performance choices are listed in the session notes; key points: Biome as a
single lint-and-format tool for TS monorepos, instancing / batching as the main WebGPU draw-call lever in three.js,
and data-oriented bitECS layouts for large entity counts.
