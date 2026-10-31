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
│   ├── client/                      # @sq/client (Shared bus, transport, and hub client)
│   ├── tokens/                      # @sq/tokens (Design system tokens & theme)
│   ├── core/                        # @sq/sim-core (ECS, commands, simulation kernel)
│   ├── schema/                      # @sq/sim-schema (Data models & JSON schemas)
│   ├── ui/                          # @sq/sim-ui (Design components for SuperSim)
│   ├── brush-kit/                   # @sq/brush-kit (Brush primitives & tools)
│   ├── brushes/                     # @sq/sim-brushes (World building brush implementations)
│   ├── testkit/                     # @sq/sim-testkit (Simulation testing harness)
│   └── plugins/                     # 30 Modular SuperSim runtime plugins
│       ├── age/                     # @sq/sim-plugin-age
│       ├── assistant/               # @sq/sim-plugin-assistant
│       ├── audio/                   # @sq/sim-plugin-audio
│       ├── brushes/                 # @sq/sim-plugin-brushes
│       ├── build/                   # @sq/sim-plugin-build
│       ├── camera/                  # @sq/sim-plugin-camera
│       ├── combat/                  # @sq/sim-plugin-combat
│       ├── fields/                  # @sq/sim-plugin-fields
│       ├── files/                   # @sq/sim-plugin-files
│       ├── gm/                      # @sq/sim-plugin-gm
│       ├── graph/                   # @sq/sim-plugin-graph
│       ├── ground/                  # @sq/sim-plugin-ground
│       ├── life/                    # @sq/sim-plugin-life
│       ├── look/                    # @sq/sim-plugin-look
│       ├── mcp/                     # @sq/sim-plugin-mcp
│       ├── mind/                    # @sq/sim-plugin-mind
│       ├── net/                     # @sq/sim-plugin-net
│       ├── player/                  # @sq/sim-plugin-player
│       ├── players/                 # @sq/sim-plugin-players
│       ├── policy/                  # @sq/sim-plugin-policy
│       ├── props/                   # @sq/sim-plugin-props
│       ├── publish/                 # @sq/sim-plugin-publish
│       ├── render/                  # @sq/sim-plugin-render
│       ├── sky/                     # @sq/sim-plugin-sky
│       ├── terrain/                 # @sq/sim-plugin-terrain
│       ├── wall/                    # @sq/sim-plugin-wall
│       ├── water/                   # @sq/sim-plugin-water
│       ├── workbench/               # @sq/sim-plugin-workbench
│       ├── world/                   # @sq/sim-plugin-world
│       └── zones/                   # @sq/sim-plugin-zones
├── crates/                          # Rust workspace crates
│   ├── sim-hub/                     # Dedicated SuperSim Hub (Slimmed replacement for sq-hub)
│   ├── sim-hub-ext/                 # SuperSim player DB, accounts, sessions & auth
│   ├── sim-native/                  # WebAssembly physics/native hot generator
│   ├── sq-core/                     # Event bus, command bus, schema registry
│   ├── sq-expr/                     # ZEN & Rhai expression evaluator
│   ├── sq-server/                   # Axum HTTP + WebSocket hub server
│   ├── sq-store/                    # Document store & SQLite backing
│   ├── sq-ai/                       # Local AI model runner & fallback
│   └── sq-scrape/                   # Scraper & asset fetcher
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
In the monorepo, `sq-hub` bundled every application:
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

### B. Slimming `sq-server`
In `crates/sq-server/src/hub.rs`, references to `hoop_core::Hoop` and registration of hoop compositions are eliminated or stubbed out, completely freeing the Rust compilation pipeline from `hoop-core` and its transitive dependencies (`sq-script`, `sq-cli`, etc.).

### C. Flattening TypeScript Workspaces
- `packages/supersim/*` is flattened to `packages/*` (`packages/core`, `packages/schema`, `packages/ui`, etc.).
- Package names (`@sq/sim-core`, `@sq/sim-schema`, `@sq/sim-ui`, `@sq/sim-plugin-*`, `@sq/client`, `@sq/tokens`) remain unchanged, so existing source code imports and internal references work seamlessly.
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
   - Copy Rust crates: `sq-core`, `sq-expr`, `sq-server`, `sq-store`, `sq-ai`, `sq-scrape`, `sim-native`, `sim-hub-ext`
   - Copy docs from `docs/supersim` -> `supersim/docs`
   - Copy data from `data/supersim` -> `supersim/data`
3. **Decouple & Create `sim-hub`**:
   - Modify `crates/sq-server` to remove `hoop-core`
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
