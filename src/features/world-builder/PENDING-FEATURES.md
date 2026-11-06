# World Builder Pending Features

## Port parity with `src_old`

- [x] Editable stroke records, mesh-to-stroke Inspect selection (without an Inspect popover), and draggable point handles.
- [x] Legacy 14px handle reach, 0.5m grid snapping, 0.75m point joining, Alt bypass, shape minimums, and Escape/pointer-cancel handling.
- [x] Shared stroke/settings history: compact step grid, undo/redo, and jumping to any retained step. A point drag creates one step; changing the past discards its redo branch.
- [x] Selected-stroke settings edits and independent next-stroke settings, retained when a settings popover closes.
- [x] Replay authored terrain height operations and rebuild generated brush pieces after stroke, point, or parameter changes.
- [ ] Full terrain pipeline parity (path/water masks are replayed; cell-based terrain cache and incremental invalidation remain).
- [ ] Full build/drawing parity (preset editing, transform settings, and budgeted/incremental rebuilds).
- [ ] Brush output parity for non-ground brushes (public generators, window/door fillers, pond surfaces, and basic animal movement are connected; full animal behavior and terrain ecosystem parity remain).
- [ ] World lighting parity extras:
  - [ ] time-of-day sky dome + stars + day/night transitions
  - [ ] world lighting override service parity
- [ ] Post-processing parity (`look` plugin equivalent: AA modes, AO, bloom, grading styles).
- [ ] Render performance parity:
  - [x] basic status footer with renderer backend and measured FPS
  - [ ] dynamic resolution adaptation
  - [ ] backend/adaptor diagnostics
  - [ ] draw-call / triangle / GPU timing counters
- [ ] Origin rebasing parity for very large worlds (camera/world origin move thresholds and precision behavior).
- [ ] Ground ecosystem parity (grass/scatter driven by terrain + path/water masks).

## UX + config-driven polish

- [ ] Move all brush popover visual settings (compact mode spacing, control sizes) into config-driven tokens.
- [ ] Add per-field validation + inline error hints in script/form sync.
- [ ] Add "Apply & Close" / "Reset to defaults" actions for script mode.
- [ ] Persist active tool tunables across application reloads (values already survive closing a popover or switching tools).

## Verification and quality

- [ ] Add focused tests for:
  - [ ] scene-state bridge (layout → runtime)
  - [x] brush JSONC parser and catalog loading
  - [ ] brush tunable mapping
  - [x] terrain height-operation replay (raise and flatten)
  - [x] stroke history undo/redo/jumps, point edits, cancellations, and shape minimums
  - [x] handle hit reach, grid snapping, and Alt bypass
  - [x] terrain smoothing and path/water masks
  - [x] brush crossings and closed-area edges
  - [ ] camera input behavior parity
- [ ] Add benchmark smoke test for frame-time stability under sustained brush interaction.
