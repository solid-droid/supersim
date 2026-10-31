import { parse, type Schema, s } from "@sq/sim-schema";
import { err, ok, type Result } from "./result.ts";
import type { ComponentRegistry } from "./world/registry.ts";
import type { World } from "./world/world.ts";

/** Who issued a command: a game master, a player, the assistant, the network. Undo history is kept per actor. */
export type Actor = string;

export interface CommandContext {
  readonly world: World;
  readonly actor: Actor;
  /** Every registered component, for commands that work on components by name. */
  readonly components?: ComponentRegistry;
}

/** Puts things back the way they were before the command ran. */
export type Undo = () => void;

/**
 * A change to the world. Every change goes through a command, from tools, forms, scripts, the assistant or the
 * network, so undo, history, the journal and permissions work the same everywhere (architecture §4.6).
 */
export interface CommandDef<T> {
  readonly id: string;
  /** Capability the actor needs (checked by the authorize hook, later the policy plugin). */
  readonly cap?: string;
  /** What it does, for people and AI agents reading the command catalog (MCP tools, the assistant). */
  readonly description?: string;
  readonly args: Schema<T>;
  /**
   * Changes the world and returns how to undo it, or nothing if it can't be undone. Redo calls `apply` again
   * with the same arguments, so pass ids in the arguments (e.g. the uid to create) to keep redo identical.
   */
  apply(args: T, ctx: CommandContext): Undo | undefined;
}

export function defineCommand<T>(def: CommandDef<T>): CommandDef<T> {
  return def;
}

export interface IssueOptions {
  readonly actor?: Actor;
  /**
   * Consecutive commands with the same group become one undo step, e.g. every move of a drag. Use it for
   * commands that set state: undo returns to the state before the first one, redo applies the last one.
   */
  readonly group?: string;
}

export interface JournalEntry {
  readonly seq: number;
  /** Milliseconds from the injected clock. */
  readonly at: number;
  readonly actor: Actor;
  readonly kind: "do" | "undo" | "redo";
  readonly command: string;
  readonly args: unknown;
}

/** One undo step as shown in the History panel. */
export interface HistoryStep {
  /** Journal sequence number of the change that started this step (stable id for lists). */
  readonly seq: number;
  readonly command: string;
  readonly args: unknown;
}

export type Authorize = (actor: Actor, def: CommandDef<unknown>, args: unknown) => Result<void, string>;

export interface CommandsOptions {
  readonly world: World;
  readonly components?: ComponentRegistry;
  /** Decides whether an actor may run a command. Defaults to allowing everything (offline game master). */
  readonly authorize?: Authorize;
  readonly now?: () => number;
  /** Undo steps kept per actor (default 200). */
  readonly maxUndo?: number;
}

export interface Commands {
  register<T>(def: CommandDef<T>): void;
  /** Removes a command (its plugin stopped). Undo steps already taken still work. */
  unregister(id: string): void;
  /** Validates, authorizes and applies a command. Arguments may come from anywhere, so they're checked here. */
  issue<T>(command: CommandDef<T> | string, args: unknown, options?: IssueOptions): Result<void, string>;
  /** Installs who may run what (the policy plugin); undefined allows everything again. */
  setAuthorize(authorize: Authorize | undefined): void;
  /** Every registered command (the catalog agents and scripts see). */
  list(): readonly CommandDef<unknown>[];
  /**
   * Runs `work`; every undoable command `actor` issues inside it becomes one undo step labelled `label` (an
   * assistant turn, a paste, a script run). Undo reverts them all, redo applies them all again.
   */
  batch<R>(label: string, work: () => R, actor?: Actor): R;
  /** The same as `batch` for work that spans awaits (an assistant turn): call the returned function at the end. */
  startBatch(label: string, actor?: Actor): () => void;
  undo(actor?: Actor): Result<void, string>;
  redo(actor?: Actor): Result<void, string>;
  canUndo(actor?: Actor): boolean;
  canRedo(actor?: Actor): boolean;
  /** Undo steps for an actor, oldest first. */
  history(actor?: Actor): readonly HistoryStep[];
  journal(): readonly JournalEntry[];
}

interface Step {
  readonly seq: number;
  readonly def: CommandDef<unknown>;
  args: unknown;
  undo: Undo;
  readonly group: string | undefined;
}

interface Stacks {
  readonly undo: Step[];
  readonly redo: Step[];
}

const LOCAL: Actor = "local";
/** Command id shown in history for a batch (its args hold the label and the commands inside). */
export const BATCH = "batch";

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createCommands(options: CommandsOptions): Commands {
  const defs = new Map<string, CommandDef<unknown>>();
  const stacks = new Map<Actor, Stacks>();
  const entries: JournalEntry[] = [];
  const now = options.now ?? Date.now;
  const maxUndo = options.maxUndo ?? 200;
  const gate: { authorize: Authorize } = { authorize: options.authorize ?? (() => ok(undefined)) };

  const stacksOf = (actor: Actor) => {
    let found = stacks.get(actor);
    if (!found) {
      found = { undo: [], redo: [] };
      stacks.set(actor, found);
    }
    return found;
  };

  const record = (actor: Actor, kind: JournalEntry["kind"], command: string, args: unknown) => {
    entries.push({ seq: entries.length + 1, at: now(), actor, kind, command, args });
  };

  /** Runs `apply` and turns a thrown bug into an error result, so one broken command can't stop the app. */
  const run = (def: CommandDef<unknown>, args: unknown, actor: Actor): Result<Undo | undefined, string> => {
    try {
      return ok(
        def.apply(args, {
          world: options.world,
          actor,
          ...(options.components ? { components: options.components } : {}),
        }),
      );
    } catch (error) {
      return err(`${def.id} failed: ${describe(error)}`);
    }
  };

  const resolve = (command: CommandDef<unknown> | string): Result<CommandDef<unknown>, string> => {
    if (typeof command !== "string") return ok(command);
    const def = defs.get(command);
    return def ? ok(def) : err(`unknown command "${command}"`);
  };

  return {
    unregister(id) {
      defs.delete(id);
    },

    register(def) {
      const existing = defs.get(def.id);
      if (existing && existing !== def)
        throw new Error(`another command is already registered as "${def.id}"`);
      defs.set(def.id, def as CommandDef<unknown>);
    },

    issue(command, input, issueOptions = {}) {
      const resolved = resolve(command as CommandDef<unknown> | string);
      if (!resolved.ok) return resolved;
      const def = resolved.value;
      const actor = issueOptions.actor ?? LOCAL;

      const { value: args, issues } = parse(def.args, input);
      if (issues.length > 0) {
        const where = issues.map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message));
        return err(`${def.id}: ${where.join("; ")}`);
      }
      const allowed = gate.authorize(actor, def, args);
      if (!allowed.ok) return allowed;

      const applied = run(def, args, actor);
      if (!applied.ok) return applied;
      record(actor, "do", def.id, args);

      const { undo, redo } = stacksOf(actor);
      redo.length = 0;
      const undoStep = applied.value;
      if (!undoStep) return ok(undefined);
      const last = undo.at(-1);
      if (issueOptions.group !== undefined && last?.group === issueOptions.group && last.def === def) {
        last.args = args; // merged: keep the first undo (state before the drag), redo goes to the latest args
        return ok(undefined);
      }
      undo.push({ seq: entries.length, def, args, undo: undoStep, group: issueOptions.group });
      if (undo.length > maxUndo) undo.shift();
      return ok(undefined);
    },

    undo(actor = LOCAL) {
      const { undo, redo } = stacksOf(actor);
      const step = undo.pop();
      if (!step) return err("nothing to undo");
      try {
        step.undo();
      } catch (error) {
        return err(`undo of ${step.def.id} failed: ${describe(error)}`);
      }
      redo.push(step);
      record(actor, "undo", step.def.id, step.args);
      return ok(undefined);
    },

    redo(actor = LOCAL) {
      const { undo, redo } = stacksOf(actor);
      const step = redo.pop();
      if (!step) return err("nothing to redo");
      const applied = run(step.def, step.args, actor);
      if (!applied.ok) return applied;
      if (applied.value) undo.push({ ...step, undo: applied.value });
      record(actor, "redo", step.def.id, step.args);
      return ok(undefined);
    },

    setAuthorize(authorize) {
      gate.authorize = authorize ?? options.authorize ?? (() => ok(undefined));
    },

    list: () => [...defs.values()],

    batch(label, work, actor = LOCAL) {
      const end = this.startBatch(label, actor);
      try {
        return work();
      } finally {
        end();
      }
    },

    startBatch(label, actor = LOCAL) {
      const stack = stacksOf(actor).undo;
      const start = stack.length;
      return () => {
        const inner = stack.splice(Math.min(start, stack.length));
        if (inner.length === 0) return;
        const steps = inner.map((step) => ({ def: step.def, args: step.args }));
        const undoAll = (undos: readonly Undo[]) => () => {
          for (let i = undos.length - 1; i >= 0; i--) undos[i]?.();
        };
        const def: CommandDef<unknown> = {
          id: BATCH,
          args: s.json(),
          apply(_, ctx) {
            const undos: Undo[] = [];
            for (const step of steps) {
              const undo = step.def.apply(step.args, ctx);
              if (undo) undos.push(undo);
            }
            return undoAll(undos);
          },
        };
        const args = { label, commands: steps.map((step) => ({ command: step.def.id, args: step.args })) };
        stack.push({
          seq: inner[0]?.seq ?? entries.length,
          def,
          args,
          undo: undoAll(inner.map((step) => step.undo)),
          group: undefined,
        });
      };
    },

    canUndo: (actor = LOCAL) => stacksOf(actor).undo.length > 0,
    canRedo: (actor = LOCAL) => stacksOf(actor).redo.length > 0,
    history: (actor = LOCAL) =>
      stacksOf(actor).undo.map((step) => ({ seq: step.seq, command: step.def.id, args: step.args })),
    journal: () => entries,
  };
}
