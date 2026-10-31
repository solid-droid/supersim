# SuperSim v2 — build progress

Where the build stands against [implementation.md](implementation.md). Every step marked done has tests, passed `bun run check:sim` (typecheck + Biome + all SuperSim tests), was checked in the browser where it shows on screen, and is its own commit on `build/superqvrn-v0`.

## How to try it

1. Restart your dev server (`bun run dev:sim`, port 1470): it needs restarting to pick up the many new plugin packages.
2. Open the app. The hammer (top right) shows the build tools; the right column has the panels (Build, Work Bench, Code families, Behaviours, Personality Studio, Talk, Sky, Sound Studio, Rules, Places, Agents, Assistant…).
3. A quick tour: draw a **Raise ground** hill, a **Mud road** over it, a **Stone wall** across the road (it opens), a **Building** footprint near the road (its door faces the road), **Trees**, **Flowers**, a **Pond** (the road lays stepping stones), **Animals**, **Lamp posts**. Then **Sky → dusk/night**, press **Play** and walk (WASD, Space; F swings, G throws), tap a sheep to become it.
4. Region server: `bun apps/supersim/src/builds/server.ts --port 7780` (WebSocket; any free port).
5. Rebuild the WASM wall generator after changing `crates/supersim/sim-native`: `bun run sim:wasm`.

## Status by step

| Phase | Done | Deferred / not started |
| --- | --- | --- |
| −1 Groundwork | sim-native crate (WASM build), Tauri desktop shell (`bun app_dev:sim`, picks the graphics chip) | Android (`bun android_dev:sim` needs `tauri android init` first), spikes |
| 0 Kernel | P0.1–P0.16 | — |
| 1 GM basics + build | P1.1–P1.10 | — |
| 2 First glade | P2.1–P2.8 | — |
| 3 Components react | P3.1–P3.9 | — |
| 4 Living glade | P4.1, P4.3–P4.9 | **P4.2** irradiance probes (needs a WebGPU compute pass; the hemisphere fallback stands) |
| 5 Bring it to life | P5.1, P5.2*, P5.3, P5.4, P5.6–P5.9 | **P5.5** bones/IK/anim (needs skinned meshes from the asset pipeline) |
| 6 Reference kits | P6.1, P6.2, P6.3 | P6.4 gameplay kit, P6.5 GI research report, P6.6 sample projects |
| 7 Multiplayer | P7.1–P7.11 (* below) | Installers for Windows/Android (need Tauri), the 50-client load test |
| 8 Players build | P8.1, P8.2 | P8.3 build menu + costs, P8.4 construction sites, P8.5 crafting, P8.6 blueprints, P8.7 logic pieces, P8.8 raids |
| 9 Deeper worlds | P9.1* | P9.2 possession loop, P9.3 Story Board, P9.4 abilities, P9.5 tools, P9.6 Designer, P9.7 Sound Studio v2, P9.8 Assistant v2 |
| 10 Multiverse | P10.1, P10.2 | P10.3 travel between servers, P10.4 alternate realities, P10.5 multiverse view, P10.6 design sessions (with you) |

\* Partial or different from the plan:

- **P5.2 physics** is a small custom character controller (ground, steps, rotated-box walls), not Rapier: enough to walk on terrain and collide with walls without a 2 MB WASM dependency. Rapier is still the plan for ragdolls and vehicles.
- **P3.8** transpiles code families with **sucrase** (small, MIT) instead of esbuild-wasm (~10 MB).
- **P7.3** hosts a world over WebSocket and was checked with a real socket; the 50-simulated-clients load test isn't written yet. **P7.4** reconciles the controlled body (snaps past 0.5 m drift); interpolating other players isn't done.
- **P7.1/P7.6** live in the hub (crates/supersim/sim-hub-ext, `simhub.*` commands): accounts (argon2), ed25519 session tokens, roles, timed grants, titles, bans, items, an append-only ledger, progress, opt-in play style, export/delete, audit log with revert. **Rebuild and restart the hub** to get them. A region server started with `--port` checks tokens with the hub's public key when a hub runs (guests otherwise) and gives logged-in players their hub roles.
- **P7.7** Player View (Players option): needs the rebuilt hub; the live online list waits for the GM app to join a region server.
- **P7.8** zones: the zone brush (area tool) with types as presets and rules as tunables; players are stopped at the edge with a gentle message. Level, party, latency and region come from `zones.setVisitor`; nothing fills them from a server yet, and the server doesn't re-check entry.
- **P7.9** soft locks (presence selections) and per-actor undo work on the server and in tests; the GM app doesn't join a region server yet, so others' cursors aren't drawn.
- **P7.10/P7.10b**: the Publish panel makes a game key (its private half stays on this device; the hub keeping it encrypted is later), publishes the project to beta, approves (whoever holds the key is the game god), rejects and rolls back. Joining compares `{gameKey, version, metaHash}`: an older release is told to update, a fork or another game is refused, an unsigned copy plays only locally. Cloud asset sources and the review diff/perf checks aren't built.
- **P7.5** P2P: WebRTC data channels with the hub relaying offers/answers/ICE (`simhub.signal`, rebuild the hub). Tested with a fake WebRTC (Node has none); there's no "host a game / join" button in the app yet.
- **P7.11**: `bun run --cwd apps/supersim export:game --project data/sim/<name>` builds the player app with the signed live release under game/ and fails if builder code slipped into the bundle (`check:player`); `serve:game` tries it. The exported game is read-only; updating it from the hub isn't wired. Installers wait for Tauri.
- **P9.1** ages strokes (walls, houses, fences, trees); the "knife dulls" part waits for tools (P9.5).
- **P1.10** assistant: the hub currently has only its offline heuristic model, so real answers need a local model in the hub, Ollama, or your own Claude key.

## Plugins added (packages/supersim/plugins)

build, brushes (loader), publish, terrain, wall, zones, players, window, props, ground (grass), water, sky, look, audio (replaced feel), life, player, graph, mind, combat, net, policy, age, fields, mcp, assistant, workbench — plus the earlier render, world, camera, gm, files.

## Brushes are files

Every brush is `brush.jsonc` + `brush.ts` (docs/supersim/brushes.md): built-ins in packages/supersim/brushes (read-only), the project's own in data/sim/<project>/brushes, live-reloaded when edited in VS Code, copied from the Brushes panel. The building and nature plugins are gone; terrain brushes carry their own ground maths.

## Changes asked for along the way

- The Designer workspace is gone (dropped for now; marked in the plan).
- Window and door fillers and the Work Bench's code are brush files too; the Work Bench edits brush files with a live preview and writes them only on save.

## Shell additions

- Sound button after Player mode: mute and a volume slider.
- The pinned palette option colours and sizes what is inspected (shapes, strokes) or what the picked tool places next. World look is in the global Settings view.

## Known rough edges

- Building grid lines show through water and stay bright at night.
- Grass grows through walls and buildings (it avoids roads and water only).
- Gizmo drags and hub live reload were never exercised with real input / real file edits here.
- Hidden-pane browser screenshots were sometimes stale; checks relied on data read from the running app.
