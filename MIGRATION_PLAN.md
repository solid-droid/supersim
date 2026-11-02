# SuperSim Standalone Repository - Migration & Redesign Plan

## 1. Executive Summary

This plan details the migration of **SuperSim** from the `superqvrn` monorepo (`C:\Files\Projects\SuperApps\supermod\superqvrn`) into a clean, standalone Tauri + TypeScript/Rust repository (`C:\Files\Projects\SuperApps\supermod\supersim`).

The monorepo contains multiple unrelated apps (`superhoop`, `supernote`, `superkrypt`, `supergame`, `supersimlegacy`) and their respective backend engines (`hoop-core`, `note-core`, `krypt-core`, `game-core`). All non-SuperSim applications, crates, docs, and assets are stripped out. The directory layout is redesigned to eliminate legacy multi-app nesting and provide a streamlined root Tauri app with modular packages and backend crates.

---

## 2. Redesigned Folder Architecture

```
supersim/
├── .cargo/
│   └── config.toml                  # Cargo configuration (TLS check-revoke bypass)
├── src-tauri/                       # Desktop shell (Tauri 2)
│   ├── Cargo.toml                   # Tauri binary crate
│   ├── build.rs                     # Windows DirectX linker entry configuration
│   ├── capabilities/                # Tauri permission capabilities
│   ├── icons/                       # Application icons (ICO, ICNS, PNG)
│   └── src/
│       ├── main.rs                  # Native entry point
│       ├── lib.rs                   # Tauri setup & hub launcher
│       └── graphics.rs              # Dedicated GPU adapter selector (DXGI)
├── src/                             # SuperSim frontend web application (React 19 + Three.js)
│   ├── main.tsx                     # React client entry
│   ├── app.tsx                      # Root application layout
│   ├── app.css                      # Global styles
│   ├── boot.ts                      # Runtime boot orchestrator
│   ├── host.ts                      # Hub connection host
│   ├── project.ts                   # File/Project manager
│   ├── embedded.ts                  # Embedded mode bridge
│   ├── bench.ts                     # Simulation benchmarks
│   ├── agent-bridge.ts              # Agent bridge
│   ├── vite-env.d.ts                # TypeScript Vite declarations
│   ├── platform/                    # Host & platform detection
│   └── shell/                       # UI Shell, App Bar, Tauri window bindings
├── scripts/                         # Build, export, and game-server utilities
│   ├── check-player-bundle.ts
│   ├── export-game.ts
│   └── serve-game.ts
├── packages/                        # Internal TypeScript / JavaScript packages
│   ├── client/                      # @sim/client (Shared bus, transport, and hub client)
│   ├── tokens/                      # @sim/tokens (Design system tokens & theme)
│   ├── core/                        # @sim/core (ECS, commands, simulation kernel)
│   ├── schema/                      # @sim/schema (Data models & JSON schemas)
│   ├── ui/                          # @sim/ui (Design components for SuperSim)
│   ├── brush-kit/                   # @sim/brush-kit (Brush primitives & tools)
│   ├── brushes/                     # @sim/brushes (World building brush implementations)
│   ├── testkit/                     # @sim/testkit (Simulation testing harness)
│   └── plugins/                     # 30 Modular SuperSim runtime plugins
│       ├── age/                     # @sim/plugin-age
│       ├── assistant/               # @sim/plugin-assistant
│       ├── audio/                   # @sim/plugin-audio
│       ├── brushes/                 # @sim/plugin-brushes
│       ├── build/                   # @sim/plugin-build
│       ├── camera/                  # @sim/plugin-camera
│       ├── combat/                  # @sim/plugin-combat
│       ├── fields/                  # @sim/plugin-fields
│       ├── files/                   # @sim/plugin-files
│       ├── gm/                      # @sim/plugin-gm
│       ├── graph/                   # @sim/plugin-graph
│       ├── ground/                  # @sim/plugin-ground
│       ├── life/                    # @sim/plugin-life
│       ├── look/                    # @sim/plugin-look
│       ├── mcp/                     # @sim/plugin-mcp
│       ├── mind/                    # @sim/plugin-mind
│       ├── net/                     # @sim/plugin-net
│       ├── player/                  # @sim/plugin-player
│       ├── players/                 # @sim/plugin-players
│       ├── policy/                  # @sim/plugin-policy
│       ├── props/                   # @sim/plugin-props
│       ├── publish/                 # @sim/plugin-publish
│       ├── render/                  # @sim/plugin-render
│       ├── sky/                     # @sim/plugin-sky
│       ├── terrain/                 # @sim/plugin-terrain
│       ├── wall/                    # @sim/plugin-wall
│       ├── water/                   # @sim/plugin-water
│       ├── workbench/               # @sim/plugin-workbench
│       ├── world/                   # @sim/plugin-world
│       └── zones/                   # @sim/plugin-zones
├── crates/                          # Rust workspace crates (5 lean crates)
│   ├── sim-hub/                     # Dedicated SuperSim Hub (accounts, sessions & player database)
│   ├── sim-native/                  # Procedural mesh generators (WASM & native)
│   ├── sim-core/                    # Event bus, command bus, schema registry, workspace config
│   ├── sim-server/                  # Axum HTTP + WebSocket hub server (fs asset I/O)
│   └── sim-ai/                      # Local AI model router & offline runner
├── docs/                            # SuperSim Documentation
│   ├── architecture.md
│   ├── brushes.md
│   ├── engineering.md
│   ├── implementation.md
│   ├── interactions.md
│   ├── performance.md
│   ├── plan.md
│   └── progress.md
├── data/                            # Project assets and configurations
│   ├── supersim/
│   │   └── main/                    # Default project (meshes, prefabs, scenes, project.json)
│   ├── supersim.config.json         # Layout configuration
│   └── supersim.config.schema.json  # Configuration schema
├── index.html                       # Web entry HTML
├── vite.config.ts                   # Vite bundler configuration
├── package.json                     # Bun root workspace definition
├── Cargo.toml                       # Cargo root workspace definition
├── biome.json                       # Biome linter & formatter rules
├── tsconfig.json                    # Root tsconfig
├── tsconfig.base.json               # Base TypeScript settings
├── tsconfig.sim.json                # Strict simulation TypeScript settings
├── tsconfig.sim-kernel.json         # Kernel TypeScript settings
├── .gitignore                       # Clean Git ignore specification
└── README.md                        # Project overview and setup guide
```

---

## 3. Key Adaptations & Decoupling

### A. Dedicated `sim-hub` Crate
In the monorepo, `sim-hub` bundled every application:
- `hoop-core`
- `note-core`
- `krypt-core`
- `game-core`
- `sim-hub-ext`

In this standalone repo, we create `crates/sim-hub` which:
1. Opens `sq_server::Hub`.
2. Registers exclusively `sim_hub_ext::SimModule`.
3. Handles `ensure_hub()` to allow reuse of an already-running hub on port 7700 or spawn an embedded one for SuperSim.
4. Initializes workspace templates for SuperSim.

### B. Slimming `sim-server`
In `crates/sim-server/src/hub.rs`, references to `hoop_core::Hoop` and registration of hoop compositions are eliminated or stubbed out, completely freeing the Rust compilation pipeline from `hoop-core` and its transitive dependencies (`sim-script`, `sim-cli`, etc.).

### C. Flattening TypeScript Workspaces
- `packages/supersim/*` is flattened to `packages/*` (`packages/core`, `packages/schema`, `packages/ui`, etc.).
- Package names (`@sim/core`, `@sim/schema`, `@sim/ui`, `@sim/plugin-*`, `@sim/client`, `@sim/tokens`) remain unchanged, so existing source code imports and internal references work seamlessly.
- Root `package.json` configures workspaces:
  ```json
  "workspaces": [
    "packages/*",
    "packages/plugins/*"
  ]
  ```
- All relative `tsconfig` references (`extends: "../../../tsconfig.sim.json"`) are updated to match their new relative depth (`../../tsconfig.sim.json`).

### D. Desktop Shell Integration
- Root `package.json` integrates the frontend development and Tauri commands directly:
  - `bun dev` -> runs Vite dev server
  - `bun tauri dev` -> runs Tauri desktop shell with hot reloading
  - `bun build` -> builds the web bundle for distribution
  - `bun check:sim` -> runs full typechecking and test suite

---

## 4. Execution Steps

1. **Folder Skeleton**: Create target directories for `crates/`, `packages/`, `packages/plugins/`, `src/`, `src-tauri/`, `scripts/`, `docs/`, `data/`, `.cargo/`.
2. **File Migration**:
   - Copy frontend code from `apps/supersim/src` -> `supersim/src`
   - Copy scripts from `apps/supersim/scripts` -> `supersim/scripts`
   - Copy Tauri files from `apps/supersim/src-tauri` -> `supersim/src-tauri`
   - Copy all 7 core packages & 30 plugins from `packages/supersim/` and `packages/`
   - Copy Rust crates: `sim-core`, `sim-expr`, `sim-server`, `sim-store`, `sim-ai`, `sim-scrape`, `sim-native`, `sim-hub-ext`
   - Copy docs from `docs/supersim` -> `supersim/docs`
   - Copy data from `data/supersim` -> `supersim/data`
3. **Decouple & Create `sim-hub`**:
   - Modify `crates/sim-server` to remove `hoop-core`
   - Create `crates/sim-hub` tailored for SuperSim
   - Update `src-tauri/Cargo.toml` and `src-tauri/src/lib.rs` to depend on `sim-hub`
4. **Configuration Generation**:
   - Create root `Cargo.toml`
   - Create root `package.json`
   - Create `tsconfig.base.json`, `tsconfig.sim.json`, `tsconfig.sim-kernel.json`, `tsconfig.json`
   - Fix all `tsconfig.json` paths in `packages/*` and `packages/plugins/*`
   - Create `biome.json`, `.gitignore`, `.cargo/config.toml`, and `README.md`
5. **Verification**:
   - Check directory completeness
   - Validate configurations and workspace definitions
