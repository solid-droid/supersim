import {
  type Fields,
  FORMAT_KEY,
  type Issue,
  parse,
  type StructSchema,
  type StructValue,
} from "@sq/sim-schema";
import type { ProjectFs } from "../platform.ts";
import { err, ok, type Result } from "../result.ts";
import { contentHash } from "./hash.ts";
import { writeJson } from "./json-writer.ts";
import { parseJsonc } from "./jsonc.ts";
import {
  type AssetEntry,
  AssetEntrySchema,
  type HistoryRecord,
  HistorySchema,
  type MetaMain,
  MetaMainSchema,
  withoutEmpty,
} from "./meta-main.ts";

/** A kind of asset: its file extension and schema, e.g. wall variants in `.wall.jsonc` files. */
export interface AssetKind<F extends Fields> {
  /** Kind name used in the meta-main, e.g. "wall-variant". */
  readonly id: string;
  readonly ext: string;
  readonly schema: StructSchema<F>;
}

export function defineAssetKind<F extends Fields>(kind: AssetKind<F>): AssetKind<F> {
  return kind;
}

export interface LoadedAsset<T> {
  readonly value: T;
  /** Problems found in the file; bad values were repaired (shown to the user as a card). */
  readonly issues: readonly Issue[];
  readonly entry: AssetEntry;
}

export interface SaveResult {
  readonly version: number;
  /** False when the content was identical, so nothing was written and the version stayed. */
  readonly changed: boolean;
}

export interface AssetStore {
  /** Reads the meta-main (a missing file starts an empty one). */
  open(): Promise<Result<void, string>>;
  entries(): readonly AssetEntry[];
  entry(id: string): AssetEntry | undefined;
  load<F extends Fields>(
    kind: AssetKind<F>,
    id: string,
  ): Promise<Result<LoadedAsset<StructValue<F>>, string>>;
  /**
   * Writes an asset. A new id creates the file at `<kind>/<name><ext>`. If the content changed, the version goes
   * up by one and a history record is added. Built-in assets are read-only.
   */
  save<F extends Fields>(
    kind: AssetKind<F>,
    id: string,
    value: StructValue<F>,
    options?: { note?: string },
  ): Promise<Result<SaveResult, string>>;
  /** "Make a copy": a new, editable asset that remembers what it was copied from. */
  copy(id: string, newId: string): Promise<Result<AssetEntry, string>>;
  history(id: string): Promise<readonly HistoryRecord[]>;
}

export interface AssetStoreOptions {
  readonly fs: ProjectFs;
  /** Who is saving (recorded in history). */
  readonly author: string;
  readonly now?: () => number;
  readonly metaPath?: string;
}

const historyPath = (src: string) => `${src.replace(/\.jsonc$/, "")}.history.jsonc`;
const nameOf = (id: string) => id.slice(id.indexOf(":") + 1);

export function createAssetStore(options: AssetStoreOptions): AssetStore {
  const { fs } = options;
  const now = options.now ?? Date.now;
  const metaPath = options.metaPath ?? "main.meta.jsonc";
  let meta: MetaMain = MetaMainSchema.default();
  /** Raw documents as last read, so keys this version doesn't know survive a save. */
  const raw = new Map<string, Record<string, unknown>>();

  const readDoc = async (path: string): Promise<Result<unknown, string>> => {
    const text = await fs.read(path);
    if (!text.ok) return text;
    const parsed = parseJsonc(text.value);
    if (!parsed.ok)
      return err(`${path}:${parsed.error.line}:${parsed.error.column}: ${parsed.error.message}`);
    return ok(parsed.value);
  };

  const writeMeta = () =>
    fs.write(
      metaPath,
      writeJson({ ...withoutEmpty(meta), assets: meta.assets.map((entry) => withoutEmpty(entry)) }),
    );

  const upsert = (entry: AssetEntry) => {
    const index = meta.assets.findIndex((other) => other.id === entry.id);
    if (index >= 0) meta.assets[index] = entry;
    else meta.assets.push(entry);
  };

  const store: AssetStore = {
    async open() {
      const doc = await readDoc(metaPath);
      if (!doc.ok) {
        meta = MetaMainSchema.default();
        return ok(undefined);
      }
      const { value, issues } = parse(MetaMainSchema, doc.value);
      meta = value;
      return issues.length === 0
        ? ok(undefined)
        : err(`${metaPath}: ${issues.map((i) => `${i.path} ${i.message}`).join("; ")}`);
    },

    entries: () => meta.assets,

    entry: (id) => meta.assets.find((entry) => entry.id === id),

    async load(kind, id) {
      const entry = store.entry(id);
      if (!entry) return err(`no asset "${id}" in ${metaPath}`);
      if (entry.kind !== kind.id) return err(`"${id}" is a ${entry.kind}, not a ${kind.id}`);
      const doc = await readDoc(entry.src);
      if (!doc.ok) return doc;
      if (typeof doc.value === "object" && doc.value !== null)
        raw.set(id, doc.value as Record<string, unknown>);
      const { value, issues } = parse(kind.schema, doc.value);
      return ok({ value, issues, entry });
    },

    async save(kind, id, value, saveOptions = {}) {
      const existing = store.entry(id);
      if (existing?.builtIn) return err(`"${id}" is built in and read-only; make a copy to change it`);
      const src = existing?.src ?? `${kind.id}/${nameOf(id)}${kind.ext}`;

      // Known fields in schema order, then any keys from a newer version of the file, kept as they were.
      const previous = raw.get(id) ?? {};
      const unknown = Object.fromEntries(
        Object.entries(previous).filter(([key]) => !(key in kind.schema.fields) && key !== FORMAT_KEY),
      );
      const doc = { [FORMAT_KEY]: kind.schema.meta.version ?? 1, ...value, ...unknown };
      const text = writeJson(doc);
      const hash = await contentHash(text);
      if (existing && existing.hash === hash) return ok({ version: existing.version, changed: false });

      const version = existing ? existing.version + 1 : 1;
      const written = await fs.write(src, text);
      if (!written.ok) return written;
      raw.set(id, doc);

      const record: HistoryRecord = {
        version,
        hash,
        author: options.author,
        at: new Date(now()).toISOString(),
        note: saveOptions.note ?? "",
      };
      const past = await store.history(id);
      const historyWritten = await fs.write(historyPath(src), writeJson({ entries: [...past, record] }));
      if (!historyWritten.ok) return historyWritten;

      upsert({ ...AssetEntrySchema.default(), ...existing, id, kind: kind.id, src, version, hash });
      const metaWritten = await writeMeta();
      return metaWritten.ok ? ok({ version, changed: true }) : metaWritten;
    },

    async copy(id, newId) {
      const source = store.entry(id);
      if (!source) return err(`no asset "${id}" to copy`);
      if (store.entry(newId)) return err(`"${newId}" already exists`);
      const text = await fs.read(source.src);
      if (!text.ok) return text;
      const ext = source.src.slice(source.src.indexOf("."));
      const src = `${source.kind}/${nameOf(newId)}${ext}`;
      const written = await fs.write(src, text.value);
      if (!written.ok) return written;
      const entry: AssetEntry = {
        ...source,
        id: newId,
        src,
        version: 1,
        builtIn: false,
        copiedFrom: `${id}@${source.version}`,
      };
      upsert(entry);
      const metaWritten = await writeMeta();
      return metaWritten.ok ? ok(entry) : metaWritten;
    },

    async history(id) {
      const entry = store.entry(id);
      if (!entry) return [];
      const doc = await readDoc(historyPath(entry.src));
      return doc.ok ? parse(HistorySchema, doc.value).value.entries : [];
    },
  };
  return store;
}
