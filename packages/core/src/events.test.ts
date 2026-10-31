import { s } from "@sq/sim-schema";
import { bytesPerCall } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createEventBus, defineEvent } from "./events.ts";

const PiecePlaced = defineEvent("build.piece.placed", s.struct({ eid: s.int(0), size: s.float(1) }));

describe("event channels", () => {
  it("delivers events in order to each reader independently", () => {
    const channel = createEventBus().channel(PiecePlaced);
    const audio = channel.reader();
    const minds = channel.reader();
    for (let i = 1; i <= 3; i++) channel.emit().eid = i;

    const seen = (reader: typeof audio) => {
      const ids: number[] = [];
      for (let event = reader.next(); event; event = reader.next()) ids.push(event.eid);
      return ids;
    };
    expect(seen(audio)).toEqual([1, 2, 3]);
    channel.emit().eid = 4;
    expect(seen(audio)).toEqual([4]);
    expect(seen(minds)).toEqual([1, 2, 3, 4]);
  });

  it("gives a new reader only events emitted after it was created", () => {
    const channel = createEventBus().channel(PiecePlaced);
    channel.emit().eid = 1;
    const late = channel.reader();
    channel.emit().eid = 2;
    expect(late.next()?.eid).toBe(2);
    expect(late.next()).toBeUndefined();
  });

  it("grows instead of dropping when a reader is behind", () => {
    const channel = createEventBus({ capacity: 4 }).channel(PiecePlaced);
    const slow = channel.reader();
    for (let i = 0; i < 100; i++) channel.emit().eid = i;
    let count = 0;
    for (let event = slow.next(); event; event = slow.next()) expect(event.eid).toBe(count++);
    expect(count).toBe(100);
    expect(slow.missed).toBe(0);
  });

  it("stops holding events for a closed reader", () => {
    const channel = createEventBus({ capacity: 4 }).channel(PiecePlaced);
    const gone = channel.reader();
    const active = channel.reader();
    gone.close();
    for (let i = 0; i < 10; i++) {
      channel.emit().eid = i;
      expect(active.next()?.eid).toBe(i);
    }
  });

  it("counts what a reader missed once the channel is at its size limit", () => {
    const channel = createEventBus().channel(PiecePlaced);
    const sleeper = channel.reader();
    for (let i = 0; i < 70_000; i++) channel.emit().eid = i;
    expect(sleeper.next()?.eid).toBe(70_000 - 65_536);
    expect(sleeper.missed).toBe(70_000 - 65_536);
  });

  it("refuses two different events with the same name", () => {
    const bus = createEventBus();
    bus.channel(PiecePlaced);
    const Other = defineEvent("build.piece.placed", s.struct({ x: s.float(0) }));
    expect(() => bus.channel(Other)).toThrow("already named");
  });

  it("emits and reads without allocating in steady state", () => {
    const channel = createEventBus().channel(PiecePlaced);
    const reader = channel.reader();
    const total = new Float64Array(1);
    const perCall = bytesPerCall(() => {
      for (let i = 0; i < 32; i++) {
        const event = channel.emit();
        event.eid = i;
        event.size = i * 0.5;
      }
      for (let event = reader.next(); event; event = reader.next()) total[0] = (total[0] ?? 0) + event.size;
    });
    expect(total[0]).toBeGreaterThan(0);
    expect(perCall).toBeLessThan(8);
  });

  it("moves a million events per frame budget comfortably", () => {
    const channel = createEventBus().channel(PiecePlaced);
    const reader = channel.reader();
    const start = performance.now();
    for (let batch = 0; batch < 1000; batch++) {
      for (let i = 0; i < 1000; i++) channel.emit().eid = i;
      while (reader.next());
    }
    // Generous bound so slow CI machines pass; typical is a few tens of ms.
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
