import { decode, encode, s } from "@sq/sim-schema";

/**
 * The wire protocol (plan P7.2): every message is one schema, encoded with the schema's binary form. Messages
 * carry a type tag so one decoder handles them all.
 */

/** A client asks the server to run a command (it already ran it locally: prediction). */
const CommandMessage = s.struct({ seq: s.int(0), command: s.string(""), args: s.json({}) });
/** The server ran it (confirm) or refused it (reject: the client undoes its prediction). */
const ConfirmMessage = s.struct({ seq: s.int(0) });
const RejectMessage = s.struct({ seq: s.int(0), reason: s.string("") });
/**
 * What changed in the world since the client last acknowledged a snapshot: entities with their changed component
 * values (as JSON text: any component fits), and uids that went away.
 */
const SnapshotMessage = s.struct({
  tick: s.int(0),
  changed: s.list(s.struct({ uid: s.string(""), components: s.string("") })),
  removed: s.list(s.string()),
});
const AckMessage = s.struct({ tick: s.int(0) });

/** A client introduces itself with its hub session token (none: a guest). */
const HelloMessage = s.struct({
  token: s.string(""),
  /** Which game and release the client runs (plan P7.10b): its meta-main's key, version and hash. */
  gameKey: s.string(""),
  version: s.string(""),
  metaHash: s.string(""),
});
/** Who the server says the client is. */
const WelcomeMessage = s.struct({ account: s.string(""), name: s.string(""), roles: s.list(s.string()) });
/**
 * Where a game master is and what they have selected (plan P7.9): ephemeral, relayed to the others, never saved.
 * Their selection doubles as soft locks: others see it and keep off.
 */
const PresenceMessage = s.struct({
  actor: s.string(""),
  name: s.string(""),
  position: s.vec3([0, 0, 0]),
  selected: s.list(s.string()),
});

const KINDS = ["command", "confirm", "reject", "snapshot", "ack", "hello", "welcome", "presence"] as const;
type Kind = (typeof KINDS)[number];
const SCHEMAS = {
  command: CommandMessage,
  confirm: ConfirmMessage,
  reject: RejectMessage,
  snapshot: SnapshotMessage,
  ack: AckMessage,
  hello: HelloMessage,
  welcome: WelcomeMessage,
  presence: PresenceMessage,
} as const;

export type Message =
  | ({ readonly kind: "command" } & ReturnType<typeof CommandMessage.default>)
  | ({ readonly kind: "confirm" } & ReturnType<typeof ConfirmMessage.default>)
  | ({ readonly kind: "reject" } & ReturnType<typeof RejectMessage.default>)
  | ({ readonly kind: "snapshot" } & ReturnType<typeof SnapshotMessage.default>)
  | ({ readonly kind: "ack" } & ReturnType<typeof AckMessage.default>)
  | ({ readonly kind: "hello" } & ReturnType<typeof HelloMessage.default>)
  | ({ readonly kind: "welcome" } & ReturnType<typeof WelcomeMessage.default>)
  | ({ readonly kind: "presence" } & ReturnType<typeof PresenceMessage.default>);

export function pack(message: Message): Uint8Array {
  const { kind, ...body } = message;
  const schema = SCHEMAS[kind] as unknown as Parameters<typeof encode>[0];
  const payload = encode(schema, body);
  const bytes = new Uint8Array(payload.length + 1);
  bytes[0] = KINDS.indexOf(kind);
  bytes.set(payload, 1);
  return bytes;
}

export function unpack(bytes: Uint8Array): Message {
  const kind = KINDS[bytes[0] ?? 0] as Kind;
  const schema = SCHEMAS[kind] as unknown as Parameters<typeof decode>[0];
  return { kind, ...(decode(schema, bytes.subarray(1)) as object) } as Message;
}

/** Positions travel rounded to a centimetre (plan: quantization), so unchanged-looking jitter isn't resent. */
export const quantize = (value: number) => Math.round(value * 100) / 100;
