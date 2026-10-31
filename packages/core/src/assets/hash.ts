/// <reference path="../runtime.d.ts" />

/** SHA-256 of a file's text, written `sha256:<hex>` as in the meta-main (architecture §5.4). */
export async function contentHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `sha256:${hex}`;
}
