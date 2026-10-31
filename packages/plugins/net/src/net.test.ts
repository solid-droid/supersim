import { defineCommand, Name, Transform } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createClient, createServer } from "./net.ts";
import { type Message, pack, unpack } from "./protocol.ts";
import { createMemoryLink } from "./transport.ts";

const place = defineCommand({
  id: "test.place",
  args: s.struct({ uid: s.string(), x: s.float(0) }),
  apply({ uid, x }, { world }) {
    const eid = world.create(uid);
    world.add(eid, Name, { name: uid });
    world.add(eid, Transform, { position: [x, 0, 0] });
    return () => world.destroy(eid);
  },
});

function kernel() {
  const k = createTestKernel();
  k.commands.register(place);
  return k;
}

describe("net", () => {
  it("packs and unpacks every message kind", () => {
    const message: Message = {
      kind: "snapshot",
      tick: 3,
      changed: [{ uid: "a", components: "{}" }],
      removed: ["b"],
    };
    expect(unpack(pack(message))).toEqual(message);
    expect(unpack(pack({ kind: "reject", seq: 4, reason: "no" }))).toEqual({
      kind: "reject",
      seq: 4,
      reason: "no",
    });
  });

  it("two clients and a server: commands predicted, confirmed, replicated; a refused one is undone", () => {
    const server = kernel();
    const host = createServer(server);
    const linkA = createMemoryLink(50); // 100 ms round trip
    const linkB = createMemoryLink(50);
    const a = kernel();
    const b = kernel();
    host.connect("a", linkA.b);
    host.connect("b", linkB.b);
    const clientA = createClient(a, linkA.a);
    const clientB = createClient(b, linkB.a);
    const run = (ms: number) => {
      for (let t = 0; t < ms; t += 50) {
        linkA.advance(25);
        linkB.advance(25);
        host.snapshot();
        linkA.advance(25);
        linkB.advance(25);
      }
    };

    expect(clientA.issue("test.place", { uid: "well", x: 3 }).ok).toBe(true);
    expect(a.world.eidOf("well")).toBeDefined(); // predicted at once
    expect(b.world.eidOf("well")).toBeUndefined();
    run(300);
    expect(clientA.pending()).toBe(0);
    const onB = b.world.eidOf("well") ?? -1;
    expect(b.world.get(onB, Transform).position).toEqual([3, 0, 0]);

    // B tries to place the same uid: it predicts it, the server refuses (taken), and B takes it back.
    expect(clientB.issue("test.place", { uid: "well", x: 9 }).ok).toBe(false); // B already has it from the snapshot
    expect(clientB.issue("test.place", { uid: "tree", x: 1 }).ok).toBe(true);
    server.commands.issue("test.place", { uid: "tree-server", x: 0 });
    run(300);
    expect(server.world.eidOf("tree")).toBeDefined();
    expect(a.world.eidOf("tree")).toBeDefined();
    expect(a.world.eidOf("tree-server")).toBeDefined();
  });

  it("undoes a prediction the server refuses", () => {
    const server = kernel();
    const host = createServer(server);
    const link = createMemoryLink(50);
    const client = kernel();
    host.connect("c", link.b);
    const net = createClient(client, link.a);
    server.commands.issue("test.place", { uid: "rock", x: 0 }); // the server has a rock the client hasn't seen
    net.issue("test.place", { uid: "rock", x: 5 });
    expect(client.world.eidOf("rock")).toBeDefined();
    link.advance(50); // the command arrives
    link.advance(50); // the refusal comes back
    expect(net.rejected()[0]).toMatch(/already in use/);
    host.snapshot();
    link.advance(60);
    const rock = client.world.eidOf("rock") ?? -1;
    expect(client.world.get(rock, Transform).position).toEqual([0, 0, 0]); // the server's rock, not our guess
  });
});
