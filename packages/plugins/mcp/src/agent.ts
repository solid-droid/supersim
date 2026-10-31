import {
  type Commands,
  type ComponentRegistry,
  type ConfigLayer,
  type Eid,
  err,
  Name,
  ok,
  type Result,
  type World,
} from "@sq/sim-core";
import { type Fields, type JsonSchema, parse, type Schema, type StructSchema, s } from "@sq/sim-schema";
import type { AgentService, AgentTool, PendingCall, Permission } from "./index.ts";

export interface AgentOptions {
  readonly world: World;
  readonly commands: Commands;
  readonly components: ComponentRegistry;
  /** The top config layer (reads resolve through every layer below). */
  readonly config: ConfigLayer;
  readonly settingsSchemas: () => readonly { readonly id: string; readonly schema: StructSchema<Fields> }[];
  /** Permissions set by the person (tool → permission); tools not listed use the defaults. */
  permissions(): Readonly<Record<string, Permission>>;
  /** Present where someone can answer "may it?" (the game master app); without it, "ask" means no. */
  readonly canAsk: boolean;
  /** The selection service, if a plugin provides one. */
  readonly selection?: { get(): readonly Eid[]; set(eids: readonly Eid[]): void } | undefined;
}

interface ReadTool<T> {
  readonly name: string;
  readonly description: string;
  readonly args: Schema<T>;
  readonly mutates?: boolean;
  run(args: T): unknown;
}
const readTool = <T>(tool: ReadTool<T>) => tool as ReadTool<unknown>;

/** Deleting asks first by default; everything else an agent may do by itself (plan §3.7). */
const defaultPermission = (tool: string): Permission =>
  /(^|\.)(delete|remove)/i.test(tool) ? "ask" : "auto";

/** The agent service without any UI: tools, permissions, approvals and turns. */
export function createAgent(options: AgentOptions): AgentService {
  const { world, commands, components, config } = options;
  const listeners = new Set<() => void>();
  const pending = new Map<number, PendingCall & { resolve(allow: boolean): void }>();
  const counter = { next: 1 };
  const changed = () => {
    for (const listener of listeners) listener();
  };

  const isTransient = (eid: Eid) => components.all().some((def) => def.transient && world.has(eid, def));
  const describeEntity = (eid: Eid) => {
    const values: Record<string, unknown> = {};
    for (const def of components.all()) if (world.has(eid, def)) values[def.name] = world.get(eid, def);
    return { uid: world.uidOf(eid), components: values };
  };
  const eidsOf = (uids: readonly string[]) =>
    uids.map((uid) => world.eidOf(uid)).filter((eid): eid is Eid => eid !== undefined);

  const reads: ReadTool<unknown>[] = [
    readTool({
      name: "world.describe",
      description:
        "Lists entities: uid, name and component names. Generated pieces (fence posts…) are left out; their strokes are listed.",
      args: s.struct({ nameContains: s.string(""), limit: s.int(100, { min: 1, max: 1000 }) }),
      run({ nameContains, limit }) {
        const needle = nameContains.toLowerCase();
        const found = world
          .all()
          .filter((eid) => !isTransient(eid))
          .filter(
            (eid) =>
              !needle || (world.has(eid, Name) && world.get(eid, Name).name.toLowerCase().includes(needle)),
          );
        return {
          count: found.length,
          entities: found.slice(0, limit).map((eid) => ({
            uid: world.uidOf(eid),
            name: world.has(eid, Name) ? world.get(eid, Name).name : undefined,
            components: components
              .all()
              .filter((def) => world.has(eid, def))
              .map((def) => def.name),
          })),
        };
      },
    }),
    readTool({
      name: "world.entity",
      description: "Every component value of one entity.",
      args: s.struct({ uid: s.string() }),
      run({ uid }) {
        const eid = world.eidOf(uid);
        if (eid === undefined) throw new Error(`no entity ${uid}`);
        return describeEntity(eid);
      },
    }),
    readTool({
      name: "settings.get",
      description: "Current settings (plugin.field → value), optionally only those starting with a prefix.",
      args: s.struct({ prefix: s.string("") }),
      run({ prefix }) {
        const values: Record<string, unknown> = {};
        for (const { id, schema } of options.settingsSchemas()) {
          for (const field of Object.keys(schema.fields)) {
            const key = `${id}.${field}`;
            if (key.startsWith(prefix)) values[key] = config.get(key);
          }
        }
        return values;
      },
    }),
    readTool({
      name: "history.list",
      description: "The undo history, oldest first.",
      args: s.struct({}),
      run: () => commands.history(),
    }),
    readTool({
      name: "history.undo",
      description: "Undoes the last change.",
      args: s.struct({}),
      mutates: true,
      run() {
        const result = commands.undo();
        if (!result.ok) throw new Error(result.error);
        return "undone";
      },
    }),
    readTool({
      name: "history.redo",
      description: "Redoes the last undone change.",
      args: s.struct({}),
      mutates: true,
      run() {
        const result = commands.redo();
        if (!result.ok) throw new Error(result.error);
        return "redone";
      },
    }),
  ];
  const { selection } = options;
  if (selection) {
    reads.push(
      readTool({
        name: "selection.get",
        description: "Uids of the selected entities.",
        args: s.struct({}),
        run: () => selection.get().map((eid) => world.uidOf(eid)),
      }),
      readTool({
        name: "selection.set",
        description: "Selects entities by uid (an empty list clears the selection).",
        args: s.struct({ uids: s.list(s.string()) }),
        run({ uids }) {
          selection.set(eidsOf(uids));
          return selection.get().length;
        },
      }),
    );
  }
  const readsByName = new Map(reads.map((tool) => [tool.name, tool]));

  const permission = (tool: string): Permission => options.permissions()[tool] ?? defaultPermission(tool);

  const ask = (tool: string, args: unknown, caller: string) =>
    new Promise<boolean>((resolve) => {
      const id = counter.next++;
      pending.set(id, { id, tool, args, caller, resolve });
      changed();
    });

  return {
    tools(): readonly AgentTool[] {
      const fromCommands = commands.list().map((def) => ({
        name: def.id,
        description: def.description ?? def.id,
        schema: def.args.json() as JsonSchema,
        mutates: true,
      }));
      const fromReads = reads.map((tool) => ({
        name: tool.name,
        description: tool.description,
        schema: tool.args.json() as JsonSchema,
        mutates: tool.mutates ?? false,
      }));
      return [...fromReads, ...fromCommands];
    },

    async call(tool, args, caller): Promise<Result<unknown, string>> {
      const read = readsByName.get(tool);
      const command = read ? undefined : commands.list().find((def) => def.id === tool);
      if (!read && !command) return err(`unknown tool "${tool}"`);
      const mutates = command !== undefined || read?.mutates === true;
      if (mutates) {
        const allowed = permission(tool);
        if (allowed === "never")
          return err(`${tool} is not allowed for agents (change it in Agents settings)`);
        if (allowed === "ask") {
          if (!options.canAsk) return err(`${tool} needs the person's approval, and nobody can answer here`);
          if (!(await ask(tool, args, caller))) return err(`the person refused ${tool}`);
        }
      }
      if (command) {
        const result = commands.issue(command, args);
        return result.ok ? ok({ done: tool }) : result;
      }
      if (!read) return err(`unknown tool "${tool}"`);
      const parsed = parse(read.args, args ?? {});
      if (parsed.issues.length > 0)
        return err(`${tool}: ${parsed.issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`);
      try {
        return ok(read.run(parsed.value));
      } catch (error) {
        return err(error instanceof Error ? error.message : String(error));
      }
    },

    permission,

    startTurn: (label) => commands.startBatch(label),

    pending: () => [...pending.values()].map(({ resolve: _, ...call }) => call),

    answer(id, allow) {
      const call = pending.get(id);
      if (!call) return;
      pending.delete(id);
      call.resolve(allow);
      changed();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
