import { type Counter, createKernel, loadWorld, parseJsonc, type SimKernel } from "@sq/sim-core";
import type { RenderService } from "@sq/sim-plugin-render";
import type { UiRegistry } from "@sq/sim-ui";
import { createAgentBridge } from "./agent-bridge.ts";
import { CLIENT_BUILD, clientPlugins } from "./builds/client.ts";
import { createHost } from "./host.ts";
import { createBrowserPlatform, guessTier } from "./platform/browser.ts";
import { connectProject } from "./project.ts";

export interface Running {
  readonly kernel: SimKernel;
  /** Frames drawn so far (for the fps readout). */
  readonly frames: Counter;
  /** "webgpu", "webgl2" or "starting". */
  backend(): string;
  /** Looks up an engine service, e.g. "render" (debugging and UI). */
  use<T>(name: string): T | undefined;
  /** Tools and options plugins added to the floating UI. */
  readonly ui: UiRegistry;
  stop(): void;
}

/** Longest frame step fed to the kernel; after a pause (tab hidden) time resumes instead of jumping. */
const MAX_FRAME_SECONDS = 0.25;

/** Starts the client build (game master or player) on a canvas and runs the frame loop until `stop()`. */
export async function boot(canvas: HTMLCanvasElement): Promise<Running> {
  // System timing starts off (it allocates a little per run in V8); the perf overlay turns it on while open.
  const project = await connectProject();
  const platform = createBrowserPlatform(project.fs);
  const kernel = createKernel({ build: CLIENT_BUILD, platform, author: "local", profile: false });
  const { hub } = project;
  const host = createHost(
    canvas,
    project.service,
    hub && {
      bridge: createAgentBridge(hub),
      call: (command, args) => hub.call(command, args),
      workspace: async () => (await hub.health()).workspace,
    },
  );
  const plugins = [host.entry, ...clientPlugins()];
  for (const plugin of plugins) kernel.plugins.register(plugin);
  for (const status of await kernel.plugins.start()) {
    if (status.state !== "running")
      console.error(`plugin ${status.id} ${status.state}: ${status.reason ?? ""}`);
  }
  kernel.setTier(guessTier(platform));
  // The player build has no file tools: it reads the game's settings and world once, read-only (P7.11).
  if (CLIENT_BUILD === "player") await loadGame(kernel);

  const frames = kernel.profiler.counter("app.frames");
  const loop = { handle: 0, last: performance.now() };
  const step = (time: number) => {
    kernel.frame(Math.min(MAX_FRAME_SECONDS, (time - loop.last) / 1000));
    loop.last = time;
    frames.value++;
    loop.handle = requestAnimationFrame(step);
  };
  loop.handle = requestAnimationFrame(step);

  return {
    kernel,
    frames,
    backend: () => host.use<RenderService>("render")?.backend ?? "starting",
    use: (name) => host.use(name),
    ui: host.ui,
    stop() {
      cancelAnimationFrame(loop.handle);
      for (const plugin of [...plugins].reverse()) kernel.plugins.stop(plugin.manifest.id);
      kernel.dispose();
    },
  };
}

/** Reads settings.jsonc and world.jsonc of the game into the kernel (player builds; game masters use the files plugin). */
async function loadGame(kernel: SimKernel): Promise<void> {
  const read = async (file: string) => {
    const text = await kernel.platform.fs.read(file);
    if (!text.ok) return undefined;
    const parsed = parseJsonc(text.value);
    if (!parsed.ok) console.error(`${file}: ${parsed.error.message} (line ${parsed.error.line})`);
    return parsed.ok ? parsed.value : undefined;
  };
  const settings = (await read("settings.jsonc")) as Record<string, unknown> | undefined;
  if (settings) {
    const { $schema: _, ...values } = settings;
    kernel.config.project.replace(values);
  }
  const world = await read("world.jsonc");
  if (world)
    for (const issue of loadWorld(kernel.world, world, kernel.components)) console.warn(issue.message);
}
