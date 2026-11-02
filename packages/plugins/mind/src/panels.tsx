import { s } from "@sq/sim-schema";
import { SchemaForm } from "@sq/sim-ui";
import { useEffect, useReducer, useState } from "react";
import type { MindService } from "./index.ts";
import { type Response, TOPICS, type Traits } from "./mind.ts";

const kept: { uid: string | undefined; log: { who: string; text: string }[] } = { uid: undefined, log: [] };

function useTick(ms = 1000) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(refresh, ms);
    return () => clearInterval(timer);
  }, [ms]);
  return refresh;
}

/** Talk to a mind (plan P5.8): pick it (the nearest one when playing), ask a topic, read the reply. */
export function Talk({ service, nearest }: { readonly service: MindService; nearest(): string | undefined }) {
  const refresh = useTick();
  const minds = service.minds();
  const uid = (kept.uid && minds.includes(kept.uid) ? kept.uid : undefined) ?? nearest() ?? minds[0];
  if (!uid)
    return (
      <div className="files__note">Nothing here has a mind yet. Give one in the Personality Studio.</div>
    );
  const mind = service.state(uid);
  return (
    <>
      <div className="sim-history__actions">
        {minds.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === uid}
            onClick={() => {
              kept.uid = id;
              refresh();
            }}
          >
            {service.state(id)?.name ?? id}
          </button>
        ))}
      </div>
      <div className="assistant__log">
        {kept.log.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the conversation only grows
          <div key={i} className={line.who === "you" ? "assistant__user" : "assistant__reply"}>
            {line.text}
          </div>
        ))}
      </div>
      <div className="sim-history__actions">
        {TOPICS.map((topic) => (
          <button
            key={topic}
            type="button"
            onClick={() => {
              const reply = service.talk(uid, topic);
              kept.log.push({ who: "you", text: topic }, { who: mind?.name ?? uid, text: reply?.say ?? "…" });
              kept.log = kept.log.slice(-12);
              refresh();
            }}
          >
            {topic}
          </button>
        ))}
      </div>
    </>
  );
}

const TraitsSchema = s.struct({
  warmth: s.float(0.5, { min: 0, max: 1 }),
  grumpiness: s.float(0.5, { min: 0, max: 1 }),
  timidity: s.float(0.5, { min: 0, max: 1 }),
  curiosity: s.float(0.5, { min: 0, max: 1 }),
});

const EVENTS = [
  { label: "a visit", what: "visited", feeling: 0.4 },
  { label: "a stomp", what: "stomped on me", feeling: -1 },
  { label: "flowers", what: "brought flowers", feeling: 0.8 },
] as const;

/**
 * Personality Studio v1 (plan P5.9): give the selected thing a mind, tune its personality cards (traits,
 * responses), try it on the test stage (talk, fire events) and read how it's doing (needs, memories, relations).
 */
export function Studio(props: {
  readonly service: MindService;
  selected(): string | undefined;
  attach(uid: string, name: string): void;
  shape(uid: string, next: { name: string; traits: Traits; responses: readonly Response[] }): void;
  fire(uid: string, what: string, feeling: number): void;
  time(): number;
}) {
  const refresh = useTick();
  const [name, setName] = useState("Old bridge");
  const minds = props.service.minds();
  const selected = props.selected();
  const uid =
    kept.uid && minds.includes(kept.uid)
      ? kept.uid
      : selected && minds.includes(selected)
        ? selected
        : minds[0];
  const mind = uid ? props.service.state(uid) : undefined;

  return (
    <>
      {selected && !minds.includes(selected) && (
        <div className="files__row">
          <input type="text" aria-label="mind name" value={name} onChange={(e) => setName(e.target.value)} />
          <button
            type="button"
            onClick={() => {
              props.attach(selected, name || "Someone");
              kept.uid = selected;
              refresh();
            }}
          >
            give it a mind
          </button>
        </div>
      )}
      {!mind && <div className="files__note">Select a wall, a house or a shape, then give it a mind.</div>}
      {mind && uid && (
        <>
          <div className="sim-history__actions">
            {minds.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === uid}
                onClick={() => {
                  kept.uid = id;
                  refresh();
                }}
              >
                {props.service.state(id)?.name ?? id}
              </button>
            ))}
          </div>
          <div className="sim-panel__sub">personality</div>
          <SchemaForm
            schema={TraitsSchema}
            value={mind.traits as unknown as Record<string, unknown>}
            onChange={(key, value) =>
              props.shape(uid, {
                name: mind.name,
                traits: { ...mind.traits, [key]: value },
                responses: mind.responses,
              })
            }
          />
          <div className="sim-panel__sub">test stage</div>
          <div className="sim-history__actions">
            {EVENTS.map((event) => (
              <button
                key={event.what}
                type="button"
                onClick={() => props.fire(uid, event.what, event.feeling)}
              >
                {event.label}
              </button>
            ))}
          </div>
          <div className="sim-panel__sub">how it's doing</div>
          <div className="files__note">
            company {mind.needs.company.toFixed(2)} · safety {mind.needs.safety.toFixed(2)} ·{" "}
            {Object.entries(mind.relations)
              .map(([who, feeling]) => `${who} ${feeling > 0 ? "♥" : "✗"}${Math.abs(feeling).toFixed(1)}`)
              .join(", ") || "no relations yet"}
          </div>
          {[...mind.memory]
            .sort((a, b) => b.at - a.at)
            .slice(0, 6)
            .map((memory) => (
              <div key={`${memory.at}:${memory.what}`} className="files__note">
                {Math.round(props.time() - memory.at)} s ago: {memory.who} {memory.what} (
                {Math.round(memory.strength * 100)}%)
              </div>
            ))}
          <div className="sim-panel__sub">responses ({mind.responses.length})</div>
          {mind.responses.slice(0, 8).map((response, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: responses are edited in place by position
            <div key={i} className="files__note">
              <strong>{response.topic}</strong>{" "}
              {response.when.length ? `if ${response.when.join(" and ")}` : "otherwise"}: “{response.say}”
              {response.effect ? ` + ${response.effect}` : ""}
            </div>
          ))}
        </>
      )}
    </>
  );
}
