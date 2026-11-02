import { definePlugin } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import type { UiRegistry } from "@sq/sim-ui";
import { ShieldCheck } from "lucide-react";
import { useReducer } from "react";
import type { PolicyService } from "./index.ts";
import { authorizer, capsOf, MODES, type Mode, type PolicyState } from "./policy.ts";

const PolicySettings = s.struct({
  /** What players may do: creative (build anything), survival (draw, no game master tools), adventure (no building). */
  mode: s.enumOf(MODES, "creative"),
  /** Extra roles: role → capability patterns ("build.*"). */
  roles: s.record(s.json([])),
  /** Who has which role: actor id → role. */
  actors: s.record(s.string()),
});

export const policyModule = definePlugin({
  settings: PolicySettings,
  setup(ctx) {
    const settings = ctx.liveSettings();
    // Read from the config so a mode change applies to the very next command (client preview and server alike).
    const state = (): PolicyState => ({
      mode: (ctx.config.world.get("policy.mode") as Mode | undefined) ?? settings.mode,
      roles: settings.roles as PolicyState["roles"],
      actors: { ...settings.actors, ...joined },
    });
    ctx.commands.setAuthorize(authorizer(state));
    // Roles of players who logged in to a region server (plan P7.1): kept for the session only, never saved.
    const joined: Record<string, string> = {};
    const service: PolicyService = {
      join(actor, roles) {
        const role = ["gm", ...Object.keys(settings.roles)].find((r) => roles.includes(r));
        if (role) joined[actor] = role;
        else delete joined[actor];
      },
      leave(actor) {
        delete joined[actor];
      },
    };
    ctx.provide("policy", service);

    const ui = ctx.build === "gm" ? ctx.use<UiRegistry>("ui") : undefined;
    const removeOption = ui?.addOption({
      id: "policy.rules",
      workspace: "players",
      pinned: true,
      label: "Rules",
      icon: ShieldCheck,
      order: 47,
      body: () => (
        <Rules
          state={state}
          setMode={(mode) =>
            ctx.commands.issue("config.set", { key: "policy.mode", value: JSON.stringify(mode) })
          }
        />
      ),
    });

    return () => {
      removeOption?.();
      ctx.commands.setAuthorize(undefined);
    };
  },
});

function Rules({ state, setMode }: { state(): PolicyState; setMode(mode: Mode): void }) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const current = state();
  return (
    <>
      <div className="sim-panel__sub">game mode</div>
      <div className="sim-history__actions">
        {MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={current.mode === mode}
            onClick={() => {
              setMode(mode);
              refresh();
            }}
          >
            {mode}
          </button>
        ))}
      </div>
      <div className="files__note">
        Players may: {capsOf(current, "player").join(", ") || "only look around"}
      </div>
      <div className="files__note">You (game master) may do everything.</div>
    </>
  );
}
