/** Hashes and ed25519 signatures with WebCrypto (browsers, Bun and Node alike): no dependencies. */

export const toBase64Url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> => {
  const padded = text
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};

const encoder = new TextEncoder();

/** `sha256:<hex>` of a text. */
export async function sha256(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
  return `sha256:${Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** A game's key pair: the public key is the game's identity, the private key signs its releases. */
export interface GameKeys {
  /** `ed25519-pub:<base64url raw key>` */
  readonly publicKey: string;
  /** pkcs8, base64url: keep it secret (it lets you publish as this game). */
  readonly privateKey: string;
}

export async function createGameKeys(): Promise<GameKeys> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  return {
    publicKey: `ed25519-pub:${toBase64Url(await crypto.subtle.exportKey("raw", pair.publicKey))}`,
    privateKey: toBase64Url(await crypto.subtle.exportKey("pkcs8", pair.privateKey)),
  };
}

export async function sign(privateKey: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("pkcs8", fromBase64Url(privateKey), { name: "Ed25519" }, false, [
    "sign",
  ]);
  return `ed25519:${toBase64Url(await crypto.subtle.sign("Ed25519", key, encoder.encode(text)))}`;
}

export async function verify(publicKey: string, signature: string, text: string): Promise<boolean> {
  if (!publicKey.startsWith("ed25519-pub:") || !signature.startsWith("ed25519:")) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      fromBase64Url(publicKey.slice("ed25519-pub:".length)),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      "Ed25519",
      key,
      fromBase64Url(signature.slice("ed25519:".length)),
      encoder.encode(text),
    );
  } catch {
    return false;
  }
}
