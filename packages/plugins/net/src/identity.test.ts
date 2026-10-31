import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createClient, createServer } from "./net.ts";
import { createMemoryLink } from "./transport.ts";

const live = { gameKey: "ed25519-pub:GAME", version: "1.0.1", metaHash: "sha256:live" };

function join(game?: { gameKey: string; version: string; metaHash: string }) {
  const host = createServer(createTestKernel(), { game: live });
  const link = createMemoryLink(0);
  host.connect("c", link.b);
  const client = createClient(createTestKernel(), link.a, game ? { game } : {});
  for (let i = 0; i < 3; i++) link.advance(1);
  return client;
}

describe("game identity on join", () => {
  it("joins the same release, asks an older one to update, refuses forks and unsigned copies", () => {
    expect(join(live).me()).toBeDefined();
    const older = join({ ...live, version: "1.0.0", metaHash: "sha256:old" });
    expect(older.me()).toBeUndefined();
    expect(older.rejected().at(-1)).toBe("update to version 1.0.1 to join");
    expect(
      join({ ...live, gameKey: "ed25519-pub:FORK" })
        .rejected()
        .at(-1),
    ).toMatch(/different game/);
    expect(join().rejected().at(-1)).toMatch(/isn't signed/);
  });
});
