import { describe, expect, it } from "vitest";
import { createEventBus, defineEvent } from "./events";

const PiecePlaced = defineEvent("build.piece.placed", () => ({ id: 0, size: 0 }));

describe("event channels", () => {
  it("delivers events in order to each reader independently", () => {
    const channel = createEventBus().channel(PiecePlaced);
    const first = channel.reader();
    const second = channel.reader();
    for (let i = 1; i <= 3; i++) channel.emit().id = i;

    const seen = (reader: typeof first) => {
      const ids: number[] = [];
      for (let event = reader.next(); event; event = reader.next()) ids.push(event.id);
      return ids;
    };

    expect(seen(first)).toEqual([1, 2, 3]);
    channel.emit().id = 4;
    expect(seen(first)).toEqual([4]);
    expect(seen(second)).toEqual([1, 2, 3, 4]);
  });

  it("gives late readers only newer events", () => {
    const channel = createEventBus().channel(PiecePlaced);
    channel.emit().id = 1;
    const late = channel.reader();
    channel.emit().id = 2;
    expect(late.next()?.id).toBe(2);
    expect(late.next()).toBeUndefined();
  });

  it("tracks missed events after max capacity", () => {
    const channel = createEventBus({ capacity: 2, maxCapacity: 2 }).channel(PiecePlaced);
    const slow = channel.reader();
    for (let i = 0; i < 10; i++) channel.emit().id = i;
    expect(slow.next()?.id).toBe(8);
    expect(slow.missed).toBe(8);
  });

  it("refuses duplicate event names for different defs", () => {
    const bus = createEventBus();
    bus.channel(PiecePlaced);
    const Other = defineEvent("build.piece.placed", () => ({ x: 0 }));
    expect(() => bus.channel(Other)).toThrow("already named");
  });
});
