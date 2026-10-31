/**
 * Serves an exported game folder (scripts/export-game.ts) on this machine, to try it as a player would.
 *   bun apps/supersim/scripts/serve-game.ts dist-game/<name> [--port 1473]
 */
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const dir = resolve(process.argv[2] ?? "dist-game");
const index = process.argv.indexOf("--port");
const port = Number(index >= 0 ? process.argv[index + 1] : 1473);

Bun.serve({
  port,
  fetch(request) {
    const path = decodeURIComponent(new URL(request.url).pathname);
    const file = join(dir, path === "/" ? "index.html" : path);
    if (!file.startsWith(dir) || !existsSync(file) || statSync(file).isDirectory())
      return new Response("not found", { status: 404 });
    return new Response(Bun.file(file));
  },
});
console.log(`serving ${dir} on http://localhost:${port}`);
