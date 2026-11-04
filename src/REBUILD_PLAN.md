# SuperSim src Rebuild Plan

Goal: rebuild `src` from scratch in small, verifiable steps while using `src_old` as reference only.

## Principles

1. Keep each step minimal and working.
2. Add one subsystem at a time.
3. Validate with `npm run typecheck` (and tests when added) after each step.
4. Prefer copying ideas, not complexity, from `src_old`.

## Phases

- [x] Phase 0 — Baseline app shell
  - Minimal React + Vite app entry (`main.tsx`, `App.tsx`, `app.css`)
  - No workspace UI, tools, or buttons
- [x] Phase 1 — App structure
  - Define new folder layout in `src` (core, app, features, shared)
  - Add architecture notes for module boundaries
- [x] Phase 2 — Core runtime
  - Reintroduce only essential runtime primitives from `src_old/core`
  - Add unit tests for the selected primitives
- [x] Phase 3 — Rendering foundation
  - Add rendering bootstrapping with no editor/workspace chrome
  - Keep API surface small and typed
- [x] Phase 4 — First feature slice
  - Pick one thin vertical feature and ship end-to-end
  - Add tests and docs
- [ ] Phase 5+ — Incremental feature migration
  - Migrate features from `src_old` one by one in priority order
  - Remove temporary adapters as native replacements land

## Candidate migration order

1. `core`
2. `schema`
3. `engine`
4. `ui` primitives
5. plugins (highest value first)

## Notes

- Treat `src_old` as a reference archive.
- Avoid bulk porting; isolate and rewrite intentionally.
- Phase 2 primitives currently reintroduced:
  - `core/result` (typed `Result`, `ok`, `err`)
  - `core/events` (named event bus with pooled channel readers)
  - `core/scheduler` (phase-based frame scheduler)
- Phase 3 foundation currently added:
  - `app/bootstrap/frame-loop` (typed animation frame loop with delta clamp)
  - `features/simulation/render-foundation` (canvas bootstrapping + scheduler-driven render pass)
- Phase 4 first feature slice:
  - `features/world-builder/world-builder-scene` (basic 3D world: camera, ground, grid, lights)
  - No tools, workspace UI, or buttons yet
  - `features/world-builder/world-builder-config.test` validates slice config defaults
- Phase 5 incremental UI primitives started:
  - Config-driven `features/world-builder/layout/layout.tsx` for bars, slots, and callbacks
  - Layout/config centralized in `features/world-builder/layout/config.json`
  - Desktop layout: top tools bar, right tool-settings bar, and hammer toggle for hide/show
