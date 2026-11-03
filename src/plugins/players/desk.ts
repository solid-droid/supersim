/**
 * The Player View's calls to the hub's player database (plan P7.7). Every change goes through `simhub.*`
 * commands, which audit it; the audit log can revert most of them.
 */

export type HubCall = (command: string, args: Record<string, unknown>) => Promise<unknown>;

export interface Account {
  readonly id: string;
  readonly name: string;
  readonly lastSeen: number | null;
  readonly roles: readonly string[];
}

export interface AuditEntry {
  readonly id: number;
  readonly time: number;
  readonly actor: string;
  readonly action: string;
  readonly target: string;
  readonly detail: unknown;
  readonly revertible: boolean;
  readonly reverted: boolean;
}

export interface Card {
  readonly inventory: readonly { readonly item: string; readonly count: number }[];
  readonly caps: readonly string[];
}

const DAY = 24 * 60 * 60 * 1000;

export function createDesk(call: HubCall) {
  return {
    accounts: async () => (await call("simhub.accounts", {})) as Account[],
    audit: async (limit = 50) => (await call("simhub.audit", { limit })) as AuditEntry[],
    async card(account: string): Promise<Card> {
      const [inventory, caps] = await Promise.all([
        call("simhub.inventory", { account }),
        call("simhub.caps", { account }),
      ]);
      return { inventory: inventory as Card["inventory"], caps: caps as string[] };
    },
    role: (account: string, role: string, on: boolean) => call("simhub.role", { account, role, on }),
    title: (account: string, title: string) => call("simhub.title", { account, title, on: true }),
    item: (account: string, item: string, count: number) => call("simhub.item", { account, item, count }),
    /** A capability for a while (days; 0: for good). */
    grant: (account: string, cap: string, days: number, now = Date.now()) =>
      call("simhub.grant", days > 0 ? { account, cap, expires: now + days * DAY } : { account, cap }),
    ban: (account: string, days: number, reason: string, now = Date.now()) =>
      call("simhub.ban", { account, until: now + days * DAY, reason }),
    revert: (id: number) => call("simhub.revert", { id }),
  };
}

export type Desk = ReturnType<typeof createDesk>;

/** One line of the audit log, said plainly. */
export function describeEntry(entry: AuditEntry, names: ReadonlyMap<string, string>): string {
  const who = names.get(entry.target) ?? entry.target;
  const detail = (entry.detail ?? {}) as Record<string, unknown>;
  const value = detail.role ?? detail.title ?? detail.item ?? detail.cap ?? detail.currency ?? "";
  const verb: Record<string, string> = {
    "role.give": "gave the role",
    "role.take": "took the role",
    "title.give": "gave the title",
    "title.take": "took the title",
    "inventory.add": "changed items:",
    "grant.give": "granted",
    "grant.take": "took back",
    ban: "banned",
    unban: "lifted the ban on",
    "ledger.append": "ledger:",
    "account.create": "created the account",
    "account.delete": "deleted the data of",
  };
  const amount = detail.count ?? detail.amount;
  const what = [verb[entry.action] ?? entry.action, value, amount === undefined ? "" : String(amount)]
    .filter(Boolean)
    .join(" ");
  return `${entry.actor} ${what} → ${who}`;
}
