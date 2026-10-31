/** What a hub session token says (signed by the hub: crates/supersim/sim-hub-ext). */
export interface Claims {
  readonly account: string;
  readonly name: string;
  readonly roles: readonly string[];
  readonly exp: number;
}

const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> => {
  const padded = text
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};

/**
 * Checks a session token with the hub's public key (base64url ed25519), the way region servers do (plan P7.1):
 * the signature, then the expiry. Undefined when it doesn't hold.
 */
export async function verifyToken(
  publicKey: string,
  token: string,
  now = Date.now(),
): Promise<Claims | undefined> {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return undefined;
  try {
    const key = await crypto.subtle.importKey("raw", fromBase64Url(publicKey), { name: "Ed25519" }, false, [
      "verify",
    ]);
    const valid = await crypto.subtle.verify(
      "Ed25519",
      key,
      fromBase64Url(signature),
      new TextEncoder().encode(payload),
    );
    if (!valid) return undefined;
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as Claims;
    return claims.exp > now ? claims : undefined;
  } catch {
    return undefined;
  }
}
