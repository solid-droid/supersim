/**
 * Exports a game for players (plan P7.11): the player build with the game's live release next to it.
 *   bun scripts/export-game.ts --project data/supersim/main [--out dist-game/<name>] [--skip-build]
 *
 * The release must be published and approved first (Publish panel): the export takes the signed live meta-main
 * (publish/live.meta.json) and exactly the files it lists, checking each one's hash. The result is a folder any
 * static web server can serve (installers for Windows and Android wrap it later, with Tauri).
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { type MetaMain, sha256, verifyMeta } from "@sq/sim-plugin-publish";
import { checkPlayerBundle } from "./check-player-bundle.ts";

const option = (name: string) => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const app = resolve(import.meta.dir, "..");
const root = app;
const project = resolve(root, option("project") ?? fail("say which project: --project data/supersim/main"));
const metaPath = join(project, "publish/live.meta.json");
if (!existsSync(metaPath))
  fail(`${metaPath} doesn't exist: publish a release and approve it first (Publish panel)`);
const meta = JSON.parse(readFileSync(metaPath, "utf8")) as MetaMain;
if (!(await verifyMeta(meta)))
  fail("the live release isn't signed by its game: approve it again from the Publish panel");
const out = resolve(root, option("out") ?? `dist-game/${meta.game}`);

if (!process.argv.includes("--skip-build")) {
  const built = spawnSync("bunx", ["vite", "build", "--outDir", "dist-player"], {
    cwd: app,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, VITE_SIM_BUILD: "player" },
  });
  if (built.status !== 0) fail("the player build failed");
}
const player = join(app, "dist-player");
const leaks = checkPlayerBundle(player);
if (leaks.length) fail(`the player build carries builder code:\n  ${leaks.join("\n  ")}`);

rmSync(out, { recursive: true, force: true });
cpSync(player, out, { recursive: true });
for (const asset of meta.assets) {
  const from = join(project, asset.src);
  if (!existsSync(from)) fail(`${asset.src} is in the release but not in the project`);
  const text = readFileSync(from, "utf8");
  if ((await sha256(text)) !== asset.hash)
    fail(`${asset.src} changed since the release was approved: publish again`);
  const to = join(out, "game", asset.src);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, text);
}
writeFileSync(join(out, "game/main.meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
console.log(`exported ${meta.game} ${meta.version} (${meta.assets.length} files) to ${out}`);
