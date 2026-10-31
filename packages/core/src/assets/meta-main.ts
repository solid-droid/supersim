import { type Infer, s } from "@sq/sim-schema";

/** One asset in the meta-main index (architecture §5.4). Empty strings / lists mean "not set". */
export const AssetEntrySchema = s.struct({
  id: s.string(),
  kind: s.string(),
  /** Content version: goes up by one on every save that changes the file. */
  version: s.int(1, { min: 1 }),
  hash: s.string(),
  /** Local path (relative to the project) or URL. */
  src: s.string(),
  builtIn: s.bool(false),
  /** `id@version` of the asset this one was copied from. */
  copiedFrom: s.string(),
  deps: s.list(s.string()),
});

export type AssetEntry = Infer<typeof AssetEntrySchema>;

/** The meta-main file: one index of everything a game uses, with versions (plan §6.1). */
export const MetaMainSchema = s.struct({
  game: s.string(),
  version: s.string("0.1.0"),
  channel: s.enumOf(["local", "beta", "live"], "local"),
  app: s.struct({ min: s.string("0.0.0") }),
  plugins: s.record(s.string()),
  assets: s.list(AssetEntrySchema),
  parent: s.string(),
  gameKey: s.string(),
  signature: s.string(),
});

export type MetaMain = Infer<typeof MetaMainSchema>;

/** A save that changed an asset, kept in the asset's `*.history.jsonc` sidecar. */
export const HistoryRecordSchema = s.struct({
  version: s.int(1),
  hash: s.string(),
  author: s.string(),
  /** ISO 8601 time. */
  at: s.string(),
  note: s.string(),
});

export const HistorySchema = s.struct({ entries: s.list(HistoryRecordSchema) });

export type HistoryRecord = Infer<typeof HistoryRecordSchema>;

const isEmpty = (value: unknown) =>
  value === "" || value === false || (Array.isArray(value) && value.length === 0);

/** Drops "not set" fields so written files stay short; reading fills them back from the schema defaults. */
export function withoutEmpty<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => !isEmpty(field))) as Partial<T>;
}
