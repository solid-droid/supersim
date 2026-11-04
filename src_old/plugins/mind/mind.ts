/**
 * Minds (plan §3.3, P5.7–P5.8): a personality (traits), needs that drift, memories that fade when recalled,
 * relationships, and responses: a topic ("is it safe?") is answered by the best-fitting template given how the
 * mind feels now, with an optional body effect ("creak"). Plain data and functions: saved with the world.
 */

export interface Traits {
  /** 0..1 each. */
  readonly warmth: number;
  readonly grumpiness: number;
  readonly timidity: number;
  readonly curiosity: number;
}

export interface Needs {
  /** 0 (lonely) .. 1 (plenty of company). */
  company: number;
  /** 0 (afraid) .. 1 (safe). */
  safety: number;
}

export interface Memory {
  readonly at: number;
  readonly what: string;
  /** Who it was about (an actor or entity uid). */
  readonly who: string;
  /** How it felt: −1 bad … +1 good. */
  readonly feeling: number;
  /** 0..1, fades over time; recalling it slows the fade. */
  strength: number;
}

/** "When asked about `topic` and these hold, say this (and do that)". */
export interface Response {
  readonly topic: string;
  /** Conditions like "timidity > 0.6", "safety < 0.5", "remembers visited", all must hold. */
  readonly when: readonly string[];
  readonly say: string;
  readonly effect?: string;
}

export interface MindState {
  readonly name: string;
  readonly traits: Traits;
  needs: Needs;
  memory: Memory[];
  /** Feeling toward others (uid → −1..+1). */
  relations: Record<string, number>;
  readonly responses: readonly Response[];
}

/** Memories fade to half strength over this many seconds (unless recalled). */
const HALF_LIFE = 600;
/** Weaker memories are forgotten. */
const FORGET = 0.05;
const MAX_MEMORIES = 40;

export const TOPICS = ["hello", "is it safe?", "how are you?", "what do you remember?", "goodbye"] as const;

/** A starting mind: a grumpy old bridge that is a bit scared of heavy things (the plan's example). */
export function defaultMind(name: string): MindState {
  return {
    name,
    traits: { warmth: 0.35, grumpiness: 0.7, timidity: 0.65, curiosity: 0.4 },
    needs: { company: 0.5, safety: 0.7 },
    memory: [],
    relations: {},
    responses: [
      {
        topic: "hello",
        when: ["remembers visited"],
        say: "You again. Mind your step this time.",
        effect: "creak",
      },
      { topic: "hello", when: ["grumpiness > 0.6"], say: "Hmph. Another walker." },
      { topic: "hello", when: [], say: "Hello, traveller." },
      {
        topic: "is it safe?",
        when: ["safety < 0.5"],
        say: "Safe? Can't you hear me groaning?",
        effect: "creak",
      },
      {
        topic: "is it safe?",
        when: ["timidity > 0.6"],
        say: "Probably… if you walk softly.",
        effect: "creak",
      },
      { topic: "is it safe?", when: [], say: "As safe as stone gets." },
      { topic: "how are you?", when: ["company < 0.3"], say: "Lonely. Nobody comes this way anymore." },
      { topic: "how are you?", when: ["warmth > 0.5"], say: "Warm in the sun, thank you." },
      { topic: "how are you?", when: [], say: "Old. Standing. Same as yesterday." },
      { topic: "what do you remember?", when: [], say: "{memories}" },
      { topic: "goodbye", when: ["warmth > 0.5"], say: "Come back soon." },
      { topic: "goodbye", when: [], say: "Off you go, then." },
    ],
  };
}

/** Needs drift toward where the moment pulls them (company rises with visitors, safety recovers). */
export function update(mind: MindState, dt: number, near: { readonly visitor: boolean }): void {
  const toward = (value: number, goal: number, rate: number) =>
    value + (goal - value) * Math.min(1, rate * dt);
  mind.needs.company = toward(mind.needs.company, near.visitor ? 1 : 0, near.visitor ? 0.05 : 0.002);
  mind.needs.safety = toward(mind.needs.safety, 1, 0.01);
  const fade = 0.5 ** (dt / HALF_LIFE);
  for (const memory of mind.memory) memory.strength *= fade;
  if (mind.memory.some((memory) => memory.strength < FORGET))
    mind.memory = mind.memory.filter((memory) => memory.strength >= FORGET);
}

/** Something happened to the mind (a visit, a hit, a gift): remember it and let it move needs and relations. */
export function remember(mind: MindState, at: number, what: string, who: string, feeling: number): void {
  const recent = mind.memory.find(
    (memory) => memory.what === what && memory.who === who && at - memory.at < 30,
  );
  if (recent) recent.strength = Math.min(1, recent.strength + 0.3);
  else mind.memory.push({ at, what, who, feeling, strength: 1 });
  if (mind.memory.length > MAX_MEMORIES)
    mind.memory.sort((a, b) => b.strength - a.strength).length = MAX_MEMORIES;
  mind.relations[who] = Math.max(-1, Math.min(1, (mind.relations[who] ?? 0) + feeling * 0.2));
  if (feeling < 0)
    mind.needs.safety = Math.max(0, mind.needs.safety + feeling * 0.3 * (0.5 + mind.traits.timidity));
}

/** Whether one condition holds ("timidity > 0.6", "safety < 0.5", "remembers visited"). */
export function holds(mind: MindState, condition: string): boolean {
  const remembers = condition.match(/^remembers\s+(.+)$/);
  if (remembers) return mind.memory.some((memory) => memory.what === remembers[1] && memory.strength > 0.2);
  const compare = condition.match(/^(\w+)\s*([<>])\s*([\d.]+)$/);
  if (!compare) return false;
  const [, key = "", op, raw] = compare;
  const value =
    (mind.traits as unknown as Record<string, number>)[key] ??
    (mind.needs as unknown as Record<string, number>)[key];
  if (value === undefined) return false;
  return op === "<" ? value < Number(raw) : value > Number(raw);
}

/**
 * Answers a topic: the matching response with the most conditions (the most specific) wins; recalling memories
 * strengthens them. `{memories}` in the reply lists what it remembers most.
 */
export function respond(mind: MindState, topic: string): { readonly say: string; readonly effect?: string } {
  const candidates = mind.responses.filter(
    (response) => response.topic === topic && response.when.every((condition) => holds(mind, condition)),
  );
  candidates.sort((a, b) => b.when.length - a.when.length);
  const chosen = candidates[0];
  if (!chosen) return { say: "…" };
  for (const condition of chosen.when) {
    const remembers = condition.match(/^remembers\s+(.+)$/);
    if (remembers)
      for (const memory of mind.memory)
        if (memory.what === remembers[1]) memory.strength = Math.min(1, memory.strength + 0.2);
  }
  const strongest = [...mind.memory].sort((a, b) => b.strength - a.strength).slice(0, 3);
  const say = chosen.say.replace(
    "{memories}",
    strongest.length
      ? strongest.map((memory) => `${memory.who} ${memory.what}`).join("; ")
      : "Nothing much. Wind. Rain.",
  );
  return chosen.effect ? { say, effect: chosen.effect } : { say };
}

/** How often a mind thinks (in fixed ticks) by distance to the player: focus, near, far, asleep (0). */
export function lodEvery(distance: number): number {
  if (distance < 12) return 1;
  if (distance < 40) return 10;
  if (distance < 150) return 60;
  return 0;
}
