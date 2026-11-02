# SuperSim (v2) implementation

Status: draft, 2026-10-29. Nothing is coded yet. Building starts when the user says "plan is done, lets start
building".

This doc turns [plan.md](plan.md) (what and why) into **phases and technical steps**. The structure of the code is in
[architecture.md](architecture.md). Section links like "arch §7" point there; "plan §3.11" points to the plan.

---

## How to read this

- **Phases** follow the plan's milestones (M0–M10) plus a phase −1 for groundwork. Each phase ends in a **demo**, a
  **perf number** and a **commit**.
- **Steps** (`P2.3`) are the unit of work: small enough for one focused change, each with files, a "done when" and
  tests. Steps inside a phase list their dependencies; steps without dependencies can run in parallel.
- "Port from legacy" names code in `apps/supersimlegacy` / `packages/sim-engine` to copy and adapt (never import).

## Definition of done (every step)

1. Typecheck clean; unit tests pass; new code has tests (pure logic) or a headless world test (systems).
2. No allocations per frame in new systems (checked by `sim-testkit` where relevant).
3. Budget declared (`budgetMs`, tier values) for anything that runs per frame.
4. Schema-driven: new settings and fields are in a schema (no hand-built forms, no hard-coded values).
5. Works in the browser and in Tauri on Windows; anything visual is checked once on the Android phone per phase.
6. Docs: architecture.md updated if the design moved; ideas logged in arch §21.
7. Committed on the working branch with the standard trailer; never pushed unless asked.

## Assumptions (open questions in plan §9)

| Question | Assumed for planning | Changes if decided otherwise |
| --- | --- | --- |
| Data folder | `data/sim/` for v2 | P−1.3 path only |
| Scripting | TS code assets first; graph runtime arrives in phase 5 | Graph earlier → move P5.1 into phase 2 |
| AI (MCP) | `mcp` plugin from phase 1 | Later → drop P1.9 |

---

## Phase overview

| Phase | Milestone | Theme | Main outputs |
| --- | --- | --- | --- |
| P−1 | — | Groundwork and spikes | Repo scaffolding, legacy renames, toolchain, three risk spikes |
| P0 | M0 | Kernel and blank world | `sim-schema`, `sim-core`, shell, `render`, `world`, `camera`, Tauri Windows + Android |
| P1 | M1 | Game master basics + `build` | selection, gizmo, commands/undo UI, files + live reload, `build` services, MCP |
| P2 | M2 | First glade | `terrain`, `road`, `wall`, feel hooks, Work Bench v1 (Component Builder) |
| P3 | M3 | Components react | neighbour reactions, sockets, `building`, `roof`, `window`, `door`, `gate`, `stairs`, variants, code editor |
| P4 | M4 | Living glade | `look` (cozy), `sky`, `floral`, `ivy`, `tree`, `lamp`, `water`, `life`, AO + probes, audio + Sound Studio v1 |
| P5 | M5 | Bring it to life | `physics`, bodies/forms/controllers, Player mode, `graph`, behaviours, `bones`/`ik`/`anim`, minds + Personality Studio v1 |
| P6 | M6 | Reference kits | Looks (pixel, low-poly), `combat`, `projectiles`, gameplay kit, GI research, samples |
| P7 | M7 | Players and multiplayer | hub services, `net`, region server, roles, player DB, Player View, zones, collaboration, publishing |
| P8 | M8 | Players build | `policy`, game modes, build menu, costs/timers/builders, crafting, blueprints, logic pieces, raids |
| P9 | M9 | Deeper worlds | `age`, possession loop, Story Board, Ability + Tool Builders, Designer |
| P10 | M10 | Magic and the multiverse | `fields` (time/force/space), `places`, Multiverse view, alternate realities |

Designer appears early in a minimal form (perf HUD, settings screens built in code in P0–P4) and becomes the
full Designer/Runtime view in P9. Expansion scope (plan §10) comes after P10.

---

## Phase −1 — Groundwork and spikes

Goal: a clean place to build and answers to the three riskiest unknowns before writing the kernel.

| Step | Work | Done when |
| --- | --- | --- |
| P−1.1 | Rename `apps/supergame` → `apps/supergamelegacy` (package, Cargo member, scripts, lock), same as the SuperSim rename. | Legacy apps build and typecheck; commit. |
| P−1.2 | Scaffold packages: `packages/supersim/{schema,core,ui,testkit,plugins/}` with tsconfig, vitest config, lint rules (no imports from legacy, no cross-plugin imports). | `bun run typecheck` and empty test suites pass. |
| P−1.3 | Scaffold `apps/supersim` (Vite + React, port 1470), `src/builds/{gm,player,server}.ts`, `src/platform/*` stubs; root scripts `dev:sim`, `.claude/launch.json` entry. | Blank page served at :1470 in browser. |
| P−1.4 | Tauri 2 shell for Windows (`apps/supersim/src-tauri`), Cargo member; Android project generated (`tauri android init`). | Blank app runs on Windows; APK installs and opens on the Android phone. |
| P−1.5 | `crates/supersim/sim-native` skeleton building to WASM (wasm-bindgen) and as a Tauri dependency; one trivial function called from both. | Same function returns the same value in browser worker, Tauri native and Android. |
| P−1.6 | **Spike A: WebGPU on Android WebView.** three `WebGPURenderer` scene (10k instanced cubes + TSL material) in the Tauri Android app. | Report in arch §21: WebGPU yes/no per device, fps WebGPU vs WebGL2, decision for Low tier. |
| P−1.7 | **Spike B: TSL + post on WebGPURenderer.** GTAO + fog + tilt-shift DOF + instanced wobble shader; measure Windows iGPU and phone. | Numbers recorded; confirm three version to pin. |
| P−1.8 | **Spike C: workers + SharedArrayBuffer.** COOP/COEP in Vite dev, Tauri (Windows/Android) and hub; transfer 1 MB typed array round-trip timing. | Decision recorded: SAB available where, fallback to transferables. |
| P−1.9 | Inventory hub crates (`sim-hub`, `sim-server`, `sim-store`): auth, storage, WebSocket, file serving available today. | Short note in arch §3 of what's reused vs new in `sim-hub-ext`. |

Deps: P−1.2 → P−1.3 → P−1.4; spikes after P−1.4; P−1.9 independent.

---

## Phase 0 — Kernel and blank world (M0)

Goal: an empty, endless world with a camera, on Windows and Android, driven entirely by plugins and schemas.

| Step | Work | Files | Done when |
| --- | --- | --- | --- |
| P0.1 | **Schema DSL**: primitives (int, float, bool, enum, string, color, vec2/3, range, curve, ref, list, struct), metadata (ui, sync, tiers, age, cap, unit), defaults, validator, JSON Schema export, versions + migrations, binary encode/decode with quantization. | `supersim/schema/src/*` | Round-trip tests; JSON Schema validates sample files in VS Code; encode/decode tests. |
| P0.2 | **World**: bitECS wrapper, uid ↔ eid map, schema-defined components (SoA numerics + side tables), queries, authority field. | `supersim/core/src/world/*` | Create/destroy 100k entities with no leak; zero-alloc query iteration test. |
| P0.3 | **Events**: typed channels, pooled ring buffers. | `supersim/core/src/events.ts` | Throughput + zero-alloc tests. |
| P0.4 | **Scheduler + clock**: fixed step + render interpolation, phases, per-system budgets, `dt` resolver hook (for time fields later), pause/step/speed. | `supersim/core/src/scheduler.ts` | Deterministic step test; budgets recorded by profiler. |
| P0.5 | **Commands + undo**: define/issue/apply/inverse, authorize hook (allow-all for now), per-actor undo stacks, journal. | `supersim/core/src/commands/*` | Undo/redo tests incl. coalescing drags. |
| P0.6 | **Config layering** + change notifications. | `supersim/core/src/config.ts` | Layer precedence tests. |
| P0.7 | **Plugin host**: manifests, dependency resolution, lazy import, `setup/dispose`, services registry, hot reload, `runs`/`gmOnly` filtering per build. | `supersim/core/src/plugins/*` | Load/unload/hot-reload tests with fake plugins; disabled plugin never imported. |
| P0.8 | **Assets + serialization**: asset kinds registry, meta-main resolver (local paths) + per-asset version bump and history on save, JSONC parse, stable writer (port `json-writer`), read-only built-ins + Make a copy, unknown-key preservation. | `supersim/core/src/assets/*` | Stable-diff tests; copy keeps `copiedFrom`. |
| P0.9 | **Jobs, random, profiler, platform interface**. | `supersim/core/src/{jobs,random,profiler,platform}.ts` | Worker job round-trip test; seeded split test. |
| P0.10 | **`sim-testkit`**: headless world, fake platform, allocation probe, perf scene runner. | `packages/supersim/testkit` | Used by P0.2–P0.9 tests. |
| P0.11 | **Shell v0**: React chrome following plan §3.5 floating UI (one UI kit in `sim-ui`: corner buttons, favourites row, options column, panel, dock, glass workspace grid; workspaces as data; see engineering.md), view host (one view: World Builder), command palette (desktop shortcut), SchemaForm (port layout lessons: own scrollbars, shrinking rows, 44 px targets), responsive layout grammar, input router (touch/mouse/keyboard). | `apps/supersim/src/shell/*`, `sim-ui` | Settings of any plugin editable via generated form on phone and desktop. |
| P0.12 | **`render` plugin**: WebGPURenderer + fallback, resize, dynamic resolution, instancing manager v0, frame stats, GPU probe → tier. | `supersim/plugins/render` | 60 fps empty world on Windows iGPU; tier picked on phone. |
| P0.13 | **`world` plugin**: endless ground via cell chunks around the camera, origin rebasing, cell culling. | `supersim/plugins/world` | Fly 10 km without jitter; constant memory. |
| P0.14 | **`camera` plugin**: rig interface + blending between rigs; orbit (Tiny Glade style: smooth, gentle limits) + free fly; touch gestures. Third person, first person, top-down, side and cinematic rigs follow with possession (P5) and Story Board (P9); allowed-modes rule (body, zone, story, role) with the policy plugin (P8). | `supersim/plugins/camera` | Two-finger orbit, pinch zoom on phone. |
| P0.15 | **Perf HUD** (built-in screen, code-defined for now) + `?perf` toggle. | `supersim/plugins/perf-hud` | Shows fps, frame ms, per-plugin ms, draw calls, tier. |
| P0.16 | **Builds**: gm/player/server entry points; server build runs the kernel under Bun headless with no three.js. | `apps/supersim/src/builds/*` | `bun run sim:server` ticks a world headless; bundle check shows no three.js. |

Demo: open the app on Windows and Android → endless soft ground, orbit around, perf HUD, edit `render` settings in
a generated form and in VS Code (live reload comes in P1). Perf gate: kernel + empty world ≤ 2 ms/frame on phone.

---

## Phase 1 — Game master basics + `build` (M1)

Goal: the game master can select, move, save and reload; the building foundation exists.

| Step | Work | Depends | Done when |
| --- | --- | --- | --- |
| P1.1 | **Selection + picking** (GPU id buffer or BVH raycast), hover highlight, multi-select. | P0 | Select instanced pieces by tap on phone. |
| P1.2 | **Gizmo** (move/rotate/scale) in plain three.js, touch-sized, snapping toggles; edits are commands. | P1.1 | Undo/redo of gizmo drags. |
| P1.3 | **`gm` tools**: spawn primitive, duplicate, delete, pause/step/speed, inspector (SchemaForm of selection). | P1.2 | All actions undoable and journaled. |
| P1.4 | **`files` plugin**: pick a meta-main (GM build), project open/new, dirty tracking, save sheet with confirm / Save as copy, built-in pack mounting, **reveal in OS file manager** (Tauri opener `revealItemInDir`; Android Files intent / share; browser: copy path + download). Port `project-files` ideas. | P0.8 | Save writes only changed files; no autosave. |
| P1.5 | **Live reload**: Tauri watcher + browser (hub) watcher → validate → swap → dependents notified; error cards. Generated `.schemas/`. | P1.4 | Editing a setting in VS Code updates the running world; broken file keeps last good version. |
| P1.6 | **`build` foundation**: Stroke model + schema, stroke input (polyline/area/point, touch + mouse), handle model (declare/draw/drag/snap), seeds. | P1.1 | A debug "line" family draws and edits strokes with handles, undoable. |
| P1.7 | **Spatial index** (cells + BVH, height ranges) as a service; **terrain height** service (flat for now). | P1.6 | Query tests; 10k segments queried < 0.1 ms. |
| P1.8 | **Dependency graph + rebuild scheduler**: dirty tracking, priorities, preview/full jobs, cancellation, per-frame budget, piece diffing, feel hook events. | P1.7, P0.9 | Debug family regenerates only touched pieces; budget respected under spam-drawing. |
| P1.9 | **`mcp` plugin**: expose commands, settings and asset kinds to AI agents through the hub (port `mcp/catalog` pattern). | P1.3 | An agent can spawn/select/tune via MCP; all through policy hook. |
| P1.10 | **`assistant` plugin (v1)**: chat card on the AI button; context providers (workspace, panel, selection, camera, recent history, errors, perf); viewport snapshot; providers: remote (user key, OpenAI-compatible / Anthropic) + local server (Ollama / llama.cpp via Tauri); per-command permissions (auto / ask / never); results as one history group. | P1.9 | "Put a mossy wall around the well" works and undoes in one step; a delete asks first. |

Demo: draw debug strokes, drag handles, move things, save, close, reopen, edit a file in VS Code and watch it update.

---

## Phase 2 — First glade (M2)

Goal: the first Tiny Glade moment: terrain, a mud road cutting grass, a stone wall with live handles; Work Bench v1.

| Step | Work | Depends | Done when |
| --- | --- | --- | --- |
| P2.1 | **`terrain`**: heightfield per cell, raise/lower/smooth/flatten brushes as strokes, height service, normals, LOD per cell, chunk regen in jobs. Port legacy terrain ideas. | P1.8 | Sculpt on phone at 30 fps; strokes saved, terrain regenerated on load. |
| P2.2 | **Fields v0**: masks on terrain (path mask) readable by generators and TSL. | P2.1 | Road mask visible in debug view. |
| P2.3 | **`road` family + `road.mud` variant**: spline from polyline, width handle, ground conform, edge softness, cuts grass mask. | P2.2 | Road follows terrain and updates live while dragging. |
| P2.4 | **Grass v0** (in `floral` or `ground` plugin): instanced blades per cell, culled by road mask; compute path on WebGPU, CPU path on WebGL2. | P2.2 | Grass parts around roads; tier-scaled density. |
| P2.5 | **`wall` family + `wall.stone` variant**: polyline → courses of stones (instanced, jittered, seeded), height/thickness handles, corners and joins in 2D footprint space, caps. Generator pure + worker. | P1.8 | 50 m of wall regenerates within ~100 ms; preview same frame. |
| P2.6 | **Feel v0**: grow/settle animations on piece appear/change/remove (TSL vertex anim), placeholder sounds via a minimal audio hook. | P2.5 | Edits feel alive; no frame spikes. |
| P2.7 | **Work Bench v1 (Component Builder)**: view plugin; test stage with canned strokes (short, corner, T-join, long run); tunables form, presets (read-only built-ins + copy), cost panel (tris, draw calls, generate ms). | P2.5, P0.11 | Copy `wall.stone` → tweak → appears in World Builder toolbox; changes show live on placed walls. |
| P2.8 | **Cozy lighting v0**: sun + sky fill + soft shadows (simple), so the demo already looks warm. | P0.12 | Screenshot check on Windows and phone. |

Demo: sculpt a hill, draw a mud road over it, wrap a stone wall around a field; tune the wall in the Work Bench.
Perf gate: glade scene ≤ 33 ms on phone (Medium), ≤ 16.6 ms on iGPU.

---

## Phase 3 — Components react (M3)

Goal: one gesture, many results; buildings with roofs and windows; variants and code editing.

| Step | Work | Depends | Done when |
| --- | --- | --- | --- |
| P3.1 | **Neighbour reactions as data**: family manifests declare reactions (`road × wall → socket door`), evaluated from spatial index after edits. | P2.3, P2.5 | Drawing a road through a wall creates a door/arch; removing the road removes it. |
| P3.2 | **Sockets**: typed slots from generators; fill rules; socket filler plugins. | P3.1 | Window plugin fills slots on wall and building. |
| P3.3 | **`gate`, `stairs`** reactions: road × fence → gate; road on slope → stairs; road × water → stepping stones (stub until water). | P3.1 | Each reaction demo works both ways (add/remove). |
| P3.4 | **`building` family** (castle box, round tower) from footprint strokes; floors handle. | P3.2 | Draw footprint → building; height handle. |
| P3.5 | **`roof` family** (gable, hip, cone) from footprints; pitch handle; `roof.tiles` presets. | P3.4 | Roof updates live with footprint edits. |
| P3.6 | **`window`** (square, arched, round) with plaster damage field and neighbour blending into multi-panel windows. | P3.2 | Close windows merge; plaster damage visible. |
| P3.7 | **`chimney`, `fence`, `door` variants**; **wall variants** brick, wood plank, plaster. | P3.2 | Switching variant keeps the stroke. |
| P3.8 | **Work Bench v2**: code editor (CodeMirror, lazy) for generator `.ts`, in-app transpile (esbuild-wasm, lazy), hot reload of generators, TS/WASM implementation switch + timings. | P2.7 | Edit a generator, see placed walls rebuild; errors shown inline, last good kept. |
| P3.9 | **First WASM generator** in `sim-native` for the hottest generator found by profiling (likely stone placement). | P3.8 | Same output as TS (snapshot test), measured speed-up. |

Demo: Tiny Glade loop: walls, a house with a roof and windows, a road that makes a door and stairs.

---

## Phase 4 — Living glade (M4)

Goal: the cozy Tiny Glade look and a world that's alive.

| Step | Work | Depends | Done when |
| --- | --- | --- | --- |
| P4.1 | **`look` plugin + TSL node library**; Look asset; cozy default preset; post stack (GTAO, fog, sun shafts, tilt-shift DOF, grade) with tiers. Port legacy look/pixel ideas. | P2.8 | Side-by-side screenshots meet the art bar (reviewed by the user). |
| P4.2 | **Irradiance probe grid** (WebGPU compute, updated over frames) + hemisphere fallback. | P4.1 | Bounce tint visible; costs within budget; off on Low. |
| P4.3 | **`sky`**: time of day, palette ramps, fog, night (window glow, lamps on). Port `daylight.ts`. | P4.1 | Dawn → night cycle looks good at each stage. |
| P4.4 | **`floral`, `ivy`, `tree`** (paint/points; ivy grows on walls in 2D wall space; trees per species). Wind in TSL. Port nature ideas. | P2.4 | Flowers, ivy on old walls, trees sway; tiered density. |
| P4.5 | **`lamp`** (lights registry, clustering on WebGPU), **`flag`**, **`prop`** auto-clutter. | P4.3 | Lit paths at night within light budget. |
| P4.6 | **`water`**: ponds (area strokes), reflections (planar/SSR by tier), wet edges, stepping-stone reaction completes. | P3.3 | Pond with reflections on Windows; simplified on phone. |
| P4.7 | **`life`**: sheep, ducks, birds as light agents (wander/flock, no minds yet). Port flock. | P4.4 | 50 creatures within budget on phone. |
| P4.8 | **`audio` engine** (port legacy audio: buses, 3D emitters, ambience) + material-tagged feel sounds. | P2.6 | Placing stone sounds like stone; ambience follows time of day. |
| P4.9 | **Sound Studio v1**: sfx recipes (port sfxr designer), effect chains, ambience layers, test stage, sound linking rules. | P4.8 | A new sound made in the studio plays on wall placement. |

Demo: a cozy glade from dawn to night with flowers, ivy, a pond, sheep and sound.

---

## Phase 5 — Bring it to life (M5)

Goal: enter any entity and live in the world; minds give personality.

| Step | Work | Depends | Done when |
| --- | --- | --- | --- |
| P5.1 | **`graph` runtime**: typed nodes from plugins, compile to closures, graph editor canvas (in `sim-ui`, lazy). | P0 | Unit tests; a graph runs with no per-frame allocations. |
| P5.2 | **`physics`** (Rapier WASM): bodies, colliders from pieces, queries service. | P2 | Walk on terrain, collide with walls. |
| P5.3 | **Bodies, forms, controllers**: body assets, form switch with transition, controller model (mind/player/gm/none). | P5.2 | A humanoid ↔ bird transform keeps identity. |
| P5.4 | **Player mode** in World Builder: tap to enter any entity, per-form controls + camera (port follow camera, input runtime), minimal HUD, GM tools in a corner button. | P5.3 | Enter a lamp, a bird, a humanoid; build while inside. |
| P5.5 | **`bones`, `ik`, `anim`**: skeletons, skinning, two-bone/FABRIK/foot IK, clips, blend spaces, second-order dynamics. Port rig/animation/dynamics/step-gait. | P5.3 | Procedural walk with foot IK on slopes. |
| P5.6 | **Behaviours** (Work Bench Component Builder: behaviour graphs/code for bodies), utility AI core. | P5.1 | Sheep graze/flee via a behaviour graph. |
| P5.7 | **`mind` core + `mind.needs`, `mind.memory`, `mind.social`**: component, memory pipeline, decay on read, LOD tiers, attach to bodies, instance state save. | P5.6 | 200 minds within 0.5 ms on phone (focus/near/far/sleep). |
| P5.8 | **`mind.respond`, `mind.effects`**: topic templates, criteria → body action rules. | P5.7 | Ask the bridge "is it safe?"; it creaks when scared. |
| P5.9 | **Personality Studio v1**: cards (personality, responses, memory, effects, abilities), test stage (talk, fire events), instance view (timeline, relationships, story). | P5.8 | Author a mind, attach to a house, see it evolve. |

Demo: possess a sheep, then a bird, chat with a grumpy bridge that remembers you.

---

## Phase 6 — Reference kits (M6)

| Step | Work | Port from legacy |
| --- | --- | --- |
| P6.1 | Look presets: pixel art (diorama camera, texel snap, outline), low-poly poster, high contrast. | pixel.ts, three-pixel, lowpoly/material, look.ts |
| P6.2 | `combat`: hp/teams/poise/i-frames, hit/hurt volumes on sockets, hit feel, lock-on. | combat/* |
| P6.3 | `projectiles`: pooled instanced bullets, patterns. | projectiles/* |
| P6.4 | Gameplay kit: interactables, traversal, grab/throw, checkpoints (explicit save), boss phases. | gameplay/* |
| P6.5 | GI research track (ray-marched/probe hybrid) — report and decision. | — |
| P6.6 | One small sample per reference game, as read-only built-in projects. | examples/* |

---

## Phase 7 — Players and multiplayer (M7)

Goal: many players in one world, roles and a player database, several game masters, publishing.

| Step | Work | Depends | Done when |
| --- | --- | --- | --- |
| P7.1 | **`sim-hub-ext`**: accounts + login, signed session tokens, roles, grants, SQLite schema (arch §16.1), audit log. | P−1.9 | Login from client; token verified by a server. |
| P7.2 | **`net` plugin**: binary protocol from schemas, command channel (seq, confirm/reject), snapshot replication with deltas + quantization, interest cells. | P0.1 | 2 clients + server in one process test, 100 ms latency injection. |
| P7.3 | **Region server**: server build under Bun hosting a world; WebSocket transport; per-zone tick rates. | P7.2 | 50 simulated clients on a laptop server within budget. |
| P7.4 | **Prediction + reconciliation** for the controlled body; interpolation for others. | P7.3 | Smooth play at 150 ms simulated latency. |
| P7.5 | **P2P groups**: WebRTC data channels, hub signalling, coturn fallback, client + host mode. | P7.2 | LAN/P2P co-op on Windows + Android. |
| P7.6 | **Player database**: profile, titles, inventory, ledger (append-only), progress, opt-in play style. | P7.1 | Ledger reconciles; export/delete for a player works. |
| P7.7 | **Player View**: roles editor (capabilities, quotas, role → bodies), live player list + player card actions (title, role, grants, items, teleport, spectate, transform, mute/kick/ban), audit log viewer with revert. | P7.6 | All actions audited and reversible where possible. |
| P7.8 | **Zones**: zone brush (World Builder), zone types, access rules (role, level, party, latency, coarse region). | P7.3 | Entry denied/allowed per rule with a gentle message. |
| P7.9 | **Game master collaboration**: presence (cursors, selection), soft locks, per-actor undo online. | P7.3 | Two GMs edit the same glade without conflicts. |
| P7.10 | **Publishing**: package format, beta and live meta-main files (signed), cloud asset sources + content-addressed cache with atomic, lazy updates, publish to beta, beta queue + review (diff, automated checks incl. phone perf profile), game god approval rules, signing, live channel, beta flag, hot-load data packages, rollback. | P7.1 | A wall variant goes local → beta → approved → appears for a player build; rollback works. |
| P7.10b | **Game identity**: game key pair per game (created with it, new key on fork), `gameKey` in the meta-main, join handshake `{ gameKey, version, metaHash }` with signature check; outcomes join / update / refuse "different game" / local-only for unsigned. | P7.10 | A forked game and a tampered meta-main are both refused by a live server; an older client updates, then joins. |
| P7.11 | **Player build + game package export** with the meta-main embedded and hub updates; Android/Windows player installers. | P7.10 | Player build has no builder plugins (bundle check). |

---

## Phase 8 — Players build (M8)

| Step | Work | Done when |
| --- | --- | --- |
| P8.1 | **`policy` plugin**: capability ids on all commands, grants (role, body, items, progression, temporary, zone), limits (where, what, how much, cost, time/workers, tuning ranges, refund window), `authorize()` on client (preview) and server (truth). | Policy test matrix passes; client and server agree. |
| P8.2 | **Game modes** as policy presets (Creative, Survival, Adventure) per world/zone/role. | Switching a zone's mode changes what players can do live. |
| P8.3 | **Build menu** screen; out-of-policy ghost preview (red); server-checked placement; ledger charges. | A player builds a wall paying stone; a modified client can't cheat. |
| P8.4 | **Construction sites + builder NPCs**: build time, worker count, builders walk and build (minds). | Clash of Clans style building with timers. |
| P8.5 | **Crafting**: recipes, workstations, requirements (role, title, level, abilities, reputation), abilities as craftable/learnable. | A *Smith* forges a sword at a forge; others can't. |
| P8.6 | **Blueprints** (save/paste groups, clan sharing, GM approval to publish). | Paste a blueprint within quotas. |
| P8.7 | **Logic pieces** for players (trigger, timer, switch, door, light) on the graph runtime. | A player-built gate opens on a switch. |
| P8.8 | **Raids**: instanced copies of bases, defended by minds and logic; trophies and ledgers updated. | Raid never changes the real base. |

---

## Phase 9 — Deeper worlds (M9)

| Step | Work | Done when |
| --- | --- | --- |
| P9.1 | **`age` plugin**: Age component, lazy effective age, age curves on schema fields, stages → regenerate, ageing commands (entity/group/area), restore actions with factors. | A knife dulls and is sharpened; an area ages a decade at a GM's command. |
| P9.2 | **Possession loop**: spirit entity, join by possessing an offered NPC, death → spirit, re-possession challenge interface (first simple trial), role and zone rules. | New player joins as a spirit and takes a body; dies and takes another. |
| P9.3 | **Story Board**: board assets (mission, story, screen flow incl. landing flow by params, automation, scheduler, world event) on graph runtime, scheduler (game clock + cron), objectives/triggers/conditions/branches/rewards, minded givers, dynamic templates, Player-mode test with flow overlay; server-side mission state. | A bridge gives a quest; rewards go through policy + ledger. |
| P9.4 | **Ability Builder** (Work Bench): ability assets, requirements (learn/equip/use), costs, cooldowns, effect graphs, granted capabilities/body actions. | A "glide" ability learned from a mission works in Player mode. |
| P9.5 | **Tool Builder** (Work Bench): tools/weapons/robots/scripts as bodies + abilities + durability (age). | A legendary sword with use requirements drops from a boss. |
| P9.6 | **Designer** full view (was Control Room): Widgets mode + Screens mode (layout, data sources, transforms, links); default settings/HUD screens rebuilt as read-only screen assets; 2D/3D charts. | Video/audio/input settings and an economy dashboard are screen files. |
| P9.7 | **Sound Studio v2**: adaptive music (stems, layers, beat-quantized transitions), mixer, ducking. | Music shifts with danger and world state. |
| P9.8 | **Assistant v2 + Assistant workspace**: look and feel, providers and routing (local in-browser WebGPU model, local server, remote), sub-agents with scope/budget/allowed commands running in the background and returning reviewable batches, permissions editor, memory, extra MCP servers, usage view. | "Dress the whole village" runs as a sub-agent; its changes arrive as one batch to accept or undo. |

---

## Phase 10 — Magic and the multiverse (M10)

| Step | Work | Done when |
| --- | --- | --- |
| P10.1 | **`fields` plugin**: time fields (scheduler `dt` per group), force fields (physics phase), space links (portals, teleports), all as commands with policy; network-safe. | Slow a zone, repel a crowd, open a portal, online. |
| P10.2 | **`places` plugin**: universe/planet/area/zone assets as config layers (gravity, sky, time rate, Look). | Two planets with different gravity and sky. |
| P10.3 | **Travel**: borders, portals, space travel bodies; server hand-off between places. | Travel between places across servers. |
| P10.4 | **Alternate realities**: overlays of stroke/entity diffs; switch per player or group. | Explore a ruined reality of the same village. |
| P10.5 | **Multiverse view**: zoomable map, create/link places, jump in. | Navigate universe → zone and enter. |
| P10.6 | Design sessions with the user: magic manipulations in depth; possession trials and battles; multiverse rules. Results into plan + arch. | Documented decisions. |

---

## Cross-cutting tracks (run alongside phases)

| Track | Work | When |
| --- | --- | --- |
| Performance | Perf scenes per phase in CI (headless), allocation tests, manual Windows + Android checks, budget table in arch §18 updated with real numbers. | Every phase |
| Platform | Android build per phase; Windows installer; browser smoke test; tier tuning from device numbers. | Every phase |
| UI and feel | Layout grammar review per new view; motion and sound feel pass; accessibility basics (text size, colour-blind palettes, touch sizes). | Every phase |
| Docs | Architecture updates, decision log, ideas log; user-facing notes for each new view. | Every phase |
| Legacy porting | Port with tests, log in arch §20; never import legacy. | As listed per step |

## Risk register

| Risk | Impact | Mitigation | Watch in |
| --- | --- | --- | --- |
| WebGPU missing/buggy in Android WebView | Phone tier stuck on WebGL2 | Spike in P−1.6; WebGL2 path is a first-class Low tier | P−1, every phase |
| three.js WebGPU/TSL immaturity | Missing features, regressions | Pin version; small TSL node library we own; upgrade deliberately | P0, P4 |
| Procedural generation too slow on phones | Laggy building | Preview/full split, workers, WASM for hot generators, budgets | P2–P3 |
| GI quality vs cost | Look below Tiny Glade bar | Strong sky/AO/probes first; GI research track separate | P4, P6 |
| Scope (8 views, multiplayer, minds) | Never finishing | Phases ship a demo each; expansion scope stays out until P10 | Always |
| Multiplayer complexity | Desyncs, cheating | Schema-driven replication from P0; server authority; policy shared client/server | P7–P8 |
| Code from game masters | Security of live game | Game god approval, signed packages, sandbox later | P7.10 |
| Kernel creep | Core grows heavy | Size budget check (≤ ~15 KB gz) in CI; new features go to plugins | Always |
