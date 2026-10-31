import type { Commands, ComponentRegistry, Uid, World } from "@sq/sim-core";
import { type GameIdentity, joinOutcome } from "@sq/sim-plugin-publish";
import { type Message, pack, quantize, unpack } from "./protocol.ts";
import type { Claims } from "./session.ts";
import type { Transport } from "./transport.ts";

export interface WorldParts {
  readonly world: World;
  readonly commands: Commands;
  readonly components: ComponentRegistry;
}

/** An entity's components as JSON text (positions rounded), for comparing and sending. */
function describe(parts: WorldParts, eid: number): string | undefined {
  const values: Record<string, unknown> = {};
  for (const def of parts.components.all()) {
    if (!parts.world.has(eid, def)) continue;
    if (def.transient) return undefined; // generated things (pieces): every side rebuilds them itself
    values[def.name] = parts.world.get(eid, def);
  }
  return JSON.stringify(values, (_, value) => (typeof value === "number" ? quantize(value) : value));
}

/**
 * The server side (plan P7.2–P7.3): runs commands from clients for real (confirm or reject), and sends each
 * client what changed since its last snapshot. Transports are reliable and ordered (WebSocket), so a snapshot
 * only carries differences.
 */
/** The uids a command touches: `uid`, `uids`, and the uids of `entities` or `strokes` it carries. */
export function uidsIn(args: unknown): string[] {
  const a = (args ?? {}) as Record<string, unknown>;
  const found: string[] = [];
  if (typeof a.uid === "string") found.push(a.uid);
  if (Array.isArray(a.uids)) for (const uid of a.uids) if (typeof uid === "string") found.push(uid);
  for (const key of ["entities", "strokes"])
    if (Array.isArray(a[key]))
      for (const item of a[key] as unknown[]) {
        const uid = (item as { uid?: unknown } | null)?.uid;
        if (typeof uid === "string") found.push(uid);
      }
  return found;
}

export interface ServerOptions {
  /** The game and release this server runs (its signed live meta-main): only the same may join. */
  game?: GameIdentity;
  /**
   * Checks a hub session token (plan P7.1). When given, clients must say hello with a valid token before their
   * commands run, and run as their account; when absent, everyone is a guest named after their connection.
   */
  verify?(token: string): Promise<Claims | undefined>;
  /** Someone joined (or left: claims undefined): e.g. give their account its roles in the policy. */
  onJoin?(actor: string, claims: Claims | undefined): void;
}

export function createServer(parts: WorldParts, options: ServerOptions = {}) {
  const clients = new Map<
    string,
    {
      transport: Transport;
      sent: Map<Uid, string>;
      stop: () => void;
      actor: string | undefined;
      name: string;
      /** What this game master has selected: soft locks the others keep off (plan P7.9). */
      held: readonly string[];
    }
  >();
  const state = { tick: 0 };
  /** Who else holds one of these uids, if anyone. */
  const holder = (id: string, uids: readonly string[]) => {
    for (const [other, peer] of clients)
      if (other !== id && peer.held.some((uid) => uids.includes(uid))) return peer.name;
    return undefined;
  };

  return {
    /** A client joined: its commands run as its own actor (its own undo history and permissions). */
    connect(id: string, transport: Transport): void {
      const welcome = (actor: string, name: string, roles: readonly string[]) => {
        const client = clients.get(id);
        if (!client) return;
        client.actor = actor;
        client.name = name;
        transport.send(pack({ kind: "welcome", account: actor, name, roles: [...roles] }));
      };
      const stop = transport.listen((bytes) => {
        const message = unpack(bytes);
        const client = clients.get(id);
        if (message.kind === "hello") {
          // Same game and release, or no join (plan P7.10b): a fork or another game is refused, an older
          // release is asked to update first.
          if (options.game) {
            const outcome = joinOutcome(options.game, message, message.gameKey !== "");
            if (outcome.kind !== "join") {
              const reason =
                outcome.kind === "update" ? `update to version ${outcome.to} to join` : outcome.reason;
              transport.send(pack({ kind: "reject", seq: 0, reason }));
              return;
            }
          }
          if (!options.verify) {
            welcome(id, "guest", []);
            return;
          }
          void options.verify(message.token).then((claims) => {
            if (!claims) {
              transport.send(
                pack({ kind: "reject", seq: 0, reason: "that session isn't valid: log in again" }),
              );
              return;
            }
            options.onJoin?.(claims.account, claims);
            welcome(claims.account, claims.name, claims.roles);
          });
          return;
        }
        if (message.kind === "presence") {
          // Relay where this game master is and what they hold to everyone else (not stored).
          if (!client?.actor) return;
          client.held = message.selected;
          const relayed = pack({ ...message, actor: client.actor, name: client.name });
          for (const [other, peer] of clients) if (other !== id && peer.actor) peer.transport.send(relayed);
          return;
        }
        if (message.kind !== "command") return;
        if (!client?.actor) {
          transport.send(pack({ kind: "reject", seq: message.seq, reason: "say hello first (log in)" }));
          return;
        }
        // Undo and redo run on this actor's own history (each game master undoes only their own edits).
        if (message.command === "net.undo" || message.command === "net.redo") {
          const done =
            message.command === "net.undo"
              ? parts.commands.undo(client.actor)
              : parts.commands.redo(client.actor);
          transport.send(
            pack(
              done.ok
                ? { kind: "confirm", seq: message.seq }
                : { kind: "reject", seq: message.seq, reason: done.error },
            ),
          );
          return;
        }
        const busy = holder(id, uidsIn(message.args));
        if (busy) {
          transport.send(
            pack({ kind: "reject", seq: message.seq, reason: `${busy} is editing that right now` }),
          );
          return;
        }
        const result = parts.commands.issue(message.command, message.args, { actor: client.actor });
        transport.send(
          pack(
            result.ok
              ? { kind: "confirm", seq: message.seq }
              : { kind: "reject", seq: message.seq, reason: result.error },
          ),
        );
      });
      // Without token checks everyone is a guest from the start.
      clients.set(id, {
        transport,
        sent: new Map(),
        stop,
        actor: options.verify ? undefined : id,
        name: "guest",
        held: [],
      });
    },

    disconnect(id: string): void {
      const actor = clients.get(id)?.actor;
      if (actor) options.onJoin?.(actor, undefined);
      clients.get(id)?.stop();
      clients.delete(id);
    },

    /** Sends every client the differences since its last snapshot. Call at the network rate (e.g. 20 Hz). */
    snapshot(): void {
      state.tick++;
      const now = new Map<Uid, string>();
      for (const eid of parts.world.all()) {
        const text = describe(parts, eid);
        if (text !== undefined) now.set(parts.world.uidOf(eid), text);
      }
      for (const client of clients.values()) {
        const changed: { uid: string; components: string }[] = [];
        for (const [uid, text] of now)
          if (client.sent.get(uid) !== text) changed.push({ uid, components: text });
        const removed = [...client.sent.keys()].filter((uid) => !now.has(uid));
        if (changed.length === 0 && removed.length === 0) continue;
        client.transport.send(pack({ kind: "snapshot", tick: state.tick, changed, removed }));
        for (const { uid, components } of changed) client.sent.set(uid, components);
        for (const uid of removed) client.sent.delete(uid);
      }
    },

    get clients(): number {
      return clients.size;
    },
  };
}

export interface ClientOptions {
  /** The hub session token to introduce ourselves with (none: a guest). */
  token?: string;
  /** The game and release we run (from our meta-main), for the server to compare. */
  game?: GameIdentity;
  /** Another game master moved or selected something (plan P7.9). */
  onPresence?(presence: {
    actor: string;
    name: string;
    position: readonly number[];
    selected: readonly string[];
  }): void;
  /** The entity this client controls (its body): predicted locally, corrected only when it drifts too far. */
  controlled?(): Uid | undefined;
}

/** How far (m) the server may disagree with our predicted body before we snap to it (reconciliation). */
const RECONCILE = 0.5;

/**
 * The client side (plan P7.2, P7.4): commands run locally at once (prediction) and go to the server; a rejected
 * one is undone. Snapshots from the server are the truth for everything else; the client's own body keeps its
 * prediction unless the server disagrees by more than half a metre.
 */
export function createClient(parts: WorldParts, transport: Transport, options: ClientOptions = {}) {
  const state = {
    seq: 0,
    rejected: [] as string[],
    me: undefined as { account: string; name: string; roles: readonly string[] } | undefined,
  };
  /** Sent and not yet answered, with what we predicted locally (to take it back if the server says no). */
  const pending = new Map<number, "do" | "undo" | "redo">();

  const apply = (message: Extract<Message, { kind: "snapshot" }>) => {
    const { world, components } = parts;
    const mine = options.controlled?.();
    for (const { uid, components: text } of message.changed) {
      const values = JSON.parse(text) as Record<string, Record<string, unknown>>;
      const eid = world.eidOf(uid) ?? world.create(uid);
      for (const [name, value] of Object.entries(values)) {
        const def = components.get(name);
        if (!def) continue;
        if (uid === mine && name === "Transform" && world.has(eid, def)) {
          const here = world.get(eid, def) as { position: readonly number[] };
          const there = (value as { position: readonly number[] }).position;
          const drift = Math.hypot(
            (here.position[0] ?? 0) - (there[0] ?? 0),
            (here.position[2] ?? 0) - (there[2] ?? 0),
          );
          if (drift < RECONCILE) continue; // close enough: keep our smooth prediction
        }
        if (world.has(eid, def)) world.set(eid, def, value);
        else world.add(eid, def, value);
      }
    }
    for (const uid of message.removed) {
      const eid = world.eidOf(uid);
      if (eid !== undefined) world.destroy(eid);
    }
    transport.send(pack({ kind: "ack", tick: message.tick }));
  };

  const stop = transport.listen((bytes) => {
    const message = unpack(bytes);
    if (message.kind === "snapshot") apply(message);
    else if (message.kind === "welcome")
      state.me = { account: message.account, name: message.name, roles: message.roles };
    else if (message.kind === "presence") options.onPresence?.(message);
    else if (message.kind === "confirm") pending.delete(message.seq);
    else if (message.kind === "reject") {
      // The server said no: take back what we predicted (it's our latest change for that command).
      const predicted = pending.get(message.seq);
      pending.delete(message.seq);
      if (predicted === "undo") parts.commands.redo();
      else if (predicted) parts.commands.undo();
      state.rejected.push(message.reason);
    }
  });

  const step = (kind: "undo" | "redo") => {
    const result = kind === "undo" ? parts.commands.undo() : parts.commands.redo();
    if (!result.ok) return result;
    const seq = ++state.seq;
    pending.set(seq, kind);
    transport.send(pack({ kind: "command", seq, command: `net.${kind}`, args: {} }));
    return result;
  };

  transport.send(
    pack({
      kind: "hello",
      token: options.token ?? "",
      gameKey: options.game?.gameKey ?? "",
      version: options.game?.version ?? "",
      metaHash: options.game?.metaHash ?? "",
    }),
  );

  return {
    /** Runs a command now (prediction) and sends it to the server. */
    issue(command: string, args: unknown) {
      const result = parts.commands.issue(command, args);
      if (!result.ok) return result;
      const seq = ++state.seq;
      pending.set(seq, "do");
      transport.send(pack({ kind: "command", seq, command, args: args as Record<string, unknown> }));
      return result;
    },
    /** Undoes our own last edit (here at once, and on the server for our actor only). */
    undo: () => step("undo"),
    redo: () => step("redo"),
    /** Who the server says we are (after the hello). */
    me: () => state.me,
    /** Tells the others where we are and what we hold (send a few times a second while editing). */
    presence(position: readonly [number, number, number], selected: readonly string[]): void {
      transport.send(
        pack({ kind: "presence", actor: "", name: "", position: [...position], selected: [...selected] }),
      );
    },
    /** Commands sent but not yet confirmed or rejected. */
    pending: () => pending.size,
    rejected: () => state.rejected,
    close: stop,
  };
}
