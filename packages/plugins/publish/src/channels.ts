/**
 * The beta → review → live pipeline (architecture §16.3), kept as files under `publish/` in the project:
 *   publish/beta/<id>@<version>.json   packages waiting for review (with their state and notes)
 *   publish/live.meta.json             the signed live meta-main
 *   publish/releases/<version>.json    every signed release (rollback goes to the parent)
 * Only a game god approves; approving signs a new live meta-main with the game's key.
 */
import { err, ok, type ProjectFs, type Result } from "@sq/sim-core";
import { type MetaAsset, type MetaMain, metaHash, signMeta, verifyMeta } from "./meta.ts";
import { assetOf, checkPackage, type Package } from "./pkg.ts";

export interface BetaEntry {
  readonly pkg: Package;
  readonly state: "waiting" | "approved" | "rejected" | "withdrawn";
  readonly notes: string;
  readonly submitted: number;
}

export interface Approver {
  readonly name: string;
  readonly role: string;
  /** The game's private key (only game gods hold it). */
  readonly privateKey: string;
}

export interface PublisherOptions {
  readonly fs: ProjectFs;
  readonly game: string;
  readonly gameKey: string;
  readonly now?: () => number;
  /** Largest package accepted (characters). */
  readonly maxSize?: number;
}

const betaPath = (pkg: Package) => `publish/beta/${pkg.manifest.id}@${pkg.manifest.version}.json`;
const bump = (version: string) => {
  const parts = version.split(".").map(Number);
  parts[2] = (parts[2] ?? 0) + 1;
  return parts.map((n) => (Number.isFinite(n) ? n : 0)).join(".");
};

export function createPublisher(options: PublisherOptions) {
  const { fs } = options;
  const now = options.now ?? Date.now;
  const readJson = async <T>(path: string): Promise<T | undefined> => {
    const text = await fs.read(path);
    return text.ok ? (JSON.parse(text.value) as T) : undefined;
  };
  const writeJson = (path: string, value: unknown) => fs.write(path, `${JSON.stringify(value, null, 2)}\n`);

  /** Automated checks before review: intact, not too big, no builder plugins asked for by players. */
  const review = async (pkg: Package): Promise<string[]> => {
    const issues = await checkPackage(pkg);
    const size = Object.values(pkg.files).reduce((sum, text) => sum + text.length, 0);
    if (size > (options.maxSize ?? 20_000_000)) issues.push(`too big (${size} characters)`);
    if (!/^\d+\.\d+\.\d+$/.test(pkg.manifest.version)) issues.push("version must look like 1.2.3");
    return issues;
  };

  const live = () => readJson<MetaMain>("publish/live.meta.json");

  return {
    review,
    live,
    /** Sends a package to beta (automated checks first). */
    async publishBeta(pkg: Package): Promise<Result<void, string>> {
      const issues = await review(pkg);
      if (issues.length) return err(issues.join("; "));
      const entry: BetaEntry = { pkg, state: "waiting", notes: "", submitted: now() };
      return writeJson(betaPath(pkg), entry);
    },
    async beta(): Promise<BetaEntry[]> {
      const listed = await fs.list("publish/beta");
      if (!listed.ok) return [];
      const entries = await Promise.all(listed.value.map((path) => readJson<BetaEntry>(path)));
      return entries.filter((e): e is BetaEntry => e !== undefined).sort((a, b) => b.submitted - a.submitted);
    },
    async reject(pkg: Package, notes: string): Promise<Result<void, string>> {
      return writeJson(betaPath(pkg), {
        ...(await readJson<BetaEntry>(betaPath(pkg))),
        state: "rejected",
        notes,
      });
    },
    async withdraw(pkg: Package): Promise<Result<void, string>> {
      return writeJson(betaPath(pkg), { ...(await readJson<BetaEntry>(betaPath(pkg))), state: "withdrawn" });
    },
    /**
     * A game god approves: the package's files become the next live release. Assets keep their version when their
     * hash didn't change, and go up by one when it did.
     */
    async approve(pkg: Package, by: Approver): Promise<Result<MetaMain, string>> {
      if (by.role !== "god") return err("only a game god can approve a release");
      const issues = await review(pkg);
      if (issues.length) return err(issues.join("; "));
      const previous = await live();
      const before = new Map(previous?.assets.map((asset) => [asset.id, asset]) ?? []);
      const assets: MetaAsset[] = pkg.manifest.files.map((file) => {
        const { id, kind } = assetOf(file.path);
        const old = before.get(id);
        const version = !old ? "1" : old.hash === file.hash ? old.version : String(Number(old.version) + 1);
        return { id, kind, version, hash: file.hash, src: file.path };
      });
      const meta: MetaMain = {
        game: options.game,
        version: previous ? bump(previous.version) : "1.0.0",
        channel: "live",
        plugins: pkg.manifest.plugins,
        assets,
        ...(previous ? { parent: previous.version } : {}),
        gameKey: options.gameKey,
      };
      const signed = await signMeta(meta, by.privateKey);
      if (!(await verifyMeta(signed))) return err("that key isn't this game's key");
      for (const [path, text] of Object.entries(pkg.files)) {
        const written = await fs.write(path, text);
        if (!written.ok) return written;
      }
      await writeJson(`publish/releases/${signed.version}.json`, signed);
      await writeJson("publish/live.meta.json", signed);
      await writeJson(betaPath(pkg), { ...(await readJson<BetaEntry>(betaPath(pkg))), state: "approved" });
      return ok(signed);
    },
    /** Points live back at the release before it (one step). */
    async rollback(): Promise<Result<MetaMain, string>> {
      const current = await live();
      if (!current?.parent) return err("there is no earlier release to go back to");
      const parent = await readJson<MetaMain>(`publish/releases/${current.parent}.json`);
      if (!parent || !(await verifyMeta(parent))) return err("the earlier release is missing or not signed");
      await writeJson("publish/live.meta.json", parent);
      return ok(parent);
    },
    metaHash,
  };
}

/**
 * Switches to a new release only when everything checks out (architecture §5.4): its signature, then every asset
 * fetched and matching its hash. Until then the current release stays in use.
 */
export async function atomicUpdate(
  current: MetaMain | undefined,
  next: MetaMain,
  fetchText: (src: string) => Promise<string | undefined>,
  hash: (text: string) => Promise<string>,
): Promise<Result<{ meta: MetaMain; files: Record<string, string> }, string>> {
  if (current && current.gameKey !== next.gameKey) return err("that release is for a different game");
  if (!(await verifyMeta(next))) return err("that release isn't signed by the game");
  const unchanged = new Map(current?.assets.map((a) => [a.id, a.hash]) ?? []);
  const files: Record<string, string> = {};
  for (const asset of next.assets) {
    if (asset.lazy || unchanged.get(asset.id) === asset.hash) continue; // cached or fetched when needed
    const text = await fetchText(asset.src);
    if (text === undefined) return err(`couldn't fetch ${asset.src}`);
    if ((await hash(text)) !== asset.hash) return err(`${asset.src} doesn't match its hash`);
    files[asset.src] = text;
  }
  return ok({ meta: next, files });
}
