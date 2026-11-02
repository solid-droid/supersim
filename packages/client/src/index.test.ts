import { describe, expect, it } from "vitest";
import { SimClient, SimError, SqClient, SqError, topicMatches } from "./index";

describe("topicMatches", () => {
  it("matches like the kernel", () => {
    expect(topicMatches("hoop.*", "hoop.artifact")).toBe(true);
    expect(topicMatches("hoop.*", "hoop.run.started")).toBe(false);
    expect(topicMatches("hoop.**", "hoop.run.started")).toBe(true);
    expect(topicMatches("**", "anything.at.all")).toBe(true);
    expect(topicMatches("fs.changed", "fs.removed")).toBe(false);
  });
});

describe("SimClient.call", () => {
  it("posts args and unwraps result", async () => {
    let seen: { url: string; body: string; caller: string | null } | null = null;
    const fake = (async (url: string, init?: RequestInit) => {
      seen = { url, body: String(init?.body), caller: new Headers(init?.headers).get("x-sim-caller") };
      return new Response(JSON.stringify({ result: 42 }), { status: 200 });
    }) as unknown as typeof fetch;
    const c = new SimClient("http://hub", "test", fake);
    expect(await c.call("sq.expr", { expr: "40 + 2" })).toBe(42);
    expect(seen!.url).toBe("http://hub/api/commands/sq.expr");
    expect(JSON.parse(seen!.body)).toEqual({ expr: "40 + 2" });
    expect(seen!.caller).toBe("test");
  });

  it("throws SqError with status", async () => {
    const fake = (async () => new Response(JSON.stringify({ error: "unknown command `x`" }), { status: 404 })) as unknown as typeof fetch;
    const c = new SimClient("http://hub", "test", fake);
    await expect(c.call("x")).rejects.toBeInstanceOf(SimError);
    await expect(c.call("x")).rejects.toMatchObject({ status: 404 });
  });
});
