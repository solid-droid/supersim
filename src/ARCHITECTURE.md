# SuperSim src Architecture (Phase 1)

## Module boundaries

- `app/`: app bootstrap, providers, global layout and styles.
- `core/`: framework-agnostic runtime primitives (events, scheduler, result types).
- `features/`: vertical feature slices that compose app + core capabilities.
- `shared/`: reusable UI/components, hooks, constants, and helper utilities.

## Dependency direction

Allowed direction:

`features` -> `core` and `shared`  
`app` -> `features`, `core`, and `shared`

Avoid:

- `core` depending on `app` or `features`
- cross-feature imports unless moved to `shared`

## Current vertical slice (Phase 4)

- `features/world-builder/world-builder-scene` owns the minimal world scene composition.
- `features/simulation/render-foundation` owns runtime bootstrapping and frame scheduling.
- The current world-builder slice intentionally excludes tools, workspace chrome, and buttons.

## World-builder layout engine (Phase 5 start)

- `features/world-builder/layout/layout.tsx`: config-driven bar layout and interaction callbacks.
- `features/world-builder/layout/config.json`: top-bar/right-bar geometry, slots, and button metadata.
- `features/world-builder/world-builder-overlay`: entry point that mounts the layout engine.

### World-builder desktop layout contract

- Top bar: tools/brushes.
- Right bar: settings for the selected tool.
- Hammer button stays visible and toggles all other tools/settings.
- On smaller screens, bar positions are controlled by layout config + responsive CSS.
