export interface EventDef<T extends object> {
  readonly name: string;
  readonly create: () => T;
}

export function defineEvent<T extends object>(name: string, create: () => T): EventDef<T> {
  return { name, create };
}

export interface EventReader<T> {
  next(): T | undefined;
  readonly missed: number;
  close(): void;
}

export interface EventChannel<T> {
  emit(): T;
  reader(): EventReader<T>;
}

interface Cursor {
  seq: number;
  missed: number;
  open: boolean;
}

export interface EventBusOptions {
  readonly capacity?: number;
  readonly maxCapacity?: number;
}

const DEFAULT_CAPACITY = 64;
const DEFAULT_MAX_CAPACITY = 1 << 16;

function createChannel<T extends object>(
  def: EventDef<T>,
  initialCapacity: number,
  maxCapacity: number,
): EventChannel<T> {
  let slots: T[] = Array.from({ length: initialCapacity }, () => def.create());
  let written = 0;
  const cursors: Cursor[] = [];

  const oldestUnread = () => {
    let oldest = written;
    for (const cursor of cursors) {
      if (cursor.open && cursor.seq < oldest) oldest = cursor.seq;
    }
    return oldest;
  };

  const grow = () => {
    const old = slots;
    slots = Array.from({ length: old.length * 2 }, () => def.create());
    for (let seq = Math.max(0, written - old.length); seq < written; seq++) {
      const value = old[seq % old.length];
      if (value) slots[seq % slots.length] = value;
    }
  };

  return {
    emit() {
      if (written - oldestUnread() >= slots.length && slots.length < maxCapacity) grow();
      const slot = slots[written % slots.length];
      if (!slot) throw new Error(`failed to resolve slot for event "${def.name}"`);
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
          const index = cursors.indexOf(cursor);
          if (index >= 0) cursors.splice(index, 1);
        },
      };
    },
  };
}

export interface EventBus {
  channel<T extends object>(def: EventDef<T>): EventChannel<T>;
}

export function createEventBus(options: EventBusOptions = {}): EventBus {
  const channels = new Map<EventDef<object>, EventChannel<object>>();
  const names = new Set<string>();
  const capacity = options.capacity ?? DEFAULT_CAPACITY;
  const maxCapacity = options.maxCapacity ?? DEFAULT_MAX_CAPACITY;

  return {
    channel<T extends object>(def: EventDef<T>) {
      let channel = channels.get(def as EventDef<object>);
      if (!channel) {
        if (names.has(def.name)) {
          throw new Error(`another event is already named "${def.name}"`);
        }
        names.add(def.name);
        channel = createChannel(def, capacity, maxCapacity) as EventChannel<object>;
        channels.set(def as EventDef<object>, channel);
      }
      return channel as EventChannel<T>;
    },
  };
}
