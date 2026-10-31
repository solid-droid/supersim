/**
 * The headless server build (P0.16): the kernel ticking a world with no renderer, under Bun or Node.
 *   bun src/builds/server.ts [--project data/supersim/main] [--hz 30] [--ticks N] [--port 7780]
 *     [--hub http://127.0.0.1:7700]
 * With --port it hosts the world as a region server (P7.3): clients connect over WebSocket, their commands run
 * here for real and they get delta snapshots at 20 Hz.
 * When the hub is running (with the SuperSim player database), clients must log in: their session token is checked
 * with the hub's public key, and their account's roles apply to their commands (P7.1). Without a hub, everyone
 * joins as a guest player.
 * When the project has a signed live release (publish/live.meta.json), only clients of that same game and release
 * may join (P7.10b): an older release is asked to update, a fork or another game is refused.
 * With --ticks it runs that many steps, prints a summary and exits (used by the bundle check and CI).
 */
import { createKernel } from "@sq/sim-core";
import { createServer, createSocketTransport, type ServerOptions, verifyToken } from "@sq/sim-plugin-net";
import type { PolicyService } from "@sq/sim-plugin-policy";
import { type GameIdentity, identityOf, type MetaMain, verifyMeta } from "@sq/sim-plugin-publish";
import { createHeadlessPlatform } from "../platform/headless.ts";
import { SERVER_PLUGINS } from "./server-plugins.ts";

const option = (name: string): string | undefined => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
};

const project = option("project") ?? "data/supersim/main";
const hz = Number(option("hz") ?? 30);
const ticks = option("ticks");
const port = option("port");
const hub = option("hub") ?? "http://127.0.0.1:7700";

/** The hub's session-signing key, or undefined when no hub (or no player database) is running. */
async function hubPublicKey(): Promise<string | undefined> {
  try {
    const response = await fetch(`${hub}/api/commands/simhub.publicKey`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-sq-caller": "supersim-server" },
      body: "{}",
    });
    if (!response.ok) return undefined;
    return ((await response.json()) as { result?: string }).result;
  } catch {
    return undefined;
  }
}

/** The bit of Bun's API the region server uses (the app's types are for browsers, so it's declared here). */
interface BunSocket {
  data: { id: string; deliver?: (data: ArrayBuffer | Uint8Array) => void };
  send(data: Uint8Array<ArrayBuffer>): void;
}
declare const Bun: {
  serve(options: {
    port: number;
    fetch(
      request: Request,
      server: { upgrade(request: Request, options: { data: BunSocket["data"] }): boolean },
    ): Response | undefined;
    websocket: {
      open(socket: BunSocket): void;
      message(socket: BunSocket, message: string | Uint8Array): void;
      close(socket: BunSocket): void;
    };
  }): unknown;
};

const platform = createHeadlessPlatform(project);

/** The game and release this server runs: its signed live meta-main, when the project has one. */
async function liveGame(): Promise<GameIdentity | undefined> {
  const text = await platform.fs.read("publish/live.meta.json");
  if (!text.ok) return undefined;
  const meta = JSON.parse(text.value) as MetaMain;
  if (!(await verifyMeta(meta))) {
    console.error("publish/live.meta.json isn't signed by its game: not checking who joins");
    return undefined;
  }
  return identityOf(meta);
}

const kernel = createKernel({
  build: "server",
  platform,
  author: "server",
  stepHz: hz,
  profile: false,
});
for (const plugin of SERVER_PLUGINS) kernel.plugins.register(plugin);
for (const status of await kernel.plugins.start()) {
  if (status.state !== "running")
    console.error(`plugin ${status.id} ${status.state}: ${status.reason ?? ""}`);
}

const summary = () =>
  `supersim server · ${project} · ${kernel.scheduler.steps} steps · ${kernel.world.count} entities · ${SERVER_PLUGINS.length} plugins`;

if (ticks !== undefined) {
  for (let i = 0; i < Number(ticks); i++) kernel.frame(1 / hz);
  console.log(summary());
  kernel.dispose();
} else {
  // Region server: each WebSocket is a client with its own actor id.
  const publicKey = port !== undefined ? await hubPublicKey() : undefined;
  const policy = kernel.plugins.service<PolicyService>("policy");
  const game = port !== undefined ? await liveGame() : undefined;
  if (game) console.log(`only ${game.version} of game ${game.gameKey.slice(12, 20)}… may join`);
  const signedIn: ServerOptions = publicKey
    ? {
        verify: (token) => verifyToken(publicKey, token),
        onJoin(actor, claims) {
          if (claims) policy?.join(actor, claims.roles);
          else policy?.leave(actor);
        },
      }
    : {};
  const options: ServerOptions = { ...signedIn, ...(game ? { game } : {}) };
  if (port !== undefined)
    console.log(publicKey ? "players log in through the hub" : "no hub: everyone joins as a guest");
  const host = createServer(kernel, options);
  if (port !== undefined) {
    const ids = { next: 1 };
    Bun.serve({
      port: Number(port),
      fetch(request, server) {
        if (server.upgrade(request, { data: { id: `client-${ids.next++}` } })) return undefined;
        return new Response("SuperSim region server: connect with a WebSocket", { status: 426 });
      },
      websocket: {
        open(socket: BunSocket) {
          const link = createSocketTransport(socket);
          socket.data.deliver = link.deliver;
          host.connect(socket.data.id, link.transport);
        },
        message(socket: BunSocket, message: string | Uint8Array) {
          if (typeof message !== "string") socket.data.deliver?.(new Uint8Array(message));
        },
        close(socket: BunSocket) {
          host.disconnect(socket.data.id);
        },
      },
    });
    setInterval(() => host.snapshot(), 50);
  }
  console.log(
    `${summary()} · ticking at ${hz} Hz${port ? ` · region server on :${port}` : ""} (Ctrl+C to stop)`,
  );
  const clock = { last: performance.now() };
  const timer = setInterval(() => {
    const now = performance.now();
    kernel.frame(Math.min(0.25, (now - clock.last) / 1000));
    clock.last = now;
  }, 1000 / hz);
  const report = setInterval(() => console.log(summary()), 10_000);
  process.on("SIGINT", () => {
    clearInterval(timer);
    clearInterval(report);
    kernel.dispose();
    process.exit(0);
  });
}
