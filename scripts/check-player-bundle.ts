/**
 * The player bundle check (plan P7.11): a player build must not contain game master tools or the code compiler.
 *   bun apps/supersim/scripts/check-player-bundle.ts [apps/supersim/dist-player]
 * Exits 1 and lists what it found when something slipped in.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Text that only appears in builder code (option ids and libraries of the game master build). */
const BUILDER_MARKERS: readonly [label: string, marker: RegExp][] = [
  ["game master tools (inspector)", /gm\.inspector/],
  ["Work Bench", /workbench\.bench/],
  ["Brush code editor", /workbench\.code/],
  ["Player View", /players\.view/],
  ["Publish panel", /publish\.releases/],
  ["assistant", /assistant\.chat|"assistant",version/],
  ["file browser", /files\.browser|"files",version/],
  ["code compiler (sucrase)", /sucrase|Sucrase/],
  ["brush compiler", /a brush can import @sq\/brush-kit/],
  ["code editor (CodeMirror)", /@codemirror|cm-editor/],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

export function checkPlayerBundle(dir: string): string[] {
  const found: string[] = [];
  for (const path of files(dir).filter((p) => p.endsWith(".js"))) {
    const text = readFileSync(path, "utf8");
    for (const [label, marker] of BUILDER_MARKERS) if (marker.test(text)) found.push(`${label} in ${path}`);
  }
  return found;
}

if (import.meta.main) {
  const dir = process.argv[2] ?? join(import.meta.dir, "../dist-player");
  const found = checkPlayerBundle(dir);
  if (found.length) {
    console.error(`The player build carries builder code:\n  ${found.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`player bundle ok: no game master tools or compiler (${dir})`);
}
