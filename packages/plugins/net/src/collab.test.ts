import { defineCommand, Name } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createClient, createServer, uidsIn } from "./net.ts";
import { createMemoryLink } from "./transport.ts";

const make = defineCommand({
  id: "test.make",
  args: s.struct({ uid: s.string() }),
  apply({ uid }, { world }) {
    const eid = world.create(uid);
    world.add(eid, Name, { name: uid });
    return () => world.destroy(eid);
  },
});

const kernel = () => {
  const k = createTestKernel();
  k.commands.register(make);
  return k;
};

/** A server and two game masters (guests: no token checks) on instant links. */
function glade() {
  const server = kernel();
  const host = createServer(server);
  const links = [createMemoryLink(0), createMemoryLink(0)] as const;
  host.connect("ana", links[0].b);
  host.connect("tom", links[1].b);
  const ana = createClient(kernel(), links[0].a);
  const tom = createClient(kernel(), links[1].a);
  const flush = () => {
    for (let i = 0; i < 3; i++) for (const link of links) link.advance(1);
  };
  flush();
  return { server, ana, tom, flush };
}

describe("game master collaboration", () => {
  it("finds the uids a command touches", () => {
    expect(
      uidsIn({ uid: "a", uids: ["b"], entities: [{ uid: "c" }, null], strokes: [{ uid: "d" }] }),
    ).toEqual(["a", "b", "c", "d"]);
  });

  it("keeps off what another game master holds (soft lock), until they let go", () => {
    const { server, ana, tom, flush } = glade();
    ana.issue("test.make", { uid: "well" });
    flush();
    ana.presence([0, 0, 0], ["well"]);
    flush();
    tom.issue("test.make", { uid: "well" }); // touches the well Ana holds
    flush();
    expect(tom.rejected().at(-1)).toMatch(/editing that right now/);
    ana.presence([0, 0, 0], []);
    flush();
    tom.issue("test.make", { uid: "fence" });
    flush();
    expect(server.world.eidOf("fence")).toBeDefined();
  });

  it("each game master undoes only their own edits", () => {
    const { server, ana, tom, flush } = glade();
    ana.issue("test.make", { uid: "a1" });
    tom.issue("test.make", { uid: "t1" });
    flush();
    ana.undo();
    flush();
    expect(server.world.eidOf("a1")).toBeUndefined();
    expect(server.world.eidOf("t1")).toBeDefined();
    ana.redo();
    flush();
    expect(server.world.eidOf("a1")).toBeDefined();
  });
});
