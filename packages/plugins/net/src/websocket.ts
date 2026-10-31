import type { Transport } from "./transport.ts";

/** The parts of a WebSocket we use (browser WebSocket and Bun's server-side socket both fit). */
export interface SocketLike {
  send(data: Uint8Array<ArrayBuffer>): void;
}

/**
 * A transport over a WebSocket (plan P7.3): reliable and ordered, which the delta snapshots rely on. `deliver` is
 * called with each incoming binary message (the browser's onmessage, or Bun's websocket.message handler).
 */
export function createSocketTransport(socket: SocketLike) {
  const receivers = new Set<(bytes: Uint8Array) => void>();
  const transport: Transport = {
    send: (bytes) => socket.send(bytes as Uint8Array<ArrayBuffer>),
    listen(receive) {
      receivers.add(receive);
      return () => {
        receivers.delete(receive);
      };
    },
  };
  return {
    transport,
    deliver(data: ArrayBuffer | Uint8Array): void {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      for (const receive of receivers) receive(bytes);
    },
  };
}

/** Connects a browser to a region server; resolves once open. */
export function connectSocket(
  url: string,
): Promise<ReturnType<typeof createSocketTransport> & { close(): void }> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    const link = createSocketTransport(socket);
    socket.onmessage = (event) => link.deliver(event.data as ArrayBuffer);
    socket.onopen = () => resolve({ ...link, close: () => socket.close() });
    socket.onerror = () => reject(new Error(`could not reach ${url}`));
  });
}
