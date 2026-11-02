import { useEffect, useReducer } from "react";
import { type AgentService, HUB_PREFIX } from "./index.ts";

const preview = (args: unknown) => {
  const text = JSON.stringify(args);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
};

/** The Agents panel: calls waiting for an answer, and what agents can use. */
export function AgentsPanel({ agent, online }: { readonly agent: AgentService; readonly online: boolean }) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => agent.subscribe(refresh), [agent]);
  const pending = agent.pending();
  const tools = agent.tools();

  return (
    <>
      {pending.map((call) => (
        <div key={call.id} className="files__card">
          <strong>{call.caller}</strong> wants to run <code>{call.tool}</code>
          <div className="files__note">{preview(call.args)}</div>
          <div className="sim-history__actions">
            <button type="button" onClick={() => agent.answer(call.id, true)}>
              allow
            </button>
            <button type="button" onClick={() => agent.answer(call.id, false)}>
              refuse
            </button>
          </div>
        </div>
      ))}
      <div className="sim-panel__sub">
        {online
          ? `Shared with MCP clients through the hub as ${HUB_PREFIX}*`
          : "Not shared: no hub running (or sharing is off in settings)."}
      </div>
      <div className="sim-panel__sub">{tools.length} tools</div>
      {tools.map((tool) => (
        <div key={tool.name} className="sim-list__item">
          <span>
            {tool.name} <small>{tool.mutates ? agent.permission(tool.name) : "read"}</small>
          </span>
        </div>
      ))}
    </>
  );
}
