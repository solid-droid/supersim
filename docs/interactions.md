# Interactions, physics and destruction (design, 2026-10-30)

Everything in a world can be built, aged, damaged, destroyed, restored and interacted with: a player chasing an
animal makes it flee, freeze or fight back; a building takes a blast from wherever it came from and breaks around
that point; a wall crumbles over the years and can be repaired. This doc sets the provisions now, so features land
later without reworking the engine. Budgets are in [performance.md](performance.md).

## 1. One event language for everything that happens to things

Every interaction is an event with the same shape, sent through the kernel's event bus (already allocation-free,
plan §3.1):

| Event | Fields | Sent by |
| --- | --- | --- |
| `Hit` | target, point, direction, force, kind (blunt, cut, fire, blast, magic), source | weapons, falling debris, abilities, explosions |
| `Blast` | centre, radius, force, kind, source | explosions, spells; becomes `Hit`s on what it reaches |
| `Noticed` | who, what, how (seen, heard, smelled, hit), where | perception (mind / life) |
| `Touched` / `Used` | who, what, where | players and NPCs interacting |

Reactions are data and behaviours, never hard-coded: a brush says what its pieces are made of (`material`), a
material says how it reacts (stone chips and crumbles, wood splinters and burns, plants bend and regrow), and
behaviours (Work Bench graphs, minds) decide what creatures do. A modder adds a reaction as a file, like a brush.

## 2. Damage that saves, ages and rebuilds

Built things are strokes that generate pieces (plan §3.1.1). Damage is stored on the **stroke**, not on the
pieces, so it saves with the world, syncs over the network as one small change, and survives rebuilds:

- `damage`: per piece key, how damaged it is (0..1); `gone`: piece keys knocked out.
- The generator gets them like any other param: a damaged stone is chipped, a gone stone leaves a gap, and the
  pieces above a gap can fall (they become debris, see below). A wall with a hole is still the same wall.
- Ageing (the `age` plugin) writes the same fields slowly; restoring clears them. One mechanism for weather, time,
  battles and repairs.
- A blast at a point damages pieces by distance and direction from that point, so a building breaks where it
  was hit and the rest stands.

## 3. Physics: only what's moving

Rapier (Rust, compiled to WebAssembly) in a web worker, stepped at a fixed rate (30 Hz phones, 60 Hz desktop)
with interpolation for drawing.

- **Nothing is a physics body until it has to be.** Built pieces are static and answered by the spatial index;
  colliders are made on demand around active things (players, thrown items, debris, animals near a player) and
  dropped when they sleep. A village of 10,000 pieces costs nothing until something hits it.
- **Debris** from destruction is transient: a capped pool of bodies (budget per tier) that settle, fade and turn
  into cheap static rubble pieces on the stroke (so the rubble saves and can be cleared or rebuilt).
- **Queries** (ray, overlap, sweep) go through one `physics` service; combat, abilities, cameras and minds use it.
- **Force fields** for magic (plan §3.14) are the same service: shapes with a force law applied in the step.
- The **server** runs the same physics for anything that matters (hits, loot, players); clients predict and are
  corrected. Debris and leaves are client-only effects.

## 4. Creatures that respond

Animals and NPCs choose what to do with utility scoring (needs, fear, temperament from the Personality Studio):
a sheep chased by a player flees toward the herd, a ram may turn and charge, a wolf circles. Inputs are `Noticed`
and `Hit` events; outputs are steering targets and animations.

- **Simulation level of detail:** creatures near a player think every frame; farther ones a few times a second;
  far ones only on events. Their cost scales with what's watched, not with how many exist.
- Steering and pathfinding for crowds are a hot path (see §6).

## 5. Effects

Dust, splinters, sparks, fire and smoke are a GPU particle system (compute shaders, TSL) driven by the same events
(`PiecesBuilt`, `Hit`, `Blast`). Budgets per tier cap live particles; phones get fewer, shorter ones.

## 6. Where Rust fits (the "logic layer in Rust" question)

Not a bad idea, scoped to the right parts:

- **In Rust (WebAssembly in a worker in the browser, native on the server and in Tauri):** numeric kernels that run
  every frame over lots of data. Physics (Rapier), pathfinding and crowd steering, the spatial index and overlap
  queries, destruction maths (which pieces a blast reaches, which fall), the wall stone generator (already there:
  `accelerator("wall.stones")`). They share `crates/supersim/sim-native`, and talk to TypeScript through typed
  arrays and shared buffers, never JSON.
- **In TypeScript:** game rules, reactions, behaviours, brushes. These are what game masters and modders change;
  keeping them in plain files keeps the engine moddable, hot-reloadable and the same on client and server.
- **Rule of thumb (plan §3.0):** write it in TypeScript first, measure, and move the measured hot loop to Rust with
  the same interface. A TypeScript fallback stays where the browser lacks something.

A whole game-logic layer in Rust would slow down modding and iteration and split the code between two languages
for every feature, for speed we only need in a few kernels. So the kernels go to Rust; the logic stays in files.

## 7. Provisions now (so these land without rework)

- Events above are added to the kernel's event list as the features arrive; plugins already talk only through
  events and services.
- Brushes already carry `material`; stroke params are open (`damage` and `gone` slot in as params).
- The `jobs` system and workers exist for moving physics and kernels off the main thread.
- Budgets and tests: every new system gets a budget row in performance.md and a `*.budget.test.ts`.
