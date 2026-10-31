import type { Fields, StructValue } from "@sq/sim-schema";
import {
  addComponent,
  addEntity,
  commitRemovals,
  createWorld as createEcsWorld,
  type Query as EcsQuery,
  getEntityComponents,
  hasComponent,
  registerQuery,
  removeComponent,
  removeEntity,
} from "bitecs";
import { type ComponentDef, ComponentStorage, type Store } from "./component.ts";
import { createUlidSource, type Eid, type Uid } from "./uid.ts";

/** Who decides an entity's state over the network: this device, the server, or a peer / player id. */
export type Authority = "local" | "server" | (string & {});

export interface Query {
  /**
   * Entities that have every queried component. The same array is returned every call (no allocation);
   * loop over it with a plain `for` and don't keep it across frames.
   */
  entities(): Readonly<ArrayLike<Eid>>;
}

export interface World {
  create(uid?: Uid): Eid;
  destroy(eid: Eid): void;
  exists(eid: Eid): boolean;
  /** Every live entity (not for per-frame code: it builds a list). */
  all(): readonly Eid[];
  /** Number of live entities. */
  readonly count: number;

  uidOf(eid: Eid): Uid;
  eidOf(uid: Uid): Eid | undefined;
  authorityOf(eid: Eid): Authority;
  setAuthority(eid: Eid, authority: Authority): void;

  add<F extends Fields>(eid: Eid, def: ComponentDef<F>, init?: Partial<StructValue<F>>): void;
  remove<F extends Fields>(eid: Eid, def: ComponentDef<F>): void;
  has<F extends Fields>(eid: Eid, def: ComponentDef<F>): boolean;
  /** A copy of the component's values. For tools and UI; systems use `store` instead. */
  get<F extends Fields>(eid: Eid, def: ComponentDef<F>): StructValue<F>;
  set<F extends Fields>(eid: Eid, def: ComponentDef<F>, patch: Partial<StructValue<F>>): void;
  /** Direct column access for systems: `world.store(Wall).height[eid]`. Read it at the start of each run. */
  store<F extends Fields>(def: ComponentDef<F>): Store<F>;
  /** A cached query; build it once (e.g. when a plugin starts) and call `entities()` every frame. */
  query(...defs: ComponentDef<Fields>[]): Query;
}

export interface WorldOptions {
  /** Starting size of the typed arrays; they double when needed. */
  readonly capacity?: number;
  /** Source of new uids; injectable for deterministic tests and replays. */
  readonly newUid?: () => Uid;
}

export function createWorld(options: WorldOptions = {}): World {
  const ecs = createEcsWorld();
  const capacity = options.capacity ?? 1024;
  const newUid = options.newUid ?? createUlidSource();

  const uids: (Uid | undefined)[] = [];
  const eids = new Map<Uid, Eid>();
  const authorities: (Authority | undefined)[] = [];
  const storages = new Map<ComponentDef<Fields>, ComponentStorage<Fields>>();
  const names = new Set<string>();
  const queries = new Map<string, Query>();

  const storageOf = <F extends Fields>(def: ComponentDef<F>): ComponentStorage<F> => {
    let storage = storages.get(def);
    if (!storage) {
      // Names identify components in files, queries and the network, so two definitions can't share one.
      if (names.has(def.name)) throw new Error(`another component is already named "${def.name}"`);
      names.add(def.name);
      storage = new ComponentStorage(def, capacity);
      storages.set(def, storage);
    }
    return storage as unknown as ComponentStorage<F>;
  };

  const exists = (eid: Eid) => uids[eid] !== undefined;
  const assertExists = (eid: Eid) => {
    if (!exists(eid)) throw new Error(`entity ${eid} does not exist`);
  };

  return {
    create(uid = newUid()) {
      if (eids.has(uid)) throw new Error(`uid ${uid} is already in use`);
      const eid = addEntity(ecs);
      uids[eid] = uid;
      eids.set(uid, eid);
      authorities[eid] = "local";
      return eid;
    },

    destroy(eid) {
      const uid = uids[eid];
      if (uid === undefined) return;
      for (const storage of getEntityComponents(ecs, eid) as ComponentStorage<Fields>[]) storage.clear(eid);
      removeEntity(ecs, eid);
      eids.delete(uid);
      uids[eid] = undefined;
      authorities[eid] = undefined;
    },

    exists,

    all: () => [...eids.values()],

    get count() {
      return eids.size;
    },

    uidOf(eid) {
      const uid = uids[eid];
      if (uid === undefined) throw new Error(`entity ${eid} does not exist`);
      return uid;
    },

    eidOf: (uid) => eids.get(uid),

    authorityOf(eid) {
      assertExists(eid);
      return authorities[eid] ?? "local";
    },

    setAuthority(eid, authority) {
      assertExists(eid);
      authorities[eid] = authority;
    },

    add(eid, def, init) {
      assertExists(eid);
      const storage = storageOf(def);
      storage.reserve(eid);
      storage.write(eid, { ...def.schema.default(), ...init });
      addComponent(ecs, eid, storage);
    },

    remove(eid, def) {
      const storage = storages.get(def);
      if (!storage || !hasComponent(ecs, eid, storage)) return;
      removeComponent(ecs, eid, storage);
      storage.clear(eid);
    },

    has(eid, def) {
      const storage = storages.get(def);
      return storage !== undefined && exists(eid) && hasComponent(ecs, eid, storage);
    },

    get(eid, def) {
      if (!this.has(eid, def)) throw new Error(`entity ${eid} has no ${def.name}`);
      return storageOf(def).read(eid);
    },

    set(eid, def, patch) {
      if (!this.has(eid, def)) throw new Error(`entity ${eid} has no ${def.name}`);
      storageOf(def).write(eid, patch);
    },

    store: (def) => storageOf(def).store,

    query(...defs) {
      const key = defs.map((def) => def.name).join("+");
      let cached = queries.get(key);
      if (!cached) {
        const ecsQuery: EcsQuery = registerQuery(
          ecs,
          defs.map((def) => storageOf(def)),
        );
        cached = {
          entities() {
            commitRemovals(ecs);
            return ecsQuery.dense;
          },
        };
        queries.set(key, cached);
      }
      return cached;
    },
  };
}
