# Environment and Weather System Plan

## Goal

Add a data-driven environment system for effects such as daylight, lighting, fog and wind. Environment tools must be discovered from authored catalog data rather than registered one by one in application code. The system should work for both editor-authored settings and temporary gameplay changes.

The initial visual behavior is **whole-view**: the environment at the camera location determines the sky, lighting, fog and wind response for the rendered view. The data and state model must nevertheless support bounded areas, smooth edges, overlapping effects and future component-attached effects such as localized rain. Do not implement localized precipitation or component attachment in the first version.

## Requirements and decisions

- Keep environment effects separate from brushes. Brushes author geometry and terrain; environment tools author environmental conditions.
- Keep effect files under `public/environment/`, with a catalog that declares entries and their source files.
- Adding a valid catalog entry must make its effect available without adding a matching switch, import, or registration call to the scene or layout.
- Use the catalog/profile as the source of truth for labels, icons, controls, defaults, ranges and effect data.
- Support whole-world effects and bounded area effects.
- Blend area boundaries smoothly to avoid abrupt lighting or fog changes.
- Combine overlapping effects. The combination rule is property-specific and deterministic; a single generic “last area wins” rule is not acceptable.
- Allow gameplay code to set or transition environment values at runtime without editing the authored catalog or rebuilding the scene.
- Preserve authored values separately from temporary runtime overrides so gameplay can restore or replace them.
- Keep an extension point for effects attached to a component, while deferring their implementation.
- Reuse existing tool selection, settings, history and stroke/point editing patterns when they fit; do not change unrelated world-builder behavior.

## Architecture

### 1. Environment catalog and effect contracts

Create a catalog in `public/environment/` and define the minimum profile contract for an effect:

- Stable effect identifier, label, icon and group.
- Declared source files and runtime entry module.
- Tunables with types, defaults, bounds, units, labels and descriptions.
- Coverage mode and its authored parameters.
- An implementation that evaluates or contributes the effect at a world position.
- Optional transition metadata where a value needs time-based interpolation.

The first catalog entries should cover the current environment capabilities: daylight/sky, lighting and fog, and wind. Keep the profile general enough for later rain, clouds, lightning and component-following effects, but do not add nonfunctional placeholders to the catalog.

Use the collection's declared paths and files to load entries. Validate catalog/profile data and show explicit load errors in the collection UI. Invalid entries must not silently become active tools.

### 2. Environment areas and state resolution

Represent an environment contribution with:

- Its effect identity and enabled state.
- Its coverage: world-wide or a bounded area.
- A stable priority/order only for deterministic tie-breaking, not as the overlap rule.
- Its authored values and any runtime override/transition.
- Its boundary blend parameters.

Resolve the environment at a world position from all applicable contributions. For bounded areas, calculate a smooth coverage weight from the interior to the boundary. Define and test combination per property:

- **Wind:** convert speed and direction to vectors, weight and sum contributions, then derive the resolved direction and speed. Define a safe result for near-zero combined vectors.
- **Fog:** blend color and density/range contributions by coverage weight; clamp values to declared ranges.
- **Lighting:** blend continuous intensities and colors; use a documented circular/normalized rule for directions such as sun azimuth rather than linearly blending wrapped degrees.
- **Discrete modes:** use the strongest weighted contribution, with stable priority and identifier tie-breakers for equal weights.
- **Time/daylight:** preserve the sky clock and allow environment contributions to affect its declared settings without creating multiple conflicting clocks.

When no area contribution applies, use the world-wide/default environment. Resolution must be deterministic and independent of catalog iteration order.

### 3. Runtime and gameplay API

Provide a typed environment service/API that can:

- Query the resolved values at a world position.
- Set, clear or transition a runtime override by effect/instance identifier.
- Change an area’s values or enable state during gameplay.
- Restore authored values after a temporary override ends.

Runtime changes should flow through the same resolver used by authored settings. They must not require direct mutation of renderer objects from gameplay code. Define transition duration/easing behavior explicitly, handle interrupted transitions, and ensure invalid values produce a surfaced error rather than a silent fallback.

### 4. Rendering integration and legacy parity

Adapt the existing rendering foundation to consume resolved environment state:

- Port the legacy day/night sun path, palette ramps, stars and night level from `src_old/plugins/sky/daylight.ts`.
- Port world lighting, fog and sky override behavior from `src_old/plugins/world/plugin.ts`.
- Preserve sensible startup defaults and the current world-builder presentation.
- Update sky/light/fog values only when the resolved state changes enough to matter; avoid unnecessary per-frame allocations and shader/material rebuilds.
- Add wind speed and direction to the existing sway behavior. Keep the inexpensive shader-driven sway path from `src_old/plugins/render/shapes.ts` where practical; define how authored per-piece sway and environment wind strength combine.
- For this first version, select the environment at the camera position and apply it to the whole rendered view. Crossing an area boundary should interpolate smoothly.

Localized rain, cloud volumes, lightning, per-object weather response and effects that follow components are future work.

### 5. Environment tool UX

Expose catalog-loaded environment effects as tools through the existing collection workflow:

- Tool appearance and tunable controls come from catalog profiles.
- Global effects can be configured without drawing a region.
- Area effects use an editable area outline and controls for their environment values and boundary blend.
- Selecting an area supports Inspect/edit behavior consistent with existing world-builder strokes.
- Changes to authored settings and areas participate in the existing undo/redo/history system.
- Keep brush tools and their history behavior unchanged.

Do not assume all environment effects use the same shape. Coverage metadata should determine whether an effect is global, area-based, or reserved for a future attached mode.

## Phases

### Phase 0 — Stabilize current brush work

The brush-runtime refactor was interrupted while implementation was in progress. Before environment implementation:

- Resolve the current TypeScript errors introduced by the partial refactor.
- Verify that the pre-existing world-builder behavior still works.
- Complete and test any brush changes that are retained, or explicitly revert only those task-specific partial changes if they cannot be completed safely. Preserve all unrelated worktree edits.
- Keep environment work isolated from brush-runtime fixes.

**Exit criteria:** type-check, focused world-builder tests and production build pass; existing brush behavior is verified.

### Phase 1 — Contracts and catalog loading

- Define typed environment catalog/profile and effect contracts.
- Implement catalog loading, validation, module resolution and user-visible failures.
- Add initial daylight/lighting/fog and wind entries.
- Verify that a new valid catalog effect is exposed without changing a hard-coded registry.

**Exit criteria:** unit tests cover valid/invalid catalog data, module loading, defaults and automatic discovery.

### Phase 2 — State, coverage and overlap resolution

- Implement world-wide and bounded-area contributions.
- Add smooth boundary weights and the documented per-property overlap rules.
- Add deterministic resolution and authored/runtime value separation.
- Provide the typed runtime query/update/transition API.

**Exit criteria:** tests cover world defaults, area interior/exterior/edge behavior, overlaps, stable tie-breaking, transitions, interrupted transitions and restore semantics.

### Phase 3 — Rendering and legacy parity

- Adapt the sky and world lighting/fog behavior to environment state.
- Port daylight palette, sun path, stars and night response.
- Apply wind speed/direction to sway.
- Update the environment from the camera location with smooth area transitions.

**Exit criteria:** focused tests cover daylight calculations and resolver-to-render state; browser checks confirm day, dusk, night, fog and wind behavior without visual discontinuities at area boundaries.

### Phase 4 — Tooling and editing

- Expose catalog entries through the collection/tool UI.
- Implement global settings and editable area coverage based on profile metadata.
- Wire settings, selection and edits to history/undo/redo.
- Confirm brushes remain independent.

**Exit criteria:** browser checks cover adding/editing/selecting/removing areas, changing values, undo/redo and automatic catalog tool discovery.

### Phase 5 — End-to-end validation

- Run focused tests, TypeScript checking, and production build.
- Test both development and production catalog/module loading.
- Exercise gameplay API changes while the scene is running.
- Test at least two overlapping areas and a camera transition across an area boundary.
- Confirm failure messages for unavailable or invalid catalog entries.

**Exit criteria:** acceptance tests pass and known limitations are documented before claiming parity.

## Testing strategy

- Unit tests for profile parsing, schema validation and catalog discovery.
- Pure tests for coverage weights, overlap combination, deterministic resolution and transition behavior.
- Tests for runtime override precedence, interruption and restoration.
- Daylight regression tests based on the legacy `daylight.test.ts`.
- Renderer integration tests or browser checks for sky, fog, lighting and wind.
- Tool/history tests for global and area editing, including undo/redo.
- Production build test to catch development-only dynamic-loading behavior.
- Regression tests for brush loading and existing world-builder operations before and after the environment integration.

## Out of scope for the first implementation

- Rain/snow particle simulation, cloud volumes, lightning and wet-surface rendering.
- Weather localized visually inside the camera frustum; the initial view is global according to the camera's resolved location.
- Environment effects attached to moving components.
- A full forecast, season or climate simulation.
- Changes to brush algorithms or unrelated world-builder UX.

## Legacy references

- Daylight path, palettes, stars and time-of-day behavior: `src_old/plugins/sky/daylight.ts` and `src_old/plugins/sky/plugin.tsx`.
- World defaults, lighting/fog override and camera-following light/shadow setup: `src_old/plugins/world/plugin.ts`.
- Shader-based per-piece sway: `src_old/plugins/render/shapes.ts`.
- Existing collection and tool patterns: `src/features/world-builder/layout/layout.tsx` and `src/features/world-builder/components/CollectionView/`.
