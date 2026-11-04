/**
 * Packages (architecture §16.3): what a game master publishes. The project's files (text: settings, worlds,
 * brushes, compiled code) with a manifest that lists each file's sha256, so anyone can check nothing changed.
 */
import { sha256 } from "./crypto.ts";

export interface PackageManifest {
  readonly id: string;
  readonly version: string;
  readonly author: string;
  readonly note: string;
  readonly plugins: Readonly<Record<string, string>>;
  readonly files: readonly { readonly path: string; readonly hash: string; readonly size: number }[];
}

export interface Package {
  readonly manifest: PackageManifest;
  readonly files: Readonly<Record<string, string>>;
}

export async function makePackage(
  info: Omit<PackageManifest, "files">,
  files: Readonly<Record<string, string>>,
): Promise<Package> {
  const paths = Object.keys(files).sort();
  const listed = await Promise.all(
    paths.map(async (path) => ({
      path,
      hash: await sha256(files[path] ?? ""),
      size: (files[path] ?? "").length,
    })),
  );
  return { manifest: { ...info, files: listed }, files };
}

/** Problems with a package: missing, changed or unlisted files. Empty when it's intact. */
export async function checkPackage(pkg: Package): Promise<string[]> {
  const issues: string[] = [];
  const listed = new Set(pkg.manifest.files.map((f) => f.path));
  for (const file of pkg.manifest.files) {
    const text = pkg.files[file.path];
    if (text === undefined) issues.push(`${file.path} is missing`);
    else if ((await sha256(text)) !== file.hash) issues.push(`${file.path} changed after packaging`);
  }
  for (const path of Object.keys(pkg.files))
    if (!listed.has(path)) issues.push(`${path} isn't in the manifest`);
  return issues;
}

/** `walls/mossy.wall.jsonc` → id `wall:mossy`, kind `wall` (the asset naming of architecture §5.4). */
export function assetOf(path: string): { readonly id: string; readonly kind: string } {
  const name = path.split("/").pop() ?? path;
  const parts = name.split(".");
  if (parts.length >= 3) {
    const kind = parts[parts.length - 2] ?? "file";
    return { id: `${kind}:${parts.slice(0, -2).join(".")}`, kind };
  }
  return { id: `file:${path}`, kind: "file" };
}
