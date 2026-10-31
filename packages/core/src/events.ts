import type { Fields, StructSchema, StructValue } from "@sq/sim-schema";

/** An event type: a name and the schema of its payload (also used to send it over the network later). */
export interface EventDef<F extends Fields> {
  readonly name: string;
  readonly schema: StructSchema<F>;
}

export function defineEvent<F extends Fields>(name: string, schema: StructSchema<F>): EventDef<F> {
  return { name, schema };
}

export interface EventReader<T> {
  /** The next unread event, or undefined when caught up. The object is pooled: read it now, don't keep it. */
  next(): T | undefined;
  /** Events this reader missed because it fell too far behind (only if the channel couldn't grow). */
  readonly missed: number;
  close(): void;
}

export interface EventChannel<T> {
  /**
   * A pooled payload slot to fill in. Set every field you care about: the slot may still hold an older event.
   * No allocation in steady state.
   */
  emit(): T;
  /** Each consumer gets its own reader (and its own position); create it once, e.g. when a plugin starts. */
  reader(): EventReader<T>;
}

interface Cursor {
  seq: number;
  missed: number;
  open: boolean;
}

/** Upper bound on buffered events per channel; past it the slowest readers start missing events. */
const MAX_CAPACITY = 1 << 16;

function createChannel<F extends Fields>(
  def: EventDef<F>,
  initialCapacity: number,
): EventChannel<StructValue<F>> {
  let slots: StructValue<F>[] = Array.from({ length: initialCapacity }, () => def.schema.default());
  let written = 0;
  const cursors: Cursor[] = [];

  const oldestUnread = () => {
    let oldest = written;
    for (const cursor of cursors) if (cursor.open && cursor.seq < oldest) oldest = cursor.seq;
    return oldest;
  };

  /** Doubles the ring. Buffered events move to where `seq % length` finds them in the larger ring. */
  const grow = () => {
    const old = slots;
    slots = Array.from({ length: old.length * 2 }, () => def.schema.default());
    for (let seq = Math.max(0, written - old.length); seq < written; seq++) {
      slots[seq % slots.length] = old[seq % old.length] as StructValue<F>;
    }
  };

  return {
    emit() {
      if (written - oldestUnread() >= slots.length && slots.length < MAX_CAPACITY) grow();
      const slot = slots[written % slots.length] as StructValue<F>;
      written++;
      return slot;
    },
    reader() {
      const cursor: Cursor = { seq: written, missed: 0, open: true };
      cursors.push(cursor);
      return {
        next() {
          if (cursor.seq >= written) return undefined;
          const oldest = written - slots.length;
          if (cursor.seq < oldest) {
            cursor.missed += oldest - cursor.seq;
            cursor.seq = oldest;
          }
          const event = slots[cursor.seq % slots.length];
          cursor.seq++;
          return event;
        },
        get missed() {
          return cursor.missed;
        },
        close() {
          cursor.open = false;
          cursors.splice(cursors.indexOf(cursor), 1);
        },
      };
    },
  };
}

export interface EventBus {
  channel<F extends Fields>(def: EventDef<F>): EventChannel<StructValue<F>>;
}

/** One bus per world. Channels are created on first use and keep their buffers for reuse. */
export function createEventBus(options: { capacity?: number } = {}): EventBus {
  const channels = new Map<EventDef<Fields>, EventChannel<unknown>>();
  const names = new Set<string>();
  return {
    channel<F extends Fields>(def: EventDef<F>) {
      let channel = channels.get(def);
      if (!channel) {
        if (names.has(def.name)) throw new Error(`another event is already named "${def.name}"`);
        names.add(def.name);
        channel = createChannel(def, options.capacity ?? 64) as EventChannel<unknown>;
        channels.set(def, channel);
      }
      return channel as EventChannel<StructValue<F>>;
    },
  };
}
