/**
 * The meta-main file (architecture §5.4): the index of a game release. Every asset with its version and hash, the
 * plugins it needs, the release it came from (`parent`, for rollback), the game's identity (`gameKey`) and a game
 * god's signature over all of it.
 */
import { sha256, sign, verify } from "./crypto.ts";

export interface MetaAsset {
  readonly id: string;
  readonly kind: string;
  readonly version: string;
  readonly hash: string;
  /** Local path in the project (or a URL for cloud assets). */
  readonly src: string;
  readonly lazy?: string;
}

export interface MetaMain {
  readonly game: string;
  readonly version: string;
  readonly channel: "live" | "beta";
  readonly app?: { readonly min: string };
  readonly plugins: Readonly<Record<string, string>>;
  readonly assets: readonly MetaAsset[];
  readonly worlds?: readonly { readonly id: string; readonly src: string }[];
  readonly parent?: string;
  readonly gameKey: string;
  readonly signature?: string;
}

/** The text that is hashed and signed: keys sorted at every level, without the signature. */
export function canonical(value: unknown): string {
  const sorted = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sorted);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.keys(v)
          .filter((key) => key !== "signature" && (v as Record<string, unknown>)[key] !== undefined)
          .sort()
          .map((key) => [key, sorted((v as Record<string, unknown>)[key])]),
      );
    return v;
  };
  return JSON.stringify(sorted(value));
}

export const metaHash = (meta: MetaMain) => sha256(canonical(meta));

export async function signMeta(meta: MetaMain, privateKey: string): Promise<MetaMain> {
  return { ...meta, signature: await sign(privateKey, canonical(meta)) };
}

/** Signed by the game's own key, and nothing changed since. */
export const verifyMeta = (meta: MetaMain) =>
  meta.signature ? verify(meta.gameKey, meta.signature, canonical(meta)) : Promise.resolve(false);

/** Who a peer says it is when joining (plan P7.10b). */
export interface GameIdentity {
  readonly gameKey: string;
  readonly version: string;
  readonly metaHash: string;
}

export const identityOf = async (meta: MetaMain): Promise<GameIdentity> => ({
  gameKey: meta.gameKey,
  version: meta.version,
  metaHash: await metaHash(meta),
});

export type JoinOutcome =
  | { readonly kind: "join" }
  | { readonly kind: "update"; readonly to: string }
  | { readonly kind: "refuse"; readonly reason: string }
  | { readonly kind: "local-only"; readonly reason: string };

/**
 * What a live server does with someone joining: same game and release → join; same game, another release → update
 * first; another game (a fork, or a different one with the same name) → refuse; unsigned or tampered → only a local
 * or private game master session.
 */
export function joinOutcome(server: GameIdentity, client: GameIdentity, clientSigned: boolean): JoinOutcome {
  if (!clientSigned)
    return { kind: "local-only", reason: "this copy of the game isn't signed: play it locally" };
  if (client.gameKey !== server.gameKey)
    return { kind: "refuse", reason: "this server runs a different game" };
  if (client.metaHash !== server.metaHash) return { kind: "update", to: server.version };
  return { kind: "join" };
}

/** A fork is a new game: a new key, no parent, the same content (the caller signs it with the new key). */
export const forkMeta = (meta: MetaMain, game: string, gameKey: string): MetaMain => {
  const { signature: _signature, parent: _parent, ...rest } = meta;
  return { ...rest, game, gameKey, version: "0.1.0" };
};
