/** A way to send bytes to the other side (WebSocket, WebRTC, or memory in tests). */
export interface Transport {
  send(bytes: Uint8Array): void;
  /** Called with every message from the other side; returns a stop function. */
  listen(receive: (bytes: Uint8Array) => void): () => void;
}

/**
 * Two connected in-memory transports with a simulated one-way latency (ms), delivered when `advance` moves the
 * fake clock past their arrival time: deterministic network tests with no timers.
 */
export function createMemoryLink(latencyMs = 0) {
  const clock = { now: 0 };
  const queue: { at: number; to: 0 | 1; bytes: Uint8Array }[] = [];
  const receivers: [((bytes: Uint8Array) => void)[], ((bytes: Uint8Array) => void)[]] = [[], []];
  const end = (me: 0 | 1): Transport => ({
    send(bytes) {
      queue.push({ at: clock.now + latencyMs, to: me === 0 ? 1 : 0, bytes: bytes.slice() });
    },
    listen(receive) {
      receivers[me].push(receive);
      return () => {
        receivers[me].splice(receivers[me].indexOf(receive), 1);
      };
    },
  });
  return {
    a: end(0),
    b: end(1),
    /** Moves the fake clock and delivers everything that has arrived by then, in order. */
    advance(ms: number): void {
      clock.now += ms;
      queue.sort((x, y) => x.at - y.at);
      while (queue.length > 0 && (queue[0]?.at ?? Infinity) <= clock.now) {
        const message = queue.shift();
        if (message) for (const receive of receivers[message.to]) receive(message.bytes);
      }
    },
  };
}
