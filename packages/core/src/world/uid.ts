/** Stable entity id used in files, on the network and in references (a ULID). Runtime code uses `Eid`. */
export type Uid = string;

/** Runtime entity id from bitECS: a small integer, reused after the entity is destroyed. */
export type Eid = number;

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Makes ULIDs: 10 characters of time (sortable by creation) + 16 random characters.
 * Clock and randomness are injectable so tests and replays are deterministic.
 */
export function createUlidSource(
  now: () => number = Date.now,
  random: () => number = Math.random,
): () => Uid {
  return () => {
    let time = now();
    let id = "";
    for (let i = 0; i < 10; i++) {
      id = (CROCKFORD[time % 32] ?? "0") + id;
      time = Math.floor(time / 32);
    }
    for (let i = 0; i < 16; i++) id += CROCKFORD[Math.floor(random() * 32)] ?? "0";
    return id;
  };
}
