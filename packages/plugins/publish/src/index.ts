import type { PluginEntry } from "@sq/sim-core";

/**
 * Publishing and game identity (P7.10, P7.10b): packages with hashes, signed beta/live meta-mains, game god
 * approval, rollback, atomic updates and the join handshake. A library: the GM app, region servers and player
 * builds all use it.
 */
export {
  type Approver,
  atomicUpdate,
  type BetaEntry,
  createPublisher,
  type PublisherOptions,
} from "./channels.ts";
export { createGameKeys, type GameKeys, sha256, sign, verify } from "./crypto.ts";
export {
  canonical,
  forkMeta,
  type GameIdentity,
  identityOf,
  type JoinOutcome,
  joinOutcome,
  type MetaAsset,
  type MetaMain,
  metaHash,
  signMeta,
  verifyMeta,
} from "./meta.ts";
export { assetOf, checkPackage, makePackage, type Package, type PackageManifest } from "./pkg.ts";

/** The Publish panel (game master): game key, publish to beta, approve, roll back. */
export const publishPlugin: PluginEntry = {
  manifest: { id: "publish", version: "0.1.0", runs: "client", gmOnly: true },
  load: async () => (await import("./plugin.tsx")).publishModule,
};
