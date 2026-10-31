/**
 * Peer-to-peer play (plan P7.5): a group plays without a server. One device hosts (runs `createServer` over these
 * transports), the others join it. WebRTC data channels carry the game; the hub only passes the connection
 * messages (offer, answer, ICE candidates) between peers in a room, through `simhub.signal`. A TURN server can be
 * given for networks where direct connections fail (coturn, self-hosted: no paid service).
 */
import type { Transport } from "./transport.ts";

/** A connection message between two peers (relayed by the hub, never the game itself). */
export interface Signal {
  readonly from: string;
  readonly to: string;
  readonly data:
    | { readonly type: "join" }
    | { readonly type: "offer" | "answer"; readonly sdp: string }
    | { readonly type: "ice"; readonly candidate: RTCIceCandidateInit };
}

export interface PeersOptions {
  /** Who we are in the room. */
  readonly me: string;
  /** Sends a signal to the room (the hub's `simhub.signal`). */
  send(signal: Signal): void;
  /** Delivers the room's signals; returns a stop function. */
  listen(receive: (signal: Signal) => void): () => void;
  /** STUN/TURN servers (default: none; on one network peers connect directly). */
  readonly iceServers?: readonly RTCIceServer[];
  /** For tests and other platforms: how to make a peer connection. */
  readonly connect?: (config: RTCConfiguration) => RTCPeerConnection;
}

/** A WebRTC data channel as a transport (binary, ordered: commands must arrive in order). */
export function dataChannelTransport(channel: RTCDataChannel): Transport {
  channel.binaryType = "arraybuffer";
  const waiting: Uint8Array[] = [];
  channel.addEventListener("open", () => {
    for (const bytes of waiting.splice(0)) channel.send(bytes as Uint8Array<ArrayBuffer>);
  });
  return {
    send(bytes) {
      if (channel.readyState === "open") channel.send(bytes as Uint8Array<ArrayBuffer>);
      else waiting.push(bytes.slice());
    },
    listen(receive) {
      const onMessage = (event: MessageEvent) => {
        const data = event.data as ArrayBuffer | Uint8Array;
        receive(data instanceof Uint8Array ? data : new Uint8Array(data));
      };
      channel.addEventListener("message", onMessage);
      return () => channel.removeEventListener("message", onMessage);
    },
  };
}

export function createPeers(options: PeersOptions) {
  const config: RTCConfiguration = { iceServers: [...(options.iceServers ?? [])] };
  const connect = options.connect ?? ((c: RTCConfiguration) => new RTCPeerConnection(c));
  const connections = new Map<string, RTCPeerConnection>();
  const handlers = new Set<(signal: Signal) => void>();
  const stop = options.listen((signal) => {
    if (signal.to !== options.me || signal.from === options.me) return;
    for (const handler of handlers) handler(signal);
  });
  const send = (to: string, data: Signal["data"]) => options.send({ from: options.me, to, data });

  /** Wires ICE candidates and the answer/candidates coming back for one peer. */
  const peer = (other: string) => {
    const pc = connect(config);
    connections.set(other, pc);
    pc.onicecandidate = (event) => {
      if (event.candidate) send(other, { type: "ice", candidate: event.candidate.toJSON() });
    };
    return pc;
  };
  handlers.add(async (signal) => {
    const pc = connections.get(signal.from);
    if (!pc) return;
    if (signal.data.type === "answer")
      await pc.setRemoteDescription({ type: "answer", sdp: signal.data.sdp });
    else if (signal.data.type === "ice")
      await pc.addIceCandidate(signal.data.candidate).catch(() => undefined);
  });

  return {
    /** Hosts the room: everyone who joins gets a channel (give it to the game server's `connect`). */
    host(onPeer: (id: string, transport: Transport) => void): () => void {
      const handler = async (signal: Signal) => {
        if (signal.data.type !== "join") return;
        const pc = peer(signal.from);
        const channel = pc.createDataChannel("game", { ordered: true });
        onPeer(signal.from, dataChannelTransport(channel));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        send(signal.from, { type: "offer", sdp: offer.sdp ?? "" });
      };
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    /** Joins a host: resolves with the channel to it (give it to the game client). */
    join(host: string): Promise<Transport> {
      return new Promise((resolve) => {
        const handler = async (signal: Signal) => {
          if (signal.from !== host || signal.data.type !== "offer") return;
          handlers.delete(handler);
          const pc = peer(host);
          pc.ondatachannel = (event) => resolve(dataChannelTransport(event.channel));
          await pc.setRemoteDescription({ type: "offer", sdp: signal.data.sdp });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          send(host, { type: "answer", sdp: answer.sdp ?? "" });
        };
        handlers.add(handler);
        send(host, { type: "join" });
      });
    },
    close(): void {
      stop();
      for (const pc of connections.values()) pc.close();
      connections.clear();
      handlers.clear();
    },
  };
}
