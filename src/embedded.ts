import { err, ok, type ProjectFs } from "@sq/sim-core";
import { type MetaMain, sha256, verifyMeta } from "@sq/sim-plugin-publish";

/** Where an exported game keeps its release: next to the player app (scripts/export-game.ts). */
const GAME = "game/";

/**
 * The game an exported player build carries (plan P7.11): its meta-main and files, read-only. Every file is checked
 * against its hash when read, so a changed file is refused instead of played.
 */
export async function loadEmbeddedGame(): Promise<
  { fs: ProjectFs; meta: MetaMain; signed: boolean } | undefined
> {
  let meta: MetaMain;
  try {
    const response = await fetch(`${GAME}main.meta.json`);
    if (!response.ok) return undefined;
    meta = (await response.json()) as MetaMain;
  } catch {
    return undefined;
  }
  const hashes = new Map(meta.assets.map((asset) => [asset.src, asset.hash]));
  const fs: ProjectFs = {
    async read(path) {
      const hash = hashes.get(path);
      if (!hash) return err(`${path} isn't part of this game`);
      const response = await fetch(`${GAME}${path}`);
      if (!response.ok) return err(`${path}: ${response.status}`);
      const text = await response.text();
      return (await sha256(text)) === hash
        ? ok(text)
        : err(`${path} has been changed since the game was published`);
    },
    async write() {
      return err("this game's files are read-only");
    },
    async list(folder) {
      const prefix = folder && !folder.endsWith("/") ? `${folder}/` : folder;
      return ok([...hashes.keys()].filter((path) => path.startsWith(prefix)));
    },
  };
  return { fs, meta, signed: await verifyMeta(meta) };
}
