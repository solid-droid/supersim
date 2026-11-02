import { definePlugin } from "@sq/sim-core";
import type { UiRegistry } from "@sq/sim-ui";
import { Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type Account,
  type AuditEntry,
  type Card,
  createDesk,
  type Desk,
  describeEntry,
  type HubCall,
} from "./desk.ts";

type Roles = Record<string, readonly string[]>;

export const playersModule = definePlugin({
  setup(ctx) {
    const ui = ctx.use<UiRegistry>("ui");
    const call = ctx.use<HubCall>("hub.call");
    const desk = call ? createDesk(call) : undefined;
    // The roles editor writes the policy's roles (role → capability patterns) on the world layer (undoable).
    const roles = () =>
      (ctx.config.world.get("policy.roles") ?? ctx.config.project.get("policy.roles") ?? {}) as Roles;
    const setRoles = (next: Roles) =>
      ctx.commands.issue("config.set", { key: "policy.roles", value: JSON.stringify(next) });
    const remove = ui?.addOption({
      id: "players.view",
      workspace: "players",
      label: "Players",
      icon: Users,
      order: 46,
      body: () => <PlayerView desk={desk} roles={roles} setRoles={setRoles} />,
    });
    return () => remove?.();
  },
});

const TABS = ["players", "roles", "audit"] as const;

function PlayerView({
  desk,
  roles,
  setRoles,
}: {
  desk: Desk | undefined;
  roles(): Roles;
  setRoles(next: Roles): void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("players");
  return (
    <>
      <div className="sim-history__actions">
        {TABS.map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === "roles" ? (
        <RolesEditor roles={roles} setRoles={setRoles} />
      ) : !desk ? (
        <div className="files__note">
          Start the hub to see players: accounts, items and the audit log live there.
        </div>
      ) : tab === "players" ? (
        <PlayerList desk={desk} roles={roles} />
      ) : (
        <AuditLog desk={desk} />
      )}
    </>
  );
}

/** Runs a hub call, keeping its error to show (the hub says why, e.g. "no such account"). */
function useHub() {
  const [error, setError] = useState("");
  const run = useCallback(async (job: () => Promise<unknown>) => {
    try {
      setError("");
      await job();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(
        message.includes("unknown command `simhub.")
          ? "This hub has no SuperSim player database yet: rebuild and restart the hub."
          : message,
      );
    }
  }, []);
  return { error, run };
}

function PlayerList({ desk, roles }: { desk: Desk; roles(): Roles }) {
  const [accounts, setAccounts] = useState<readonly Account[]>([]);
  const [open, setOpen] = useState<string>();
  const { error, run } = useHub();
  const load = useCallback(() => run(async () => setAccounts(await desk.accounts())), [desk, run]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <>
      <div className="sim-panel__sub">players ({accounts.length})</div>
      {error && <div className="files__note">{error}</div>}
      {accounts.length === 0 && !error && <div className="files__note">No accounts yet.</div>}
      {accounts.map((account) => (
        <div key={account.id}>
          <button
            type="button"
            className="sim-list__item"
            aria-expanded={open === account.id}
            onClick={() => setOpen(open === account.id ? undefined : account.id)}
          >
            {account.name}
            <small>{account.roles.join(", ") || "player"}</small>
          </button>
          {open === account.id && (
            <PlayerCard
              desk={desk}
              account={account}
              knownRoles={["gm", ...Object.keys(roles())]}
              changed={load}
            />
          )}
        </div>
      ))}
    </>
  );
}

function PlayerCard({
  desk,
  account,
  knownRoles,
  changed,
}: {
  desk: Desk;
  account: Account;
  knownRoles: readonly string[];
  changed(): void;
}) {
  const [card, setCard] = useState<Card>();
  const [text, setText] = useState({ title: "", item: "", count: 1, cap: "", days: 1, reason: "" });
  const { error, run } = useHub();
  const load = useCallback(
    () => run(async () => setCard(await desk.card(account.id))),
    [desk, account.id, run],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const act = (job: () => Promise<unknown>) =>
    run(async () => {
      await job();
      await load();
      changed();
    });
  const field = (key: keyof typeof text, placeholder: string) => (
    <input
      type={typeof text[key] === "number" ? "number" : "text"}
      placeholder={placeholder}
      value={text[key]}
      onChange={(e) =>
        setText({ ...text, [key]: typeof text[key] === "number" ? Number(e.target.value) : e.target.value })
      }
    />
  );
  return (
    <div className="sim-form">
      <div className="sim-history__actions">
        {knownRoles.map((role) => {
          const has = account.roles.includes(role);
          return (
            <button
              key={role}
              type="button"
              aria-pressed={has}
              onClick={() => act(() => desk.role(account.id, role, !has))}
            >
              {role}
            </button>
          );
        })}
      </div>
      <div className="files__note">
        Items: {card?.inventory.map((i) => `${i.item} ×${i.count}`).join(", ") || "none"} · Grants:{" "}
        {card?.caps.join(", ") || "none"}
      </div>
      <div className="sim-form__row">
        {field("title", "title")}
        <button
          type="button"
          disabled={!text.title}
          onClick={() => act(() => desk.title(account.id, text.title))}
        >
          give title
        </button>
      </div>
      <div className="sim-form__row">
        {field("item", "item (negative count takes)")}
        <span>
          {field("count", "count")}
          <button
            type="button"
            disabled={!text.item}
            onClick={() => act(() => desk.item(account.id, text.item, text.count))}
          >
            give
          </button>
        </span>
      </div>
      <div className="sim-form__row">
        {field("cap", "capability, e.g. build.*")}
        <span>
          {field("days", "days (0: for good)")}
          <button
            type="button"
            disabled={!text.cap}
            onClick={() => act(() => desk.grant(account.id, text.cap, text.days))}
          >
            grant
          </button>
        </span>
      </div>
      <div className="sim-form__row">
        {field("reason", "ban reason")}
        <button
          type="button"
          disabled={!text.reason || text.days <= 0}
          onClick={() => act(() => desk.ban(account.id, text.days, text.reason))}
        >
          ban {text.days} day{text.days === 1 ? "" : "s"}
        </button>
      </div>
      {error && <div className="files__note">{error}</div>}
    </div>
  );
}

function AuditLog({ desk }: { desk: Desk }) {
  const [entries, setEntries] = useState<readonly AuditEntry[]>([]);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const { error, run } = useHub();
  const load = useCallback(
    () =>
      run(async () => {
        const [log, accounts] = await Promise.all([desk.audit(50), desk.accounts()]);
        setEntries(log);
        setNames(new Map(accounts.map((a) => [a.id, a.name])));
      }),
    [desk, run],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const revert = (id: number) =>
    run(async () => {
      await desk.revert(id);
      await load();
    });
  return (
    <>
      <div className="sim-panel__sub">audit log (newest first)</div>
      {error && <div className="files__note">{error}</div>}
      {entries.map((entry) => (
        <div key={entry.id} className="sim-list__item">
          <span style={entry.reverted ? { textDecoration: "line-through" } : {}}>
            {describeEntry(entry, names)}
          </span>
          <small>{new Date(entry.time).toLocaleString()}</small>
          {entry.revertible && !entry.reverted && (
            <button type="button" onClick={() => revert(entry.id)}>
              revert
            </button>
          )}
        </div>
      ))}
    </>
  );
}

function RolesEditor({ roles, setRoles }: { roles(): Roles; setRoles(next: Roles): void }) {
  const [draft, setDraft] = useState(() =>
    Object.entries(roles()).map(([role, caps]) => ({ role, caps: caps.join(", ") })),
  );
  const [name, setName] = useState("");
  const save = (next: typeof draft) => {
    setDraft(next);
    setRoles(
      Object.fromEntries(
        next.map(({ role, caps }) => [
          role,
          caps
            .split(",")
            .map((c) => c.trim())
            .filter(Boolean),
        ]),
      ),
    );
  };
  return (
    <div className="sim-form">
      <div className="sim-panel__sub">roles and what they may do</div>
      <div className="files__note">
        Capabilities are patterns like build.*, magic.field or * (everything).
      </div>
      {draft.map((row, index) => (
        <div key={row.role} className="sim-form__row">
          <span className="sim-form__label">{row.role}</span>
          <input
            type="text"
            value={row.caps}
            onChange={(e) =>
              setDraft(draft.map((r, i) => (i === index ? { ...r, caps: e.target.value } : r)))
            }
            onBlur={() => save(draft)}
          />
        </div>
      ))}
      <div className="sim-form__row">
        <input type="text" placeholder="new role" value={name} onChange={(e) => setName(e.target.value)} />
        <button
          type="button"
          disabled={!name || name === "gm" || draft.some((r) => r.role === name)}
          onClick={() => {
            save([...draft, { role: name, caps: "" }]);
            setName("");
          }}
        >
          add role
        </button>
      </div>
      <div className="files__note">The gm role may always do everything.</div>
    </div>
  );
}
