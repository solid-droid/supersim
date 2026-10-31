import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createClient, createServer } from "./net.ts";
import { createPeers, type Signal } from "./p2p.ts";

/** Just enough of WebRTC for the handshake: an offer names its connection, the answer links the two channels. */
const registry = new Map<string, FakePeer>();
class FakeChannel extends EventTarget {
  readyState: RTCDataChannelState = "connecting";
  binaryType = "blob";
  other: FakeChannel | undefined;
  send(bytes: Uint8Array) {
    const other = this.other;
    queueMicrotask(() => other?.dispatchEvent(new MessageEvent("message", { data: bytes.slice().buffer })));
  }
  open() {
    this.readyState = "open";
    this.dispatchEvent(new Event("open"));
  }
}
class FakePeer {
  static count = 0;
  readonly id = `pc${FakePeer.count++}`;
  channel: FakeChannel | undefined;
  remote: FakePeer | undefined;
  onicecandidate: ((event: { candidate: null }) => void) | null = null;
  ondatachannel: ((event: { channel: FakeChannel }) => void) | null = null;
  constructor() {
    registry.set(this.id, this);
  }
  createDataChannel() {
    this.channel = new FakeChannel();
    return this.channel;
  }
  async createOffer() {
    return { type: "offer" as const, sdp: this.id };
  }
  async createAnswer() {
    return { type: "answer" as const, sdp: this.id };
  }
  async setLocalDescription() {}
  async setRemoteDescription(description: { type: string; sdp: string }) {
    const other = registry.get(description.sdp);
    this.remote = other;
    if (description.type !== "answer" || !other || !this.channel) return;
    // The offerer got its answer: connect the channels.
    const theirs = new FakeChannel();
    theirs.other = this.channel;
    this.channel.other = theirs;
    other.ondatachannel?.({ channel: theirs });
    theirs.open();
    this.channel.open();
  }
  async addIceCandidate() {}
  close() {}
}

/** The hub's room: every signal reaches everyone in it (a little later, like over the network). */
function room() {
  const listeners = new Set<(signal: Signal) => void>();
  return {
    send: (signal: Signal) =>
      setTimeout(() => {
        for (const listen of listeners) listen(signal);
      }, 1),
    listen(receive: (signal: Signal) => void) {
      listeners.add(receive);
      return () => listeners.delete(receive);
    },
  };
}

const settle = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

describe("peer to peer", () => {
  it("a host runs the game and a friend joins it through hub signalling, then plays over the channel", async () => {
    const hub = room();
    const connect = () => new FakePeer() as unknown as RTCPeerConnection;
    const host = createPeers({ me: "ana", ...hub, connect });
    const guest = createPeers({ me: "tom", ...hub, connect });
    const server = createServer(createTestKernel());
    host.host((id, transport) => server.connect(id, transport));

    const transport = await guest.join("ana");
    const client = createClient(createTestKernel(), transport);
    await settle();
    expect(client.me()).toEqual({ account: "tom", name: "guest", roles: [] });
    host.close();
    guest.close();
  });
});
