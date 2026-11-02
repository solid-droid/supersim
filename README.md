# SuperSim

**SuperSim** is a desktop simulation and open-world building platform built with **React 19**, **Three.js**, **WebAssembly**, and **Tauri 2**.

SuperSim provides an extensible entity-component simulation kernel with game-master tools packaged as modular plugins, backed by a local-first Rust hub server.

---

## Architecture Overview

- **Desktop Shell (`src-tauri/`)**: Tauri 2 application with custom GPU selection (Windows DXGI), embedding a local background hub.
- **Frontend App (`src/`)**: React 19 + Three.js application with modular pluggable tools, inspector, and runtime shell.
- **Packages (`packages/`)**:
  - `core/`: Simulation ECS kernel, command bus, diffing, and undo/redo history.
  - `schema/`: Strict data models and JSON Schemas.
  - `ui/`: Design system and simulation components.
  - `brush-kit/` & `brushes/`: World-building brush system.
  - `testkit/`: Headless simulation testing harness.
  - `client/`: Type-safe transport client for local and remote hubs.
  - `tokens/`: Shared styling tokens.
  - `plugins/`: 30 runtime simulation plugins (physics, lighting, terrain, mind, combat, zones, etc.).
- **Backend Crates (`crates/`)**:
  - `sim-hub/`: SuperSim embedded hub server with accounts, sessions, and player database.
  - `sim-native/`: Rust/WASM high-performance procedural generators.
  - `sim-core/`: Command bus, event bus, schema registry, workspace config.
  - `sim-server/`: Axum HTTP and WebSocket local hub server.
  - `sim-ai/`: Local AI router and offline model runner.
- **Documentation (`docs/`)**: Architecture, engineering, brushes, performance, and implementation plans.

---

## Quick Start

### Prerequisites

- [Bun](https://bun.sh) (v1.2+)
- [Rust](https://rustup.rs) (Stable)
- Visual Studio 2022+ with *Desktop development with C++* (for Windows builds)
- WebView2 (preinstalled on Windows 11)

### 1. Install Dependencies

```bash
bun install
```

### 2. Run Web Development Server

```bash
bun run dev
```

Opens at `http://localhost:1470`.

### 3. Run Tauri Desktop App

```bash
bun run tauri dev
```

Launches the Tauri desktop window on the preferred GPU with live hot-reloading.

### 4. Build for Production

```bash
# Build web client
bun run build

# Build player standalone bundle
bun run build:player

# Build Tauri desktop installer
bun run tauri build
```

### 5. Typecheck & Tests

```bash
# Run full simulation test suite and linter
bun run check:sim

# Run Rust crate tests
cargo test --workspace
```
