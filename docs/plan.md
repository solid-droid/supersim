# SuperSim (v2) plan

Status: draft for review (updated 2026-10-29). Nothing is coded yet.

Companion docs: [architecture.md](architecture.md) (how it's built; the detailed source for repo layout and
modules, updated as we code) and [implementation.md](implementation.md) (phases and technical steps).

The current app becomes **SuperSim Legacy** (`apps/supersimlegacy`). It stays runnable and is the source we take
ideas and proven code from. The new **SuperSim** (`apps/supersim`) starts blank.

## 0. At a glance

SuperSim is one app where a **game master** sketches a living, beautiful world as easily as in Tiny Glade, fills it
with things that have **minds** of their own, steps into any of them to **play**, and opens it to **many players**,
who can build and craft too, inside the rules the game masters set.

- **Ultra minimal, everything a plugin, everything tunable.** A tiny kernel; every feature, component and variant
  is a plugin with a settings schema that drives its UI, files, network sync and AI tools.
- **Zero compromise on performance.** Windows and Android first; a mid-range phone is the bar. three.js WebGPU with
  TSL shaders (WebGL2 fallback), Rust for low-level power (WASM and native via Tauri).
- **Eight views:** World Builder (build and live in the world, with Player mode), Work Bench (Component, Ability
  and Tool Builders), Personality Studio (minds), Designer (settings, HUDs, analytics screens), Player View
  (players, roles, game masters, multiplayer), Multiverse (universes, worlds, travel, alternate realities) and
  Story Board (missions, story, automations, schedulers) and Sound Studio (effects, ambience, music).
- **Living rules:** everything can age (and some things can be restored); players enter by possessing bodies;
  time, space and physics can be manipulated as abilities.
- **Everything is a config file** (JSONC + TS), editable in VS Code with schema autocomplete and live reload, all
  indexed and versioned by one **meta-main** file; game master builds pick one, player builds ship with one and update it.
- **Game masters are gods in the game; game gods decide what goes live.** Features are built locally, **published to beta**
  (the **beta queue**, usable by any game master with the **beta flag** on), approved by a game god, then distributed to everyone.
- **Build by intent:** strokes and handles, procedural detail, neighbours that react, no wrong moves. Strokes are
  saved, not geometry.
- **Any entity can be anything:** a body from the Work Bench, a mind from the Studio, forms to transform between,
  possessable by a player.
- **One app, two builds:** a game master build and a player build, each runnable as client, client + host, or
  server only. Builder powers become in-game abilities for players under capabilities and limits (Clash of Clans,
  Minecraft); game masters have everything, unlimited, within their scope.
- **Massive multiplayer, staged:** authoritative Rust servers for anything that matters, P2P for arenas, zones with
  access rules, a player database, several game masters working live.

## 1. Vision

You open SuperSim and get an empty, endless world. You are the **game master**: you shape the world while it runs.
You spawn things, build meshes and materials, rig bones, drop in a player or NPCs, change the time of day, possess any
character, pause or rewind. A toolbox of plugins does all of this.

Three rules decide every choice:

1. **Ultra minimal.** The core does almost nothing. Each feature is a plugin you can switch off, and it costs nothing
   when it's off.
2. **Super optimized.** Speed is a feature, and it is measured on every milestone, not tuned at the end.
3. **Everything tunable.** Every plugin declares its settings with a schema. The UI, saved files and AI tools all come
   from that one schema.

### 1.1 How the game master feels: Tiny Glade as the bar

Tiny Glade (Pounce Light, 2024) is the reference for how building should feel: you sketch a few strokes and a
beautiful, believable world appears. What we take from it:

- **Intent, not parts.** You draw a wall, a path or a house outline. The tool fills in the detail by itself (stones,
  windows, doors, roof shape, fence posts, moss). You never place a brick.
- **Direct manipulation.** You drag handles on the thing itself: pull a roof up, stretch a wall, curve a path, raise
  the ground. Almost no panels or numbers while building. The schema panels still exist for tuning, one click away.
- **Everything reacts.** Pieces adapt to their neighbours: walls meet cleanly, paths cut through grass, a door opens
  onto the path, ivy grows on old walls. Changing one thing updates its neighbours live.
- **Always alive and smooth.** Every edit animates in (grows, settles, pops gently) with a small sound. The world
  keeps running: grass sways, birds and sheep wander, window lights come on at dusk.
- **No wrong moves.** No grid unless you want one, no error dialogs, unlimited undo. The worst a stroke can do is
  look odd, and the rules make even that look intentional.
- **Very few tools.** A handful of verbs (build, path, terrain, water, paint, place, possess, time) instead of many
  workspaces. Each verb is a plugin.

- **Strokes are the source of truth.** We save your gestures (lines, widths, heights, toggles) and a seed, never
  the generated stones. Everything visible is rebuilt from them, which gives undo, copy, mirror and small files.
- **One gesture, many results.** Tiny Glade has no door tool: drag a path into a wall and a door or arch appears,
  into a fence and you get a gate, up a slope and you get stairs, across water and you get stepping stones. Components react to each
  other through kernel events, never through hard-coded pairs.
- **Misuse is a feature.** Players stacked lanterns into walls; the devs kept it. Keep pieces general (a lamp is a
  light plus a mesh) so unexpected combinations work.

Full research with sources: [docs/research/tiny-glade.md](../research/tiny-glade.md).

How this maps onto the plugin design:

- A new plugin kind, the **procedural brush**: it takes your stroke (a polyline, area or point plus handles) and
  rules, and outputs entities and meshes. It reruns only the changed region on each edit. Walls, paths, fences,
  houses, rivers and forests are all brushes, and anyone can add one.
- **Rules are data.** A brush's rules (spacing, styles, which parts appear when) live in its schema settings, so they
  can be tuned, copied and shared like any other setting.
- **Neighbour awareness** goes through the kernel's spatial index and events. Brushes never import each other.
- **Feel budget:** an edit shows its result within one frame (a cheap preview), and the full detail lands within
  about 100 ms. Heavy work runs in a worker or a compute shader.
- Lower-level tools (vertex mesh editing, bones, IK) stay available for detail work, but the default way to build
  is brushes.

### 1.2 Look and feel: Tiny Glade as the default Look

The default world looks like Tiny Glade: a cozy, hand-made diorama, soft and warm, never harsh. The other references
(pixel art, low-poly poster, Saros' high contrast) become alternative Look presets on the same pipeline.

World look:

- **Soft, bounced light.** Warm sun, a cool sky fill, and light that bounces (sunlit grass tints the wall above
  it). Soft shadows and contact shadows ground every object.
- **Rich ambient occlusion** in corners, under eaves and around stones, so the world reads like a physical model.
- **Hand-made shapes.** Slight irregularity everywhere: wobbly stones, uneven roof tiles, bevelled edges, nothing
  perfectly straight. Brushes add this variation for you.
- **A living painterly palette.** Saturated but gentle greens, warm stone, coloured flowers, with per-blade and
  per-stone colour variation.
- **Atmosphere.** Height fog, sun shafts at golden hour, gentle depth of field that makes the world feel small and
  precious (tilt-shift when zoomed out).
- **Time of day as a mood dial.** Dawn, noon, golden hour and night each look good. At night windows glow and
  lanterns light the paths.

Rendering approach (WebGPU first, all TSL):

| Feature | WebGPU | WebGL2 fallback |
| --- | --- | --- |
| Sun + sky light, soft shadows | Yes | Yes |
| Ambient occlusion (GTAO) | Yes | Cheaper AO or off |
| Bounced light (GI) | Screen-space GI plus a coarse world probe grid updated over time, as a `gi` plugin | Baked sky + hemisphere fill |
| Fog, sun shafts, DOF, colour grade | TSL post nodes | Fog and grade only |
| Grass and flowers | Compute-driven instanced grass | Fewer instances, CPU placement |

Real-time GI is the hardest item and the most important for this look. Tiny Glade does it with custom software ray
tracing and ray marching in Vulkan (60 fps on a GTX 1060). We start simpler: a strong sun and sky model, AO, and
irradiance probes. A ray-marched GI is a later research track. The world must still look good with GI off.

Interface feel:

- The UI is quiet: a few soft, rounded tool buttons over the world, light translucent panels, no dense toolbars.
  The world fills the screen.
- Every action has a small animation and a soft sound. The cursor shows what a stroke will do before you commit it.

## 2. What legacy taught us (why restart)

| Legacy pain | v2 answer |
| --- | --- |
| Two render bridges (three.js and Babylon, WebGL2 and WebGPU) doubled every feature and its bugs (e.g. the WebGPU black screen) | One renderer: three.js `WebGPURenderer`, WebGPU first, with an automatic WebGL2 fallback. Shaders are written once in TSL (see §3.0). |
| Many workspaces (Mesh, Material, Rig, Pattern, Sound…), each a separate app inside the app | One world view. Tools are modes in it, and panels open on demand. |
| Features wired into the engine core (combat, bullets, nature, gameplay all in `sim-engine`) | Small core plus plugins. A plugin owns its components, systems, tools, panels and settings. |
| Hand-built settings panels that clipped, lacked scrollbars, or drifted from the data | Settings UI generated from schemas, with one layout that is tested once. |
| Big scene files and many asset kinds | One world file plus a few plain-file asset kinds, each owned by a plugin. |
| Play mode separate from edit mode | Game master mode: the world always runs and edits apply live. Play is just possessing a character. |

## 3. Architecture

```
apps/supersim                  shell: full-screen viewport, floating expandable buttons (React, thin)
apps/supersim/src-tauri        Tauri 2 shell (desktop + Android)
packages/supersim/core         kernel: world, scheduler, plugin host, events, commands/undo, config, serialization
packages/supersim/plugins/*    first-party plugins (one folder each), all optional
crates/supersim/sim-native     Rust: hot generators and mesh ops (→ WASM) and desktop-only tools (→ Tauri)
(no separate player app: one app, a game master build and a player build, §3.10)
```

Legacy `packages/sim-engine` stays with legacy. v2 copies code out of it on purpose, one piece at a time, and
never imports it.

### 3.0 Tech stack

| Layer | Choice | Status |
| --- | --- | --- |
| Rendering | three.js `WebGPURenderer` (`three/webgpu`). WebGPU first; the same renderer falls back to WebGL2 by itself when WebGPU is missing. | Decided |
| Shaders | **TSL only** (three.js Shading Language, `three/tsl`). One node-based source compiles to WGSL on WebGPU and GLSL on WebGL2. No hand-written GLSL or WGSL in plugins. | Decided |
| GPU compute | TSL compute for GPU-heavy plugins (grass, particles, culling, skinning batches). WebGPU only; each such plugin declares a CPU fallback or turns itself off on WebGL2. | Decided |
| Physics | Rapier (WASM) | Decided |
| ECS | bitECS | Decided |
| UI chrome | React (thin), plain three.js for the viewport and gizmos | Decided |
| Build / test | TypeScript, Vite, Bun, Vitest | Decided |
| Desktop shell | Tauri 2 from day one; the same app also runs in a plain browser | Decided |
| Low-level code | Rust, used two ways (see below) | Decided |

Where Rust helps, and how we use it:

| Route | Runs where | Use it for | Cost to watch |
| --- | --- | --- | --- |
| **Rust → WASM** (wasm-bindgen, in a web worker) | Browser and desktop alike | Hot code inside the frame loop or the rebuild scheduler: procedural generators (stones, roofs, walls), spatial index, mesh ops (CSG of footprints, simplify, straight skeleton), noise, pathfinding. Rapier is already this. | Copying data in and out: pass typed arrays and shared buffers, never JSON. Ship each module only when its plugin is enabled. |
| **Rust native** (Tauri commands) | Desktop only | Things a browser can't do well: file system and project folders, long offline bakes (GI probes, lightmaps, texture compression, LODs), multi-threaded batch jobs, file watching, exports. | IPC crossing: use binary channels or write results to files, not big JSON payloads. |

Rules:

- The game and the World Builder (with Player mode) must run in a browser without the desktop app. Native Rust is for tools and bakes
  (and speed-ups) only; each native feature has a WASM or TS fallback or is clearly marked desktop-only.
- Write in TS first; move a piece to Rust/WASM when a profile shows it's hot. A plugin may ship TS and WASM versions of
  the same generator behind one interface, and the Work Bench shows which one is running and its timing.
- Shared Rust code lives in one crate (`crates/supersim/sim-native`) that builds to both WASM and the Tauri backend, so the same
  generator can run in either place.

Why WebGPU, and how we keep its promise:

- WebGPU is not faster by default. It wins when we design for it: fewer state changes, instancing everywhere, render
  bundles for static geometry, and compute shaders that move work off the CPU (culling, grass, particles). The core
  and plugins are written that way from M0.
- The shader split (GLSL vs WGSL) that hurt legacy goes away because nobody writes either. TSL is the single
  source. Post effects (pixel, outline, toon) are TSL nodes too.
- WebGL2 stays as a free safety net (older GPUs, browsers with WebGPU turned off), not as a second target. On WebGL2
  the demo only has to run, not hit the full budget, and compute-only features are allowed to be off.
- Babylon is dropped: its WebGPU path is mature, but it is a heavier bundle, and running two engines was legacy's
  main source of bugs. three.js is smaller and fits "ultra minimal".
- Risk: three's WebGPU renderer and TSL are younger than its WebGL renderer, and some examples and addons are
  WebGL-only. Mitigation: we use only what works on `WebGPURenderer`, pin the three.js version, and upgrade on purpose.

### 3.1 Kernel (`sim-core`): the only code that always loads

- **World**: ECS with struct-of-arrays storage (bitECS, already used in legacy). Entities are numbers and
  components are typed arrays.
- **Scheduler**: fixed-step simulation plus a variable render step, with named phases
  (`input → sim → physics → late → render`). A system runs only when its query matches something.
- **Plugin host**: load, unload and hot-reload plugins; order them by declared dependencies; expose their capabilities.
- **Events**: a typed event bus, pooled with no per-frame allocation.
- **Commands and undo**: every edit is a command, whether it comes from a tool, the UI, a script or AI (MCP). One
  undo stack.
- **Config**: layered values (built-in defaults, read-only → project → world → entity override), validated by each
  plugin's schema.
- **Serialization**: world ⇄ plain JSON files. Each plugin serializes its own components.

Target: the kernel stays under ~15 KB gzipped and has no rendering code.

### 3.1.1 The `build` plugin: services every component needs

To keep the kernel tiny, the building services live in one foundation plugin, `build`, that all component
plugins depend on. It has to be solid early because every component is shaped by it.

| Service | Why |
| --- | --- |
| Stroke model | One record for every gesture: id, tool, points, per-point width/height, flags, seed. Saved, undone and copied; all generators read it. |
| Handle model | Components declare draggable handles (wall height, roof pitch, path width) with snapping and limits; `build` draws them and routes input. |
| Spatial index | Queries over strokes and pieces: what a stroke crosses, nearest wall, free space, height ranges (for bridges and supports). |
| Terrain height | Height and normal at any point, for placing anything. |
| Neighbour events | When a stroke changes, overlapping components get `onNeighbourChanged` (path into wall → door; path into fence → gate). |
| Dependency graph + dirty flags | Each generated piece records the strokes it read; a change rebuilds only those pieces. |
| Rebuild scheduler | Budgeted per frame, cursor area first, cheap preview then full detail, heavy work in workers. |
| Deterministic seeds | Per stroke and piece, so a rebuild looks identical. |
| Fields | Distance fields and masks: window damage on plaster, path masks that cut grass, wetness by water. |
| Light registry | Many cheap lights with clustering and day/night switching. |
| Feel hooks | "Piece appeared / changed / removed" events for pop, settle and morph animations and material-tagged sounds. |

### 3.2 Plugin contract

```ts
definePlugin({
  id: "ik",                       // unique
  version: "0.1.0",
  needs: ["bones"],               // load order + auto-enable
  settings: schema({              // drives UI, files, MCP, validation
    iterations: int(8, { min: 1, max: 32 }),
    tolerance: float(0.001),
  }),
  components: { IkChain, IkTarget },
  systems: [{ phase: "late", query: [IkChain], run: solveIk }],
  tools: [ikHandleTool],          // viewport tools (gizmos, brushes)
  panels: [],                     // optional extra UI, lazy-loaded
  commands: [],                   // palette + MCP + keybindings; each has a capability id (§3.11)
  assets: [],                     // file kinds this plugin owns
});
```

- Plugins are lazy ES modules. Disabled means not downloaded.
- A plugin talks to others only through components, events and declared capabilities, never through deep imports.
- Each plugin has a perf budget (ms per frame at N entities), checked in tests.
- Each component field declares how it syncs over the network: `local`, `owner` or `server` (§3.9).

### 3.3 World components: families and variants, all plugins

Everything you can build is a **component plugin**, and every variant of it is a **sub-plugin**. Nothing is
hard-coded: the built-in wall types are plugins written exactly the way a user's custom wall would be.

```
wall                      family: stroke = polyline, handles = height, thickness
├─ wall.wood              variant: wood type, plank width, colour, weathering, moss…
├─ wall.brick             variant: brick size, bond pattern, mortar colour, wear…
└─ wall.custom-*          user variants made in the Work Bench
```

- **Family plugin** owns the shared part: how you draw it (stroke type), its handles, its sockets, and how it joins
  neighbours. It defines the base schema every variant gets.
- **Variant plugin** owns the look and detail: the generator that turns the stroke into meshes, plus its own tunables
  (extends the family schema). Switching a variant on a placed object keeps the stroke and swaps the generator.
- **Sockets** let components compose: a wall offers door, window and gate slots; a building offers roof, chimney,
  window and door slots; a road offers lamp and fence slots along its edges. Any plugin that fits a socket type can
  fill it (a window plugin works in a wooden wall and a castle tower).
- **Presets** are saved tunable values for a variant ("mossy old brick"). Built-in presets are read-only; you make a
  copy to change one.
- **Custom** variants are user-made in the Work Bench, from scratch or by copying a built-in one.
- **Variant or preset?** A variant that only changes data (colours, sizes) is a *preset* of its parent. Only a
  variant that changes the generator code is its own sub-plugin. This keeps the plugin count honest.

Catalogue: the user's list merged with the Tiny Glade inventory (research §3 and §7.2). ★ = in Tiny Glade.

| Family | Variant sub-plugins | Main tunables | Tool / socket |
| --- | --- | --- | --- |
| `wall` ★ | stone masonry, brick, wood timber, wood plank, plaster, custom | height, thickness, course height, stone size range, jitter, mortar gap, plaster on/off, peel amount, moss | draw a polyline; drag height |
| `wall.top` ★ | flat, crenellated (battlements), machicolated, walkway, ruined | merlon width/height, gap, overhang | socket on wall top |
| `building` ★ | castle box, castle cylinder (round tower), L-shape from a wall ring, glued group, custom | footprint, floors, floor height, foundation, supports (none, columns, beams) | draw a footprint; drag height |
| `roof` ★ | gable, hip, cone, flat, custom | pitch, curvature, overhang, spire, rotation | socket on building; drag pitch |
| `roof.tiles` ★ | clay, slate, thatch, shingle | colour ramp, tile size, wear | material of a roof |
| `window` ★ | square, arched, slit, round, multi-panel, custom | size, panel count, frame, shutters, flower box, plaster damage radius, night glow | socket on wall / building; neighbours blend into multi-panel |
| `door` ★ | wooden, stone arch, grate, tunnel, custom | width, arch ratio, material from wall | made by a path meeting a wall, or a socket |
| `gate` ★ | wooden, iron, custom | width, post style | made by a path meeting a fence or wall |
| `chimney` | brick, stone, custom | height, cap, smoke | socket on roof |
| `road` ★ | mud/dirt, cobble (3 kinds), flagstone, tar, custom | width, quality / wear, edge softness, material blend | draw a path; cuts grass |
| `stairs` ★ | stone, wood, spiral, ladder, platform, bridge | step height, width, slope thresholds, pillars, rails | made by a path on a slope, or drawn |
| `fence` ★ | wood, low stone, hedge, custom | height, post gap, gate spacing | draw a polyline |
| `terrain` ★ | raise, lower, smooth, flatten, mould | radius, strength, falloff, embed buildings | brush on ground |
| `water` ★ | pond, river, waterfall (later), custom | depth, ripples, reflection, wet edge, plants | draw an area or a path; stepping stones where paths cross |
| `floral` ★ | flowers, bushes, grass, crops, custom | colour, density, height, wind | paint an area |
| `ivy` ★ | ivy, roses, moss | growth radius, density, light preference | grows on walls / paint |
| `tree` ★ | oak, pine, fruit, custom | size, lean, density | point or paint area |
| `lamp` ★ | lantern, lamp post, torch, window glow, custom | colour, intensity, flicker, radius | point, or socket on road / wall |
| `flag` ★ | pennant, banner | colour, size, wind | socket on roof / tower |
| `prop` ★ | barrel, cart, stall, anvil, well, custom | rotation, scale, auto-spawn rules | point; auto-clutter near buildings |
| `life` ★ | sheep, ducks, birds, fireflies, custom | count, wander radius, interactions | paint an area |
| `sky` ★ | time of day, season, fog, snow | sun angle, palette, fog density | world setting |
| `palette` ★ | per world | wall, roof, grass and sky colour ramps | world setting |
| `camera` ★ | orbit, free fly, third person, first person, top-down, side, cinematic, photo; allowed modes per body / zone / story / role | filters, FOV, depth of field | view setting |
| custom | any new family | defined in the Work Bench | defined by its plugin |

### 3.4 Views

The app is eight views over one live world (more later). Each view is a plugin and loads lazily (the Work Bench editors are never
downloaded until you open it), so more views can be added later without weighing on the others.

| View | Purpose | What you see |
| --- | --- | --- |
| **World Builder** (default) | Create a live world with minimal effort, then live in it | The world full-screen, a handful of brush tools (§1.1), time of day, and tuning one tap away. You build while the world runs. **Player mode** (one button, same view): tap any entity to enter it and live in the world as it (a humanoid, bird, spider, lamp…) with its own controls and camera; interact with others; transform where allowed (a humanoid becomes a bird at a button press). **All game master abilities stay available in Player mode**: build, tune, spawn, change time and weather, or hop into another entity without leaving the body you are in. The tools tuck into one corner button so the HUD stays minimal. |
| **Work Bench** | Create the things that go into the world, in three sub-views | **Component Builder** (buildings, bodies and NPCs, weather, any component), **Ability Builder** (magic, martial arts, skills, component and world manipulation), **Tool Builder** (weapons, magic scripts, robots, gadgets). Each: one subject on a test stage, its tunables and presets, sockets, code and graph editors (TS / TSL), unlock and use requirements, and its cost (triangles, draw calls, generate and think time). Built-ins open read-only; make a copy, edit, **Publish**. Writing code / plugins exists only in the game master build. The only technical view, still kept minimal. |
| **Personality Studio** | Create personalities, on their own | Author a **mind** as a standalone asset: personality, how it responds, memory, effects and abilities. Test it on a stage by talking to it and firing events. Then attach it to anything made in the Work Bench (§3.7). |
| **Designer** | Build screens: settings, HUDs, menus, analytics | Two modes: **Widgets** (design UI components) and **Screens** (place and link components into screens, with data sources). Screens run in the game and in Player mode (§3.8). |
| **Player View** | Players and multiplayer, for the game master | Accounts, roles (what a role may do, how much it may take, which bodies it may play), the player database (titles, items, money, play style), zone access rules, and multiplayer setup (§3.9). Live list of online players; several game masters at once. |
| **Multiverse** | See and connect every place | Universes → worlds / planets → areas → zones as one zoomable map; travel links (roads, portals, space travel); alternate realities of a world (§3.15). |
| **Story Board** | Missions, story, automations, schedulers | Cards in a flow: triggers, timers, conditions, branches, actions, rewards; givers are minded entities; test-run instantly in Player mode (§3.16). |
| **Sound Studio** | Create sounds, effects and music | Design sound effects, ambiences and background music, hear them in context, and link them to events, materials, abilities and world states (§3.18). |

What any entity can be:

- **There is no "NPC" or "player" type.** Anything can get a behaviour (it acts on its own) and be possessable (you
  can drive it). A lamp can be a character; a spider can be the player.
- **Forms.** An entity can have several forms (humanoid, bird…), each a set of components with its own body,
  controls and camera. Transforming swaps the form with a short transition; identity, memories, relationships and
  stats stay with the entity. Forms are made in the Work Bench.
- **Body and mind are separate assets.** The Work Bench makes bodies (components, forms, body actions). The Personality Studio
  makes minds (who it is, how it responds, what it remembers, its effects and abilities). You attach a mind to any
  body; the same mind can go on a bridge or a bird.

**Camera modes** (the `camera` plugin; each mode is a small camera rig plugin with its own schema):

| Mode | Use |
| --- | --- |
| Builder (orbit + fly) | the only camera outside Player mode; Tiny Glade style: smooth, gentle limits |
| Free fly | fly anywhere, any speed |
| Third person | behind and above the possessed body; collision-aware, adjustable distance and shoulder |
| First person | through the body's eyes (a bird, a cannon, a lamp…) |
| Top-down | straight down, map-like; RTS / base building |
| Side view | 2.5D, side-on; platformer-style areas and cutscenes |
| Cinematic | rails, fixed shots, follow paths; driven by Story Board cards |

- **Outside Player mode there is one camera: the builder camera** (orbit + fly, made for building). No camera
  button is shown.
- **In Player mode a camera button appears at the bottom right, just above the assistant**, and fans out the
  allowed modes to its left. **Game masters** get every mode and can switch anytime (also by keyboard shortcuts
  on desktop, or by asking the assistant). Switching blends smoothly (no snap). Each mode keeps its own settings (FOV,
  distance, smoothing, height) per game master.
- **Players are restricted**: allowed modes come from rules, combined: the **body / form** they possess (a bird
  allows first, third and top-down; a tower cannon only first person), the **zone** (a dungeon forces third person;
  a map room forces top-down), **missions and story** (a Story Board card can set, lock or unlock a camera, or play
  a cinematic shot, which overrides the rest while it runs), and **roles / titles**. With only one mode allowed, the
  camera button disappears from the player's HUD.
- Cameras are local to each device (not sent over the network), except when a game master **spectates** a player
  through that player's camera.

Rules for every view:

- **Elegant and minimal first.** The world fills the screen. A view shows only a few soft, rounded controls at a time;
  everything else is one tap away and never permanently on screen. Same layout grammar in every view.
- One project, one undo history; switching views is instant and never reloads the world.
- A change in the Work Bench or Personality Studio shows up live in the World Builder for every instance.
- **Zero compromise on performance.** A view costs nothing while closed. Every view must run on a mid-range Android
  phone (§3.6); a view feature that can't, doesn't ship until it can.

### 3.5 Shell (`apps/supersim`)

- **Absolute minimal: no top, left or right bars.** The world fills the whole screen, edge to edge, on desktop and
  mobile alike. All UI is a **few floating round buttons**; tapping one **expands** it into its options, and tapping
  again (or elsewhere) folds it away.
  - **Workspaces (dot)**, top left: covers the **whole view with frosted glass** (blurred, see-through) and shows the
    workspaces as a **grid like the Library**: large round icon, name, one faint line (e.g. "128 online"). Library,
    World Builder, Work Bench, Personality Studio, Designer, Players, Story Board, Sound, Multiverse, plus any
    plugin workspaces, Assistant and Settings. The current one is highlighted. Tap one to switch; the glass closes. The glass effect is
    reserved for this menu.
  - **Build (hammer icon)**, top right corner: toggles **build mode**.
    - **Header row = favourite tools only**, one straight row between the Play button and the hammer,
      right-aligned towards it (scrolls sideways on narrow screens). Pick one, then draw in the world.
    - **The picked tool stays highlighted** (accent ring and fill) until it's dropped; **tapping it again clears the
      pick** (back to plain select). A picked tool that isn't a favourite shows at the end of the row with a dashed
      ring while in use. The settings panel follows the pick ("nothing picked" when cleared).
    - **All tools (dashed "…" button)** at the start of the row: opens the **tool picker** in the settings panel (below):
      search at the top, every installed family plugin grouped by kind (structure, details, ground,
      nature, life, custom). Tap a tool to use it and the picker **closes by itself**; **star** a tile
      to pin it to the header, unstar to remove. Favourites are
      saved per game master (a small config file, like everything else).
    - **Build options column under the hammer** (build mode only): colour palette, settings of the picked or selected
      thing (a few key settings from the schema, "more" for the rest), grid and snapping, **history** (no separate undo/redo buttons). These are the
      **pinned** options; a **"⋮" more options** button at the end of the column opens the full list in the panel
      (time of day, camera, layers, measure, brush size, visibility, materials, and anything plugins add). Tap one to
      open it, star it to pin it to the column. Same pattern as the tools row.
    - **History** opens in the settings panel as a timeline of actions (newest on top, icon, short description,
      time). Tap any step to jump the world back or forward to it; steps after the current one show struck through
      until a new action replaces them. Ctrl+Z / Ctrl+Shift+Z still work on desktop. Built on the command journal.
  - **Library (folders)**, top left, between the workspaces dot and Play (row: eye, workspaces, Library, Play): opens the **Library workspace**, a
    component file browser shown as a **table** (sort by any column, search across name / kind / author / file, filter
    chips in the header that combine, pick which columns show; phones show name and kind only); tap again to go back
    to the previous workspace. Also listed in the workspaces grid.
    It lists what the active meta-main links (in game) plus local drafts and beta items, with live counts of placed
    instances; archive hides an item but never deletes it.
    - **Show in folder** (pinned option): every component and entity is just files and folders listed in a meta-main,
      so this opens the operating system file manager (Explorer on Windows, Finder, Files) with the item's file
      selected. Cloud items are first fetched into the local cache, then shown there. Also on the item: **show the
      meta-main entry** (opens the meta-main file at that entry) and copy path. Desktop (Tauri) reveals directly;
      Android opens the system Files app at the folder when allowed, otherwise shares the file; the browser build
      offers copy path and download instead.
  - **Play**, top left in the header, after the Library button: Player mode toggle (game master powers stay).
  - **Camera (Player mode only)**, bottom right, just above the assistant: fans out the allowed camera modes (see
    "Camera modes" in §3.4); hidden outside Player mode, where the builder camera is always used.
  - **AI assistant (sparkles)**, **bottom right corner**, always there: opens a small chat card beside it
    (rounded input pill, short replies). It knows the current workspace and selection and acts **through the same
    commands** as the tools (via the MCP tool surface), so everything it does lands in history and can be undone,
    and it can only do what the user's role allows. Examples: "put a mossy wall around the well", "make this mind
    grumpier", "schedule a market every dawn", "why is fps low here?". While open it hides the context dock.
    - **It sees what you see**: workspace, open panel or dock, picked tool, selection and its settings, camera, a
      snapshot of the viewport, recent history, errors, fps, and a summary of the world it can dig into on demand.
      "Make *this* taller" and "what's wrong *here*?" just work.
    - **Anything and everything**: the assistant is meant to be a main way of working. Every command in every
      workspace is available to it (building, Work Bench, minds, Story Board, Designer, players, publishing),
      within the user's role. Risky actions (delete, publish, player changes) ask first.
    - **Agents**: for big jobs it **spawns sub-agents** that work in the background ("dress the whole village",
      "write five side quests"), show progress in the chat card, and hand back one batch of changes to accept or
      undo.
  - **Assistant workspace** (in the workspaces grid): controls the assistant itself.
    - **Look and feel**: chat card position and size, avatar / icon, voice on or off, tone, how chatty, language.
    - **Models**: off, **local** (a small model in the browser via WebGPU, or a local server like Ollama /
      llama.cpp), or **remote** (the user's own key; OpenAI-compatible or Anthropic). Pick a model **per task**
      (quick edits, planning, vision), with fallback when offline. Zero budget by default: local first.
    - **Agents**: allow sub-agents or not, how many at once, budgets (steps, time, tokens), which commands each may
      use, run in background or wait.
    - **Permissions**: per action type: do it, ask first, never.
    - **Context**: what it may see (viewport snapshots, world summary, files, chat history), per game.
    - **Memory**: notes and preferences it keeps; view, edit, delete.
    - **Tools**: extra MCP servers and plugin tools it may use.
    - **Usage**: tokens / time per day for remote models, with a cap.
    - All of it is config files, like everything else.
  - **Settings is a workspace** (in the workspaces grid, no floating gear): every category as a tile (video, audio,
    input, network, game / meta-main, account, roles, plugins, data folder, footer, about; AI lives in the Assistant workspace); favourite categories
    in the header; tap one to edit it in the panel; right column: search, changed, reset, export (settings are files).
  - **Hide / show (eye)**, **top-left corner, first in the top row** (eye, workspaces, Library, Play), small and quiet: hides every other button (and open sheets) so only
    the world is left; tap again to bring them back. Hidden state survives view changes; a keyboard shortcut on desktop.
  - **One settings panel, one place:** every setting (palette, selected thing, grid and snapping, global settings,
    and any plugin's options) opens in the **same panel area**, framed exactly by the buttons around it: top
    just under the header row, left edge lined up with the "…" button, right edge next to the build column, bottom
    level with the last button of that column (history). Contents scroll inside; it never grows past that frame (on
    narrow screens it keeps a minimum width and extends left). One simple rounded card with a solid background,
    an icon and title at the top, then sliders, colour dots or small pill tabs. Opening another option swaps the
    contents; tapping the same button again closes it. The active button is highlighted. On phones the panel takes the
    width left of the button column.
  - **Tool picker** (all tools, "…") opens in that **same panel**: pill-shaped search, smaller round buttons with
    faint labels, grouped by kind, a star on each; picking a tool closes it.
  - Same visual language everywhere: round buttons, colour dots, plain sliders, faint lowercase labels; no extra
    windows or nested boxes.
  - No header text. The only always-visible text is a **faint footer line** in small, light type: mode (world /
    build / player), game version, channel, fps (more stats optional, configurable).
- **Every view uses the same skeleton**: views dot and Play top left; a view-specific **mode button** top right
  (toggles that view's editing mode); its **favourites** in the header with "…" for all; **pinned options** in the
  right column with "⋮" for more; the one panel; top-left row of eye, workspaces, Library, Play; AI assistant bottom right; faint footer. Only the canvas and the
  lists change. **Every canvas uses the full screen**, edge to edge; buttons float over it (no reserved margins).
- **Context dock** (Work Bench, Sound Studio, any view that needs it): a rounded strip along the bottom, between the
  left edge and the right column. Its content follows the option picked in the right column: node graph, animation
  timeline (tracks and keys), effects (particles, trails), rig and IK, material (TSL nodes), code, sound graph,
  sequencer, or anything a plugin adds. Options that open a dock highlight while their dock is showing; other
  options still use the panel.

| View | Canvas | Mode button | Header favourites ("…" all) | Right column ("⋮" more) |
| --- | --- | --- | --- | --- |
| Library | **table** of every component: name, kind, version, status (in game / draft / beta), placed count, author, modified, file; sortable columns, search, filter chips, choose columns; select a row (grid view optional) | folder: browse | filters (in game, drafts, mine, walls, minds, abilities, boards, sounds, beta) | details, **show in folder** (OS file manager), go to in world (list of placed spots, tap to fly there), edit in Work Bench, versions (compare, roll back, pin), used in · show meta-main entry, copy path, open in VS Code, duplicate, publish to beta, archive |
| World Builder | the world | hammer: build | build tools | palette, settings, grid, history · time of day, camera, layers |
| Work Bench | full-screen preview + context dock | wrench: edit | component / ability / tool + recent assets | graph, animation, effects, rig and IK, schema, versions · material, code, test in world, export |
| Personality Studio | the mind as a soft shape + trait chips | face: shape | favourite minds | traits, memories, responses, test chat, attach · abilities, voice, AI model |
| Designer | dashboard grid | layout: widgets ↔ screens | widgets (line, bar, table, 3D, slider…) | data, links, layout, history · refresh, share |
| Players | player list | people: manage | filters (online, game masters, near me…) | player, actions, roles, play style, audit log · zones |
| Story Board | cards in a flow (missions, story, screen flows, automations, schedules) | route: design | card types (trigger, timer, condition, branch, show screen, talk, go to, fight, run command, reward…) | requires, rewards, limits, schedule, test run, versions · board kinds |
| Sound Studio | full-screen waveform + context dock | wave: shape | generators (oscillator, noise, sample, filter…) | sound graph, sequencer, bind to event, spatial, mixer · versions |
| Multiverse | nested places | planet: shape | universe, planet, area, reality, portal | realities, time flow, physics, travel, versions |
| Settings | tiles for every settings category | sliders: edit | favourite categories (video, audio, input, game, AI…) | search, changed, reset, export |
| Assistant | the chat, larger, with running agents | sparkles: configure | favourite sections (models, agents, permissions…) | look and feel, models and routing, agents, permissions, context, memory, tools, usage |

- Desktop and landscape phones use the layout above. **Portrait phones** adapt: the top row keeps only views, play
  and the hammer; the **favourite tools move to a bottom row** (thumb reach, scrolls sideways, "…" first); the
  options column stays on the right; the settings panel becomes a **bottom sheet** above the tool row (full width
  left of the column, about 45% of the height); the footer line shrinks under the tool row.
- Buttons sit in thumb reach, settings open in the one panel area. Command palette (Ctrl+K)
  on desktop as a shortcut, never required.
- **Tools on top, settings on the right (2026-10-30).** The top row holds things you pick and then use on the
  canvas: brushes, **Inspect** and **Erase** included. The right column holds settings only: in the World Builder
  **tool settings** (the picked brush's tunables for its next strokes, or what Inspect selected), **colour** (its
  colour tunables as colour dots), **utilities** (its on/off switches: chimney, clutter, windows…) and **history**; "⋮" holds world things (sky, time, build list, project).
  Global settings (renderer, quality, camera…) live in the Settings workspace, not here.
- **Each workspace swaps the canvas.** Only the World Builder draws the world (it pauses elsewhere). The Work Bench
  draws its own **builder stage** (a plain floor where a brush's canned strokes are generated apart from the world,
  live as it is tuned; brushes are its top-row tools; settings, colour, utilities, test and code in its column);
  the Library is a full-width table with filters as top-row tools and the picked brush's details on the right; the
  other workspaces show their main editor on a plain page (Players list, Story Board,
  Sound Studio, Multiverse, Personality Studio, Library, Assistant), with their other options in the column.
  Settings is frosted glass over the world, closes with its button or any button outside it.
- Every panel and popover is frosted glass (translucent, blurred), with a close button.
- Wireframes are sketched in chat first; the current reference is the "workspaces" wireframes (2026-10-30).
- Every panel scrolls by itself with a visible scrollbar, and rows shrink to fit (lesson from legacy).
- React only for the chrome. The viewport and gizmos are plain three.js.
- Port 1470 (legacy keeps 1420; 1430 is SuperKrypt).

### 3.6 Platforms: desktop and mobile, Windows and Android first

Cross-platform is a must. One codebase, one app, tuned for each device class.

| Priority | Platform | Shell | Renderer |
| --- | --- | --- | --- |
| 1 | **Windows** | Tauri 2 (WebView2, Chromium) | WebGPU (D3D12 underneath) |
| 1 | **Android** | Tauri 2 Android (system WebView, Chromium) | WebGPU where the WebView and GPU support it, else WebGL2 |
| 2 | Browser (Chrome / Edge, desktop and Android) | none | WebGPU, WebGL2 fallback |
| 3 | macOS, iOS, Linux | Tauri 2 | Should work; not tested every milestone |

Rules:

- **Every milestone is checked on both a Windows laptop and a mid-range Android phone** before it's done. Android is
  not a later port.
- **Quality tiers** chosen at start from a quick GPU probe and adjusted live by frame time: Low (phones, WebGL2),
  Medium, High (desktop GPU). Each plugin declares what it drops per tier (grass density, shadow size, AO, GI,
  post effects, render scale). Tiers are plain settings, so you can override them.
- **Dynamic resolution** on mobile keeps the frame rate steady and protects battery and heat. Mobile targets 30 fps
  steady (60 where the device allows), and the game pauses rendering when idle or in the background.
- **Touch first, mouse and keyboard great.** Tiny Glade-style building works with fingers:
  one finger draws a stroke, two fingers orbit, pinch zooms, and long-press grabs a handle. Handles and buttons are
  at least 44 px, the cursor preview becomes a ghost preview under the finger, and gamepads work for play.
- **Responsive layout.** Phone portrait, phone landscape, tablet and desktop each get a fitting layout of the same
  panels (legacy's phone tabs idea). The Work Bench works on a tablet; its code editor is usable on a phone but desktop
  is the main place for code.
- **Native Rust on Android too.** Tauri compiles `crates/supersim/sim-native` for Android (arm64), so native commands work on
  phones. Long bakes are still desktop jobs; phones get the results as files.
- **Storage.** Projects live in the app's data folder on Android and in `data/` on Windows. Moving a project between
  devices is explicit: export/import a folder or zip, or sync through the SuperQvrn hub. Still no autosave.
- **Memory and download size matter on phones.** Plugins load lazily, textures are compressed (KTX2 / Basis), WASM
  modules load only with their plugin, and the Android APK stays small.
- **WebGPU on Android is the main unknown.** Its availability in the Android system WebView varies by Android
  version and GPU. M0 includes a spike on a real device: confirm WebGPU in the Tauri Android WebView, measure the
  WebGL2 fallback, and set the Low tier from those numbers.

### 3.7 Mind: personality, memories and stories

Research with sources: [docs/research/mind-view.md](../research/mind-view.md). Games that feel alive (Dwarf Fortress,
RimWorld, The Sims, CK3, Animal Crossing) share three things: a few numbers (needs, traits), a filter that turns
events into memories, and a UI that shows *why* someone feels the way they do. No LLM is needed for any of it.

**A mind is its own asset, made once and then attached**

1. **Create** a mind in the Personality Studio, with no body needed: personality, how it responds, what it remembers, its
   effects and abilities. Built-in minds are read-only references; you make a copy.
2. **Attach** it to anything made in the Work Bench: a bridge, a house, a lamp, a sheep, a humanoid. The body
   declares what it can do (a bridge can creak, glow, sway; a bird can fly, sing), and the mind decides when.
3. **Live and evolve.** Once placed in the world, each instance gets its own copy of the mind's state and grows from
   its interactions: new memories, changed opinions, personality drift, unlocked abilities. The asset you authored
   never changes by itself; you can explicitly save an evolved instance as a new mind.

**What a mind has**

| Part | What it is | Example |
| --- | --- | --- |
| Personality | Traits, quirks, mood | A grumpy old bridge, a shy lamp |
| Responses | How it answers questions and reacts to being talked to: rules and templates first (topics, moods, memories fill the blanks), a small AI model optional later | A traveller asks the bridge "Is it safe?"; it answers from its mood and its memories of storms |
| Memory | What it notices and keeps, and for how long | The bridge remembers the flood and who crossed at night |
| Effects | Criteria → effect rules that use the body's abilities: when a feeling, need, memory, time or event matches, do something in the world | A happy bridge glows at dusk; a scared one creaks and sways when wolves cross |
| Abilities | What it can actively do, from the body's list plus mind-granted ones; living entities have many, objects a few | A house shelters travellers when it likes them; a bird warns others |
| Relationships | Opinions of others, each with its reasons | "+10, the miller fixed my planks" |
| Story | Backstory and story beats it gathers as it lives | "Built after the flood of year 3" |

The same mind shape scales from an object (a few traits, a handful of memories, two or three effects) to a living
creature (needs, routines, many abilities).

**Data model: one `Mind` component, small and fixed-size**

| Part | Shape | From |
| --- | --- | --- |
| Personality | Five OCEAN sliders + up to 3 quirk tags ("hates rain", "loves bells") | Big Five, DF facets |
| Needs | 2–5 needs per kind (hunger, rest, social… a lamp might have only "be lit") | The Sims, RimWorld |
| Memories | A capped ring: (what, who, where, feeling, importance, expiry). Repeated memories become **core** and can nudge personality | Dwarf Fortress, Generative Agents |
| Relationships | A ledger: opinion of each other entity, each with its reasons ("+10 saved me from the wolf") | CK3 |
| Goals and schedule | A daily routine by default; goals override it | Stardew, utility AI |
| Story | A few story beats (a backstory card plus events that become chapters) | RimWorld backstories, Wildermyth |

**How it runs (cheap by design)**

- **Memories from events:** world events go through a perception gate (did it see/hear it?), a relevance gate
  (does it care, given its traits?), an importance score, merge with similar memories, then a capped insert. Decay is
  computed lazily when read, never per frame. The same event feels different to each entity because traits filter it.
- **Deciding:** utility AI scores options from needs, traits, memories and relationships. Schedules are the default;
  behaviour trees only for body actions (walk, sit, fly).
- **Story sifting** looks for patterns in the event log ("rivals who made up") only when idle, and turns them into
  story beats.
- **Mind LOD:** focus (the possessed entity and those near it) → near → far (coarse ticks) → sleeping (frozen and
  fast-forwarded when woken). Budget about 1 ms per frame on desktop and 0.5 ms on a phone (to measure).
- **Light minds** for objects: a lamp, window or building gets 2–3 traits, about 6 memories and one story line, and
  shows its mood in the world (a happy lamp glows warmer, an old house creaks).
- **Mind survives transformation:** the mind is separate from the body, so a humanoid that becomes a bird keeps its
  memories, relationships and story, and gains a core memory of the change.

**LLM: optional flavour, never required**

- The world is fully alive with no model. An optional `mind.llm` plugin may phrase dialogue or write a reflection.
- It never writes simulation state, every line has a template fallback, outputs are cached, and it's off by default on
  mobile. On-device models (~1B params, ~0.7 GB at 4-bit) are too heavy for mid-range phones today; desktop or a
  local server only, until real-device benchmarks say otherwise.

**Personality Studio (minimal).** A mind is edited as a few cards: personality (a wheel of sliders
and quirks), responses (topics and lines), memory (what it notices, how long it keeps it), effects (criteria → effect
rules, written as plain sentences like "when *scared* and *night*, then *creak*"), and abilities. A test stage on the
side lets you talk to it, fire events (a storm, a stranger crossing) and watch its feelings, memories and effects
react. Nothing more on screen. For a placed instance, the same cards show how it has evolved: its memory timeline,
relationship web and story.

**Plugins:** `mind` (core component, LOD, attach to bodies), `mind.needs`, `mind.memory`, `mind.social`,
`mind.story`, `mind.respond` (rules and templates for answering), `mind.effects` (criteria → effect rules),
`mind.llm` (optional, later: a small AI model behind `mind.respond`). Each can be off; a world with no minds pays
nothing.

### 3.8 Designer (was Control Room): settings, HUDs and analytics screens

> **Dropped for now (2026-10-30):** the Designer workspace is out of the app until it's needed; HUDs and screens
> stay plugin UI. The design below is kept for later.

The fourth view builds every **screen** that isn't the 3D world: settings panels (video, audio, input / controls,
custom game settings), in-game HUDs and menus, and analytics dashboards (grids, 2D and 3D charts, custom layouts).
The same screens run inside the game, in the World Builder and in Player mode.

It has two modes (the top-right mode button switches them):

| Mode | Purpose | What you do |
| --- | --- | --- |
| **Widgets** | Design the UI components themselves | Build or edit a widget (button, slider, toggle, key-binding picker, grid, chart, gauge, minimap, dialogue box, custom): its look, its states and its settings schema. Built-ins are read-only; you make a copy. |
| **Screens** | Place and link components into screens (runs live) | Lay widgets out on a screen (stack, grid, free, docked to a corner of the game view, or placed in 3D), then **link** them: data sources into widget inputs, widget outputs into game settings or actions. The screen runs live as you link, with real data. |

Building blocks (all plugins with schemas, like everything else):

- **UI components (widgets)**: controls, layout containers, text, grids / tables, 2D charts (line, bar, area,
  scatter, heatmap), 3D charts (bars, surfaces, scatter clouds rendered with three.js), and custom widgets.
- **Data components (sources)**: anything a screen can read: game and world state (entity stats, counts, positions),
  mind state (moods, memories, relationships), engine metrics (fps, frame time, draw calls, memory), settings
  values, project files (JSON / CSV), the SuperQvrn hub, and HTTP fetch (explicit, user-configured URLs only).
  Transforms (filter, group, aggregate, window over time) sit between source and widget.
- **Links**: typed wires from a source or widget output to a widget input or a game setting / command. Undoable,
  saved in the screen file.
- **Screens**: the result, saved as a file. Built-in screens (the default video / audio / input settings, the
  perf HUD) are read-only references you can copy and restyle.

Rules:

- Elegant and minimal: the default screens follow the same quiet, rounded style as the rest of the app.
- Zero compromise on performance: a screen's widgets render only while visible; data sources are pulled at a rate
  you set (never per frame by default); charts draw to a canvas or WebGPU, not thousands of DOM nodes. Runs on a
  mid-range Android phone.
- Touch-friendly in both modes; Widgets mode is most comfortable on a tablet or desktop.
- Charts: our own light widgets on canvas / three.js first; a small open-source library (e.g. uPlot, MIT) only if
  it saves real work.

### 3.9 Player View: players, roles and multiplayer

Everything about players is configured here, by the game master: accounts, roles, the player database, and the
multiplayer setup. (Not to be confused with **Player mode** in the World Builder, which is you living inside an
entity.)

**One app, two builds** (§3.10): game masters run the game master build; players get the player build. What anyone can do comes from what the server grants their account.

**Accounts and roles**

- Login handled by our own server (the SuperQvrn hub, Rust), self-hosted, open source only. Guest play and
  local/LAN play work without an account.
- **Roles** are data the game master creates: what a role may do (build, trade, fight, enter zones, chat) and **how
  much it may take** (quotas: max entities, items, currency per day, build area, bandwidth).
- **Role → bodies:** each role lists the entities / NPC bodies its players may enter. A "villager" role can play
  only villagers; a "ranger" role can also become a bird.
- Assignment by the game master, by rules (invite codes, level, time played), or both.

**Game masters: many, each with scoped powers**

- "Game master" is a role like any other, just with wide capabilities. The owner of the world is the **head game
  master** and can appoint others.
- **The game master is like a god in the game:** they can manipulate anything, anytime: weather, time, age,
  bodies, places, players. Above them, **game gods** approve what goes live (§3.17).
- GM roles can be scoped: a **world GM** (everything), a **zone GM** (only their zones), an **event GM** (spawn
  bosses, run events, give rewards), a **moderator** (players only, no building), a **builder GM** (build only).
- **Game masters have everything in unlimited quantity** inside their scope: no costs, no build time, no quotas,
  every item, weapon, ability and title.
- **Working together live:** each GM sees the others' presence (name and cursor in the world, what they're editing).
  The server orders all commands, so there are no conflicts in the data; touching the same object at the same time
  shows a soft lock ("Asha is editing this wall"). Undo is per person.
- **Audit log:** every GM action (grant, edit, give, kick) is recorded with who, what, when and why, viewable and
  revertible in Player View.

**Live players: the game master's control panel**

- A live list of **all online players** (filter, search, sort by zone, role, latency): name, current body, location,
  role, title, level, abilities, inventory summary, latency and coarse region.
- Pick a player (or many) to: change their **title**, **role** or **level**; grant or revoke **abilities** and
  capabilities, temporarily or permanently; **give or take items and money**; teleport them or to them; spectate;
  transform their body; mute, kick or ban. Everything is logged in the audit log.
- Reach a player in the world too: in the World Builder, tapping a player's character opens the same card.
- Designer screens can turn any of this into dashboards (players online per zone, economy flow, top crafters).

**Player database ("player memory")**

| Kept per player | Notes |
| --- | --- |
| Profile, titles, achievements | Shown in-game through Designer screens |
| Inventory items | Server-authoritative, never trusted from a client or a peer |
| Money: earned, spent, traded | An append-only ledger, so every coin has a reason (like a mind's opinion ledger) |
| Stats and progress | Per world and overall |
| Play style | Gathered from play events (explorer, builder, fighter, social, collector…) to recommend quests, areas, groups and items. Opt-in, visible to the player, exportable and deletable. |

Stored on the server in SQLite (open source, embedded), with explicit file exports to `data/`. The game master sees
and edits it here; Designer screens can chart it.

**Zones and access rules**

- The game master **paints zones in the World Builder** (a zone brush) and sets their rules here.
- Zone types: open world, safe zone, **P2P arena**, **group boss fight**, instanced (a copy per group), private.
- Entry rules combine: role, level / titles, party size, **latency** (e.g. under 80 ms for combat zones), and
  **coarse region** (from the server / relay the player connects through, never GPS or precise location).

**Networking: hybrid P2P + servers, built for low latency**

| Layer | Tech (open source) | Used for |
| --- | --- | --- |
| Region servers (authoritative) | Rust (our hub), WebSocket now, WebTransport where available | Persistent world, economy, inventory, roles, anything that must not be cheated |
| P2P groups | WebRTC data channels (work in Tauri on Windows and Android) | Arenas, small co-op, voice later; low latency between nearby players |
| Signalling and relay | The hub for signalling; coturn (TURN) as relay fallback | Connecting peers behind NATs |

- **Interest management:** the world is split into cells; a player only receives what is near them or relevant.
  Busy areas split across servers (sharding) as the world grows.
- **Latency hiding:** client prediction with server reconciliation for your own body; interpolation for others;
  rollback for P2P arenas.
- **Small packets:** binary, bit-packed, delta-compressed snapshots; per-zone tick rates (combat high, a quiet
  meadow low). Built for mobile data.
- **Who decides what:** money, items, roles and zone access are always decided by a server. Peers only decide things
  that are cheap to get wrong (cosmetics, local effects) or that a server can check.
- **Staged:** LAN / P2P co-op first, then one server, then sharded regions. "Massive" is the destination, not M1.

**Impact on the core now:** every component field in a plugin schema declares how it syncs: `local` (never sent),
`owner` (the controlling player or peer), or `server` (authoritative). Getting this into the schema from M0 makes
multiplayer an add-on later instead of a rewrite.

### 3.10 One app, two builds

There is one app, **SuperSim**. It is both the builder and the game. What changes is the **build** you ship:

| Build | Who gets it | What's in it |
| --- | --- | --- |
| **Game master build** | Game masters | Everything: all eight views, all tools, code editors, unlimited powers (as granted to that game master), plus the full game. |
| **Player build** | Players | The game only: World Builder in play form, Player mode, Designer screens (HUD, menus, settings), and builder tools only as abilities with limits (§3.11). No Work Bench, Personality Studio or Designer designer, no code editors. |

Both builds can run in three modes:

| Mode | Runs | Used for |
| --- | --- | --- |
| **Client** | Rendering, input, the HUD and menu screens, prediction | Normal play on Windows, Android, browser |
| **Client + host** | Client plus a host for its own session | P2P arenas, LAN, small co-op without any server |
| **Server only** (headless) | No window, no GPU: the simulation, minds, rules, economy and networking | Dedicated region servers on Windows or Linux (and a cheap always-on PC or VPS) |

How it fits together:

- **Builds are just plugin sets.** The player build is the same app compiled with the game-master-only plugins (view
  editors, code editors, GM tools) left out, so they're not merely hidden, they're not shipped. Nothing is written twice.
- **Powers come from the server, not the build.** Even in the game master build, what you can do online is what the
  server grants your account (§3.9). A player build can never be "unlocked" into a game master by editing it.
- **Plugins declare where they run:** `client`, `server` or `both`, and whether they're `gm-only`. The server build
  never loads a client-only plugin, so it has no three.js and no GPU needs.
- **Server stack:** the headless simulation runs the same TS code under Bun (no browser); the Rust side (the
  SuperQvrn hub) does networking, login, the player database (SQLite) and relays. Hot spots can move into Rust (§3.0).
- **Export = a game package**, indexed by its **meta-main** file (§6.1). The game master build exports a folder (or zip): the world files, the plugins it uses
  with versions, minds, Designer screens, roles, recipes and zone rules, and the server config. The player build
  and the server load that package. Nothing unused ships, so installs stay small.
- **Platforms:** both client builds on Windows, Android and the browser (Tauri for desktop and Android); the
  server-only build as one command-line program for Windows and Linux.

### 3.11 Builder powers as in-game abilities (Clash of Clans, Minecraft)

Some builder features should also be things players do in the game: build a wall, place a house, decorate, tune a
lamp's colour, even wire simple logic. We don't build these twice. **One tool, many policies:** every builder action
is already a kernel command; what changes between a game master and a player is only the **policy** that allows it.

**What the references teach**

| Game | Idea we take |
| --- | --- |
| Clash of Clans | You build only inside **your own base**; every building **costs resources** and **takes time**; a limited number of **builders** work at once; the **Town Hall level** unlocks what you may build and upgrade; **upgrades** level a building up; others attack a **copy** of your base, so your real base is never damaged; clans share and help. |
| Minecraft | **Creative vs Survival vs Adventure** are the *same game* with different rules: unlimited blocks, gathered blocks, or no breaking at all. **Permission levels** (op levels) and server permission nodes (e.g. LuckPerms) grant exact commands; **protected regions with flags** (WorldGuard) say who may build where; **crafting recipes** turn resources into parts; **structure blocks** save and paste builds; **command blocks and redstone** let players wire logic in-game. |

**The model: capabilities + policy**

- **Capabilities.** Every command a plugin declares has a capability id, like `build.wall.place`, `build.wall.tune.colour`,
  `terrain.raise`, `bench.preset.apply`, `logic.wire`. The game master holds `*`.
- **Grants** come from four places and add up: the player's **role** (Player View), the **body** they're in (a beaver
  body can build dams), **items** they carry (a hammer grants `build.wall.place`), and **progression** (a level or
  title unlocks more, like a Town Hall level).
- **Limits** on each grant, all data the game master tunes:

| Limit | Example |
| --- | --- |
| Where | Only inside plots or zones you own or your clan owns (zone flags like WorldGuard) |
| What | A catalogue of allowed components, variants and presets (the in-game shop or recipe book) |
| How much | Quotas: max walls, max height, max entities per plot |
| Cost | Resources from the player's ledger (wood, stone, coins); recipes turn resources into parts |
| Time and workers | Build time per piece; a number of builders working at once (builder NPCs with minds can walk over and build it) |
| Tuning range | Which tunables a player may change and within what range (colour from a palette, a preset, never code) |
| Undo | A short refund window instead of unlimited undo |

- **Game modes are policies.** "Creative" (build anything, free, instant), "Survival" (gather, craft, pay, wait) and
  "Adventure" (no building) are just policy presets the game master picks per world, zone or role, like Minecraft.

**How a player builds (same code as the game master)**

1. The player picks a tool from their **build menu** (a Designer screen listing what their grants allow).
2. The brush works exactly as in the World Builder, with a client-side preview; out-of-policy parts show red.
3. The server checks the command (capability, place, quota, cost, collision) and either accepts or rejects it, then
   charges the ledger.
4. A **construction site** appears and grows over the build time (Tiny Glade's grow animation, stretched), optionally
   worked by builder NPCs. Then it becomes the real piece, owned by the player or clan.

**Work Bench features in the game, lite**

- **Customise:** apply presets and change allowed tunables on things you own (colours, lights, patterns).
- **Blueprints:** save a group of your pieces and paste it again (Minecraft structure blocks); share it with your
  clan. Publishing a blueprint to everyone can require game master approval.
- **Crafting:** recipes that combine resources and parts into new parts (see below).
- **Logic, simple:** a small set of logic pieces players can wire (trigger, timer, switch, door, light), like
  redstone or command blocks, built on the same graph runtime as the Work Bench but with a tiny palette.
- **Never in-game:** writing code, editing generators, shaders or plugins. That stays in SuperSim's Work Bench.

**How players get tools and abilities**

- Game masters create them in the Work Bench (Component, Ability and Tool Builders). Writing code or plugins exists
  only in the game master build.
- Players **obtain** them by sourcing raw materials and crafting, by gaining **experience** to unlock skills, or as
  rewards from **special missions and bosses** (§3.16).
- Players may also need to **meet criteria to equip or use** something they have (a level, title, role, stat, body
  type, or zone): a legendary sword may drop for anyone, but only a *Knight* of level 20 can wield it.

**Crafting weapons, items and abilities**

- **Recipes** are data the game master writes: inputs (materials, parts, money), output (a weapon, tool, building
  part, potion, or an **ability**), time, and an optional workstation (a forge, a shrine).
- **Requirements** gate who may craft or learn what: role, **title**, level, an ability already known, a zone, or a
  reputation with a mind (the blacksmith must like you). Example: only the *Smith* title can forge swords, only the
  *Druid* role can learn "talk to trees", and both need enough materials.
- **Abilities are craftable and learnable things** like items: an ability grants capabilities (§3.11 above) or body
  actions (dash, glide, transform) for as long as you have it.
- Crafted outputs go through the server and the ledger, so materials are always really spent.
- **Game masters craft nothing:** they already have everything, in unlimited quantity, within their scope.

**Raids and copies (Clash of Clans)** — PvP on bases can use instanced zones (§3.9): attackers fight a copy of a
base, defended by its minds and logic; the result changes ledgers and trophies, never the real base.

**Why this design**

- One implementation: the player build ships the same brush and tool plugins as the game master build; only grants
  and limits differ.
- Safe multiplayer: the server checks every command against policy, so a modified client can't build for free.
- Performance stays bounded because quotas cap what players can create, and generation uses the same budgets.

### 3.12 Age: things grow, wear and can be restored

Every entity can have an **age**: components, bodies, tools, buildings, trees, NPCs.

- **Age changes look and ability through curves.** Any tunable in a plugin schema can have an age curve: a wall
  gains moss and cracks; a tree grows then thins; a knife dulls; an NPC grows stronger and wiser, then slower. A
  curve can rise, fall, or rise then fall, so age can improve or decrease things.
- **Life stages** (young, prime, old…) let a generator switch shape at thresholds (a sapling becomes a tree), while
  in-between changes are smooth shader or parameter blends.
- **Ageing rate** is per entity and can be changed by zones, weather, care, magic or time manipulation (§3.14).
- **Changing age is an ability:** certain roles and game masters can age or rejuvenate one entity, a **group** of
  entities, or a whole **area**, by amount or rate. Capabilities like `time.age.entity`, `time.age.group`,
  `time.age.area`, with the usual limits and costs.
- **Restoring:** some components can have their age (or a part of it, like `sharpness` or `wear`) reversed by
  **restore actions** with factors: sharpening a knife needs a whetstone and skill; repairing a wall needs stone and
  a builder; a potion makes a creature younger. Restore actions are defined in the Work Bench like abilities.
- **Cheap by design:** age is computed lazily from birth time and the rate history, never ticked per frame. Visuals
  update through shader parameters; geometry rebuilds only at stage thresholds. (Legacy's time zones, groups and
  ageing are the starting point.)

### 3.13 Possession: the player's way into the world

Possession is an **ability**, and it's also how players enter and stay in the world.

- **Joining:** a new player arrives as a **spirit** and possesses an NPC (one offered by their role, chosen from
  available bodies, or assigned by the game master). The NPC's mind goes quiet but stays: it keeps its memories and
  may comment, resist or help (a personality setting).
- **Death:** when the body dies, the player returns to spirit form. Their own player memory (titles, skills,
  ledger, relationships as a player) survives; the body's items may drop.
- **Re-possessing** another body is a challenge, not a menu click: e.g. a spirit trial or a battle of wills against
  the target's mind, where the target's personality and strength set the resistance. Stronger or rarer bodies are
  harder to take. Cooldowns and zone rules apply. (Mechanism to be designed together.)
- **Rules:** roles limit which bodies can be possessed; players are never possessed by others unless a zone allows
  it (e.g. a special arena). Game masters can possess anything.
- Possession, forms and transformation (§3.4) share one model: a controller (player, mind or game master) attached
  to a body.

### 3.14 Time, space and physics manipulation (to be designed: "magic manipulations")

A family of world-manipulation powers that abilities, tools and game masters can use. To be discussed further;
the plan reserves the building blocks now so they don't need a rewrite later.

| Domain | Examples | Building block |
| --- | --- | --- |
| Time | Slow down, speed up, freeze, rewind an area or a target; age (§3.12) | **Time fields**: local time scale per entity / group / zone (legacy's time zones and rewind) |
| Physics | Push, pull, attract, repel, change gravity direction, levitate, vortex | **Force fields**: shapes (sphere, cone, box) with a force law, applied in the physics step |
| Space | Teleport, portals, blink, shrink / grow, fold space, swap places | **Space links**: portal pairs, teleports, scale changes, handled with the spatial index and networking |

- All three are server-authoritative in multiplayer and have costs, cooldowns and limits like any ability.
- Time fields must work with networking: a slowed zone runs its entities at a lower rate, and clients predict with
  the same scale.

### 3.15 Multiverse: places beyond one world

- **Hierarchy:** universe → world / planet → area / region → zone. Each level has its own settings (gravity, sky,
  time rate, physics rules, Look).
- **Travel** between them: roads and borders, portals, space travel (ships are tools / bodies from the Work Bench).
- **Alternate realities:** a world can have variants that share the same base and store only their differences
  (cheap, because strokes are the source of truth). Switching reality swaps the differences in, like Saros' world
  state. Players can explore a reality while others stay in the base one.
- **Servers follow places:** each world or busy area can run on its own server, so the multiverse scales out.
- The **Multiverse view** is one zoomable map of all of it, to create places, link them and jump in. Details to be
  discussed further.

### 3.16 Story Board (was Mission Designer)

One workspace for **anything that happens over time or on a cue**: missions and quests, story and dialogue arcs,
cutscenes, world events, **screen flows** (which screen shows when, and where each button leads), **automations** (when X happens, do Y) and **schedulers** (every day at dawn, every
10 minutes, on a date). All of them are boards: cards connected in a flow on the same graph runtime.

| Board kind | Starts on | Example |
| --- | --- | --- |
| Mission | a giver, a zone, a pick-up | "the drowned bell": talk → find → boss → reward |
| Story | a chapter, a player's progress | the bridge's memories unlock lines and scenes |
| Automation | an event (trigger) | when a wall reaches age 80 → crumble it a bit, tell its mind |
| Scheduler | time (in-game or real) | market opens at dawn; weekly boss on Saturday 20:00 |
| World event | conditions in the world | storm when 3 rivers flood; wolves when food is low |
| Screen flow | app start, a button, a game state | landing screen picked by params: new player → intro, returning → last place, game master → World Builder, beta tester → beta notes; menus → settings → back; death → spirit screen |

- Header favourites are card types: trigger, wait / timer, condition, branch, talk, go to, collect, fight, spawn,
  run command, show screen, reward, end. Right column: requires, rewards, limits, schedule, test run, versions.
- **Screen flows** use screens made in the Designer (HUD, menus, settings, shop, intro) as cards. Params can be
  anything the game knows: role, title, level, first visit or returning, region, device (phone / desktop),
  language, time, a beta flag, a mission's state. The player build's start screen is simply the screen-flow board
  marked as the landing flow in the meta-main, so changing it is a data update, not an app update.
- Automations and schedules run on the server for live games (locally in the GM build), through commands, so they
  pass policy and the ledger like everything else.

**Missions** (one kind of board):

- A mission is a **flow of steps**: objectives (go, find, talk, defeat, collect, craft, build, protect, escort,
  survive), with **triggers** and **conditions** (time, zone, role, title, items, a mind's opinion, world state),
  **branches**, and **rewards** (items, money, abilities, titles, reputation, unlocking zones or bodies).
- **Givers and actors are minded entities**: a bridge can give a quest; NPCs remember whether you helped them.
- **Scope:** solo, group, clan or world event; once, repeatable, or timed.
- **Dynamic missions:** templates that fill themselves from the world (a wolf pack near the village, a broken
  bridge, a low resource) so there's always something to do.
- **Bosses and special missions** are how rare tools and abilities are earned (§3.11).
- **Test instantly** in Player mode, with a debug overlay of the flow.
- Built on the same graph runtime as the Work Bench and Designer; the UI stays a simple flow of cards.

### 3.17 Publishing: from a game master's desk to the live game

Whatever a game master builds works **in their local copy** first. Reaching the live game goes through review.

**Roles**

- **Game master:** a god inside the game: can manipulate anything, anytime, within their scope (§3.9). Builds and
  tests features locally, and submits them.
- **Game god:** a small, trusted group who approve and distribute features to the live game. One person can be both
  a game master and a game god.

**Feature lifecycle**

| State | Who sees it | How it gets there |
| --- | --- | --- |
| **Local** | Only the author | Built in the game master build; works in their local world and local server |
| **Beta (in the beta queue)** | Any game master or game god who turns on the **beta flag** in their runtime | The author **publishes to beta**: it enters the beta queue |
| **Approved and distributed** | Everyone: live servers, every player build and game master build | A game god approves it; it becomes a normal feature |
| Rejected / withdrawn | The author | A game god rejects it with notes, or the author withdraws it |

**What a published feature is**

- A **versioned package** of the feature's config files, code and assets, with a manifest: what it adds or changes,
  its version, what it depends on, which plugins it needs, and who made it.
- The beta queue shows game gods a clear review: a **diff** of every file against the live version, automatic checks
  (schema validation, tests, the perf budget on a phone-class profile, size), and a one-click way to try it.
- **Approval rules** are tunable: e.g. a game god can't approve their own feature, or big changes need two approvals.

**Distribution**

- Approved packages are hosted by the hub and pulled by servers and clients. Data-only features (a new mind, a
  mission, a preset, a screen) hot-load into running games; features with code load on the next session or restart
  of that server, announced in-game.
- Every distribution is versioned and logged, so a game god can **roll back** to the previous version in one step.
- Player builds only ever receive approved features. Unapproved code never reaches players.
- Live, in-the-moment god powers (spawning a storm, ageing an area, granting a title) are actions, not features:
  they apply immediately within the game master's scope and go to the audit log, no queue.

### 3.18 Sound Studio: effects, ambience and music

Every sound in the world is made or arranged here, and saved as a config file like everything else.

| Area | What you make | How |
| --- | --- | --- |
| **Sound effects** | Footsteps, hits, magic, UI clicks, creature calls, building pops | Procedural synth recipes (sfxr-style generators, layers, envelopes, noise, pitch and filter sweeps) plus imported recordings; random variation so repeats never sound identical |
| **Effects chain** | Reverb, echo, EQ, filters, distortion, pitch | Per sound, per bus, or per place (a cave reverb zone) |
| **Ambience** | Wind, rain, forest, crowd, night insects | Layered beds that follow env (time of day, weather, zone, height) |
| **Music (BGM)** | Themes, loops, stingers | Stems and layers that fade in and out with game state (calm, danger, combat, world state, a mind's mood); a simple pattern sequencer for loops; transitions on the beat; imported tracks too |
| **Mixer** | Buses (music, effects, voice, ambience, UI) | Levels, ducking (music dips for dialogue), voice limits |

- **Hear it in context:** a test stage plays the sound on a component, in a zone, or during a fired event; spatial
  (3D) settings like distance and direction are previewed live.
- **Linking:** sounds attach to events by rules ("material = stone, action = place → stone pop"), and components,
  abilities, tools, minds, missions and Designer screens just name a sound id.
- **Files:** `*.sound.jsonc` recipes and `*.music.jsonc` arrangements; recordings as Opus / Ogg. Built-ins are read-only
  references with Make a copy.
- **Performance:** procedural sounds are rendered once into cached buffers, recordings are compressed, voices are
  limited per bus, and nothing loads until a world uses it. Runs on a phone.
- **From legacy:** the audio engine (buses, 3D emitters, voice limits, ambience, adaptive music) and the sfxr-style
  designer are ported as plugins. Open-source only; our own synth first.

### 3.19 Interactions, physics and destruction

Everything can be built, aged, damaged, destroyed, restored and interacted with: one event language (hit, blast,
noticed, used), damage stored on strokes (saves, ages, rebuilds), physics only for what moves (Rapier in a worker),
creatures that respond by utility scoring with simulation level of detail, and Rust for the numeric kernels while
rules stay in moddable files. Design: [interactions.md](interactions.md).

## 4. Plugin catalogue (first party)

Grouped by milestone. "From legacy" names the code we port or take ideas from.

| Plugin | Does | From legacy |
| --- | --- | --- |
| `render` | three.js renderer, camera, resize, frame stats | bridge/three.ts (trimmed) |
| `world` | endless ground, chunk streaming, origin rebasing | terrain, terrain-canopy |
| `gm` | game master: select, move/rotate/scale gizmo, spawn, delete, duplicate, possess, pause/step/speed | editor tools, time control |
| `files` | explicit save (confirm or save-as-copy), open, read-only built-ins with Make a copy | files/project-files, json-writer |
| `mesh` | primitives, extrude, edit verts/faces, low-poly simplify | mesh workspace, lowpoly/simplify (QEM) |
| `material` | standard, toon, gradient, vertex colour, pixel | three-shade, lowpoly/material |
| `physics` | Rapier bodies and colliders, queries (ray, overlap, sweep) | physics, combat queries |
| `player` | character controller, follow camera, input mapping | controller, dynamics (follow), input runtime |
| `bones` | skeletons, skinning, sockets | rig workspace, sockets |
| `ik` | two-bone, FABRIK, look-at, foot placement | step-gait, motion |
| `anim` | clips, blend spaces, state machine, second-order dynamics | animation, dynamics.ts, motion.ts |
| `npc` | behaviours (wander, follow, flee, graze), perception, flocking | gameplay/creature, flock |
| `sky` | sun clock, weather, fog | daylight.ts |
| `nature` | grass, trees, wind | nature, three-nature |
| `look` | post stack and Look presets: Tiny Glade cozy (default), pixel art, low-poly poster, high contrast | pixel.ts, three-pixel, look.ts |
| `gi` | bounced light: screen-space GI plus a probe grid (WebGPU) | new |
| `brush-*` | procedural brushes: wall, path, fence, house, river, forest (Tiny Glade style building) | new; ideas from adventure kit |
| `audio` | Web Audio engine: buses, 3D emitters, effects, ambience, adaptive music; Sound Studio view (§3.18) | audio/* |
| `script` | per-entity scripts with a small ctx API | ScriptSystem |
| `combat`, `projectiles`, `gameplay` | the reference-game kits | combat/*, projectiles/*, gameplay/* |
| `mcp` | expose commands and settings to AI agents | mcp/catalog |

## 5. Performance rules

- Windows: 60 fps on an integrated-GPU laptop for every milestone demo. Android: a steady 30 fps (60 where possible) on a mid-range phone at the Low/Medium tier. A frame-time HUD is always one key away.
- No allocation per frame in kernel or plugin systems (pools, typed arrays). A test counts allocations.
- Instancing by default for repeated meshes. Shared materials. Frustum and distance culling in `world`.
- Physics and heavy solvers can move to a worker later without changing the plugin API.
- Cold start into an empty world in under 1 s on the dev server. Bundle budget: shell + kernel + render < 250 KB
  gzipped (three.js is most of it).

## 6. Data and files: everything is a config file

**Anything and everything is driven by plain files** that you can open and edit in VS Code or any IDE, and the app
picks the change up live: components, variants and presets, abilities, tools, minds and personalities, missions and
stories, areas, worlds, planets and universes, roles, recipes and zone rules, HUDs, settings panels, charts, tables
and screens, Looks, and the app's own settings.

- **Readable formats.** Data files are JSONC (JSON with comments and trailing commas); behaviour is TypeScript or
  TSL in `.ts` files next to them. One asset per file, stable key order, small diffs: git-friendly.
- **Schemas for IDEs.** Every plugin schema is exported as a JSON Schema, and each file points at it with
  `$schema`, so VS Code gives autocomplete, hover docs and validation for free (legacy's `supersim.config.json` already
  works this way).
- **Live reload.** The app watches the project folder (Tauri file watcher; the hub in browser mode). Saving a file in
  the IDE updates the running world in place. A broken file shows a gentle, non-blocking error and keeps the last
  good version running.
- **Files are the truth, the app is an editor.** Every view edits these same files; there's no hidden database for
  authored content. (The live player database is the one exception, on the server, §3.9.)
- Same principles as legacy: files under `data/`, no autosave (explicit Save with confirm, or Save as copy),
  built-ins read-only with Make a copy, layout configurable.
- A world is one folder: `world.jsonc` (strokes and entities), `settings.jsonc` (plugin settings overrides), and a
  folder per asset kind (`components/`, `abilities/`, `tools/`, `minds/`, `missions/`, `screens/`, `places/`…).
  Generated geometry is never saved.
- v2 data lives in its own folder (see open questions), so legacy projects are never touched.

### 6.1 The meta-main file: one index for everything, with versions

A game is described by one small file, the **meta-main** (`main.meta.jsonc`). It links to every component, body,
ability, tool, mind, board (mission, story, automation, schedule), place, screen, sound, Look, role and plugin the game uses, and records the version of
each. The files themselves can live locally or in the cloud; the meta-main says where.

| Build | Meta-main |
| --- | --- |
| **Game master build** | **Picks** a meta-main: a local project, a cloud game, the live version, the beta version, or an older version. Can switch between them. |
| **Player build** | Ships **bundled** with the meta-main of the game it was made for. It only needs to **update the meta-main**; the rest follows. |

What it holds, per entry: id, kind, **version**, content hash, location (local path or cloud URL), dependencies, the
plugin and app version it needs, and the channel (live or beta). Plus the game's own version, minimum app version and
a game god signature for live releases.

How updating works:

1. The app checks the hub for a newer meta-main (small, signed).
2. It compares entries with what it has: only assets whose **hash changed** are downloaded, and only when needed
   (lazily, by area or by use). Unchanged assets come from the local cache.
3. Downloads are checked against the hash; the old meta-main stays until the new one is complete, so an update
   never leaves a half-updated game. Offline, the last complete version keeps working.

**Versioning, everywhere**

- Every component, entity definition and asset has its own **version tag**. Any change to its data or code (in the
  app or in an IDE) bumps the version when it's saved or published, with author, date and a short change note.
- Old versions are kept (in the cloud history and in git for local projects), so anything can be compared, rolled
  back or pinned.
- Placed things refer to assets by id; the meta-main decides which version that id means. A world can **pin** an
  asset to a specific version when needed.
- **Publishing** (§3.17) produces a new meta-main version: publish to beta writes the beta meta-main; approval by a
  game god promotes it to the live meta-main; rollback points live back to the previous meta-main.

**The signature tells us if we're on the same game**

- Each game has its own **game key** (a key pair created with the game; game gods hold the private part). The
  meta-main carries the public key's fingerprint and is signed with the private key.
- The game name alone proves nothing (anyone can copy it); the **key** is the game's identity. The **hash of the
  meta-main** is the exact version.
- When two apps meet (player joining a server, peers in P2P, a GM connecting to a hub) they exchange
  `game key fingerprint + meta-main version + hash` and check the signature:

| Result | Meaning | What happens |
| --- | --- | --- |
| Same key, same hash | Same game, same version | Join |
| Same key, different hash | Same game, different version | Update to the newer signed meta-main (or join if the versions are marked compatible), then join |
| Different key | Different game (or a fork) | Refuse; show "different game" |
| Bad / missing signature | Tampered or unpublished local work | Refuse on live servers; allowed only in local or private GM sessions |

- Copying a game to start a new one (a fork) creates a **new game key**, so it's a different game from then on.
- Beta meta-mains are signed too, so beta testers can only join beta sessions of the same game.

## 7. Milestones

Each one ends with a demo, a perf number, and a commit.

| # | Milestone | Done when |
| --- | --- | --- |
| M0 | Kernel and blank world | Empty endless ground, orbit / fly camera, plugin host loads `render` + `world` + `gm`, settings panel generated from a schema, frame stats. Kernel unit tests. Runs in Tauri on Windows and Android; Android WebGPU spike done. |
| M1 | Game master basics + `build` | Select, gizmo, undo/redo, Save / Open with confirm. `build` services: strokes, handles, spatial index, seeds, rebuild scheduler. |
| M2 | First glade | `terrain` (raise / lower), `road` (mud, cuts grass), `wall` (one stone variant) with live handles and edit animations. **Work Bench view v1**: a component on a test stage, its tunables, presets, Make a copy. |
| M3 | Components react | Neighbour events: path into wall → door, into fence → gate, on slope → stairs. `building`, `roof` (gable, hip, cone), `window` (with plaster damage and blending), `chimney`, more wall variants (brick, wood). Work Bench v2: generator code editor with hot reload. |
| M4 | Living glade | Tiny Glade default `look`, `sky` (time of day), `floral`, `ivy`, `tree`, `lamp`, `water` (pond), `life` (sheep, birds), `audio` feel sounds, **Sound Studio v1** (effects and ambience; music layers after). AO + probe lighting. |
| M5 | Bring it to life | **Player mode** in the World Builder: enter any entity, interact, forms and transformation. `physics`, behaviours in the Work Bench, `bones`, `ik`, `anim`. **Personality Studio v1**: `mind`, `mind.needs`, `mind.memory`, `mind.social`. |
| M6 | Reference kits | GI research track; `combat`, `projectiles`, `gameplay`; pixel and low-poly Looks; one small sample per reference game. |
| M7 | Players and multiplayer | **Player View**: accounts, roles and quotas, role → bodies, player database, zone brush and access rules. LAN / P2P co-op first, then one authoritative server; player build and game package export; live player list and multiple game masters; beta queue, game god approval, distribution and rollback. Sharded regions after M7. |
| M8 | Players build | Capabilities and policies; Creative / Survival / Adventure presets; build menu, server-checked commands, costs, build timers, builder NPCs; blueprints, crafting and simple logic pieces; base raids on instanced copies. |
| M9 | Deeper worlds | Age and restoring; possession as the join / death loop; Story Board; Work Bench Ability and Tool Builders. |
| M10 | Magic and the multiverse | Time, physics and space manipulation; Multiverse view: worlds, planets, travel, alternate realities. |

## 8. Legacy

- `apps/supersim` → `apps/supersimlegacy` (package `supersimlegacy`, still on port 1420, script `dev:simlegacy`).
- `apps/supergame` holds an older, separate game prototype (a small net protocol and store). With one app there is
  no new SuperGame; when building starts it is renamed `apps/supergamelegacy` and mined for ideas (its net protocol
  tests may be reusable).
- It keeps `packages/sim-engine` and its own data. It gets fixes only, no new features.

## 9. Open questions (need your call)

1. ~~Renderer~~: decided, three.js `WebGPURenderer` + TSL (§3.0).
2. **Data folder**: v2 in `data/sim/` (recommended) while legacy keeps `data/supersim/`, or move legacy data to
   `data/supersimlegacy/`?
3. ~~Desktop (Tauri)~~: decided, Tauri from day one with Rust for low-level work, browser stays first class (§3.0).
4. **Scripting**: plain JS/TS scripts per entity (recommended), visual graphs as a later plugin, or both from the start?
5. **AI (MCP)**: include `mcp` from M1 so agents can drive the game master tools (recommended), or later? The
   bottom-right AI assistant button (§3.5) is the in-app face of it.

## 10. Expansion scope (beyond M10)

Accepted into the vision. Not scheduled yet; each fits as one or more plugins without changing the core.

| Area | Ideas |
| --- | --- |
| Already flagged to design together | Magic manipulations in depth (§3.14), possession trials and battles (§3.13), multiverse travel and alternate realities (§3.15) |
| Ecology and living worlds | Seasons, weather systems that move, food chains, plants that spread, animals that breed and age, NPC villages that grow on their own |
| Economy and society | Markets and trading between players, shops run by minded NPCs, clans with territory, politics and reputation between factions |
| AI help | Build by asking ("a mossy castle on that hill") through the MCP tools; AI game master assistant that suggests missions and events; optional small models for NPC dialogue |
| Sharing and creators | A shared library of components, abilities, tools, minds, missions and blueprints, with game master approval and read-only built-ins |
| Story and media | Replays and time-lapses of a world's history, a photo mode, spectating and streaming, a world chronicle written from minds' stories |
| More ways to play | Single-player offline worlds, gamepad and controller-first play, VR / XR later on WebXR, more platforms (iOS, macOS, Linux) |
| Social | Voice and text chat by proximity, emotes through body language, guild halls |
| Scale | Procedural planets and universes, streaming huge worlds, many shards per world, cloud saves through the hub |
| Care | Accessibility (colour-blind palettes, one-handed and touch controls, readable text sizes), localisation, parental and moderation tools |
