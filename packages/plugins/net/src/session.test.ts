import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createClient, createServer } from "./net.ts";
import { type Claims, verifyToken } from "./session.ts";
import { createMemoryLink } from "./transport.ts";

const base64Url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** Signs tokens the way the hub does (sim-hub-ext): base64url(json).base64url(ed25519 over that text). */
async function fakeHub() {
  const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const publicKey = base64Url(await crypto.subtle.exportKey("raw", keys.publicKey));
  const sign = async (claims: Claims) => {
    const payload = base64Url(new TextEncoder().encode(JSON.stringify(claims)));
    const signature = await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(payload));
    return `${payload}.${base64Url(signature)}`;
  };
  return { publicKey, sign };
}

const ana: Claims = { account: "acc-ana", name: "Ana", roles: ["builder"], exp: Date.now() + 60_000 };
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("sessions", () => {
  it("checks the signature and the expiry", async () => {
    const hub = await fakeHub();
    const token = await hub.sign(ana);
    expect((await verifyToken(hub.publicKey, token))?.name).toBe("Ana");
    expect(await verifyToken(hub.publicKey, `${token.slice(0, 5)}x${token.slice(6)}`)).toBeUndefined();
    expect(await verifyToken(hub.publicKey, token, ana.exp + 1)).toBeUndefined();
    expect(await verifyToken((await fakeHub()).publicKey, token)).toBeUndefined(); // another hub's key
  });

  it("a server that checks tokens runs commands only for logged-in players, as their account", async () => {
    const hub = await fakeHub();
    const server = createTestKernel();
    const joined: string[] = [];
    const host = createServer(server, {
      verify: (token) => verifyToken(hub.publicKey, token),
      onJoin: (actor, claims) => joined.push(claims ? `+${actor}` : `-${actor}`),
    });
    const good = createMemoryLink(0);
    const bad = createMemoryLink(0);
    host.connect("c1", good.b);
    host.connect("c2", bad.b);
    const player = createClient(createTestKernel(), good.a, { token: await hub.sign(ana) });
    const stranger = createClient(createTestKernel(), bad.a, { token: "forged.token" });
    good.advance(1);
    bad.advance(1);
    await settle();
    good.advance(1);
    bad.advance(1);
    expect(player.me()).toEqual({ account: "acc-ana", name: "Ana", roles: ["builder"] });
    expect(stranger.me()).toBeUndefined();
    expect(stranger.rejected().at(-1)).toMatch(/log in/);
    host.disconnect("c1");
    expect(joined).toEqual(["+acc-ana", "-acc-ana"]);
  });

  it("relays presence (where a game master is, what they hold) to the others only", async () => {
    const server = createTestKernel();
    const host = createServer(server);
    const links = [createMemoryLink(0), createMemoryLink(0)] as const;
    host.connect("a", links[0].b);
    host.connect("b", links[1].b);
    const seen: { a: string[]; b: string[] } = { a: [], b: [] };
    const a = createClient(createTestKernel(), links[0].a, { onPresence: (p) => seen.a.push(p.actor) });
    createClient(createTestKernel(), links[1].a, {
      onPresence: (p) => seen.b.push(`${p.actor}:${p.selected}`),
    });
    a.presence([1, 2, 3], ["wall-1"]);
    for (const link of links) link.advance(1);
    for (const link of links) link.advance(1);
    expect(seen.b).toEqual(["a:wall-1"]);
    expect(seen.a).toEqual([]);
  });
});
