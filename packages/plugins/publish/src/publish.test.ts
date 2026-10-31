import { createMemoryFs } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import {
  atomicUpdate,
  createGameKeys,
  createPublisher,
  forkMeta,
  identityOf,
  joinOutcome,
  type MetaMain,
  makePackage,
  sha256,
  signMeta,
  verifyMeta,
} from "./index.ts";

const info = (version: string) => ({
  id: "glade",
  version,
  author: "ana",
  note: "",
  plugins: { wall: "0.1.0" },
});

async function setup() {
  const keys = await createGameKeys();
  const fs = createMemoryFs({});
  const publisher = createPublisher({ fs, game: "glade-of-echoes", gameKey: keys.publicKey, now: () => 1 });
  const god = { name: "ana", role: "god", privateKey: keys.privateKey };
  return { keys, fs, publisher, god };
}

describe("publishing", () => {
  it("a wall variant goes local → beta → approved → live; rollback works", async () => {
    const { fs, publisher, god } = await setup();
    const v1 = await makePackage(info("0.1.0"), { "walls/mossy.wall.jsonc": '{ "height": 1.2 }' });
    expect((await publisher.publishBeta(v1)).ok).toBe(true);
    expect((await publisher.beta())[0]?.state).toBe("waiting");
    // A builder can't approve; a game god can.
    expect((await publisher.approve(v1, { ...god, role: "builder" })).ok).toBe(false);
    const first = await publisher.approve(v1, god);
    expect(first.ok && first.value.version).toBe("1.0.0");
    expect(first.ok && first.value.assets[0]).toMatchObject({ id: "wall:mossy", version: "1" });

    const v2 = await makePackage(info("0.2.0"), { "walls/mossy.wall.jsonc": '{ "height": 1.8 }' });
    await publisher.publishBeta(v2);
    const second = await publisher.approve(v2, god);
    expect(second.ok && second.value).toMatchObject({ version: "1.0.1", parent: "1.0.0" });
    expect(second.ok && second.value.assets[0]?.version).toBe("2"); // its hash changed
    expect(second.ok && (await verifyMeta(second.value))).toBe(true);
    expect((await fs.read("walls/mossy.wall.jsonc")).ok).toBe(true);

    const back = await publisher.rollback();
    expect(back.ok && back.value.version).toBe("1.0.0");
    expect((await publisher.live())?.version).toBe("1.0.0");
  });

  it("refuses broken packages and keys that aren't the game's", async () => {
    const { publisher, god } = await setup();
    const pkg = await makePackage(info("0.1.0"), { "a.wall.jsonc": "{}" });
    const tampered = { ...pkg, files: { "a.wall.jsonc": '{ "evil": true }' } };
    expect((await publisher.publishBeta(tampered)).ok).toBe(false);
    const stranger = await createGameKeys();
    expect((await publisher.approve(pkg, { ...god, privateKey: stranger.privateKey })).ok).toBe(false);
  });

  it("join handshake: same release joins, older updates, a fork or tampering is refused", async () => {
    const keys = await createGameKeys();
    const meta: MetaMain = await signMeta(
      { game: "g", version: "1.0.1", channel: "live", plugins: {}, assets: [], gameKey: keys.publicKey },
      keys.privateKey,
    );
    const older = await signMeta({ ...meta, version: "1.0.0" }, keys.privateKey);
    const server = await identityOf(meta);
    expect(joinOutcome(server, await identityOf(meta), true)).toEqual({ kind: "join" });
    expect(joinOutcome(server, await identityOf(older), true)).toEqual({ kind: "update", to: "1.0.1" });

    const forkKeys = await createGameKeys();
    const fork = await signMeta(forkMeta(meta, "g-fork", forkKeys.publicKey), forkKeys.privateKey);
    expect(joinOutcome(server, await identityOf(fork), await verifyMeta(fork)).kind).toBe("refuse");

    const tampered = { ...meta, plugins: { cheats: "1.0.0" } };
    expect(await verifyMeta(tampered)).toBe(false);
    expect(joinOutcome(server, await identityOf(tampered), await verifyMeta(tampered)).kind).toBe(
      "local-only",
    );
  });

  it("updates atomically: only when the signature and every hash check out", async () => {
    const keys = await createGameKeys();
    const text = '{ "height": 2 }';
    const next = await signMeta(
      {
        game: "g",
        version: "1.0.1",
        channel: "live",
        plugins: {},
        assets: [{ id: "wall:a", kind: "wall", version: "2", hash: await sha256(text), src: "a.wall.jsonc" }],
        gameKey: keys.publicKey,
      },
      keys.privateKey,
    );
    const good = await atomicUpdate(undefined, next, async () => text, sha256);
    expect(good.ok && good.value.files["a.wall.jsonc"]).toBe(text);
    const bad = await atomicUpdate(undefined, next, async () => "{}", sha256);
    expect(bad.ok).toBe(false);
  });
});
