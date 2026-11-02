import type { AgentService } from "@sq/sim-plugin-mcp";
import { useState } from "react";
import type { ChatMessage, ChatProvider } from "./index.ts";
import { type ContextProvider, runTurn } from "./turn.ts";

/** Everything the chat card needs from the plugin. */
export interface AssistantChat {
  readonly agent: AgentService;
  /** The model to use, or why there is none yet. */
  provider(): ChatProvider | string;
  readonly context: readonly ContextProvider[];
  settings(): { readonly provider: string };
  setProvider(provider: string): void;
  key(): string;
  setKey(key: string): void;
}

const CHOICES = [
  { id: "hub", label: "local (hub)" },
  { id: "openai-compatible", label: "Ollama / OpenAI-compatible" },
  { id: "anthropic", label: "Claude (own key)" },
] as const;

/** Keeps the conversation while the panel is closed and reopened. */
const kept: { messages: ChatMessage[] } = { messages: [] };

function Line({ message }: { readonly message: ChatMessage }) {
  if (message.role === "tool")
    return (
      <div className="files__note">
        {message.ok ? "✓" : "✗"} {message.tool}
        {message.ok ? "" : `: ${message.text}`}
      </div>
    );
  if (!message.text) return null;
  return (
    <div className={message.role === "user" ? "assistant__user" : "assistant__reply"}>{message.text}</div>
  );
}

/** The assistant's chat card (plan §3.7): ask, watch it work, undo the whole turn in one step. */
export function ChatCard({ chat }: { readonly chat: AssistantChat }) {
  const [messages, setMessages] = useState<readonly ChatMessage[]>(kept.messages);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [, setChoice] = useState(chat.settings().provider);
  const [key, setKey] = useState(chat.key());
  const show = (next: readonly ChatMessage[]) => {
    kept.messages = [...next];
    setMessages(kept.messages);
  };

  const send = async () => {
    const request = draft.trim();
    const provider = chat.provider();
    if (!request || busy) return;
    if (typeof provider === "string") {
      setProblem(provider);
      return;
    }
    setDraft("");
    setProblem(undefined);
    setBusy(true);
    try {
      show(
        await runTurn(
          { provider, agent: chat.agent, context: chat.context, onUpdate: show },
          messages,
          request,
        ),
      );
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const current = chat.settings().provider;
  return (
    <>
      <div className="sim-history__actions">
        {CHOICES.map((choice) => (
          <button
            key={choice.id}
            type="button"
            aria-pressed={current === choice.id}
            onClick={() => {
              chat.setProvider(choice.id);
              setChoice(choice.id);
              setKey(chat.key());
            }}
          >
            {choice.label}
          </button>
        ))}
      </div>
      {current !== "hub" && (
        <div className="files__row">
          <input
            type="password"
            aria-label="API key"
            placeholder={
              current === "anthropic" ? "Anthropic API key (stays on this device)" : "API key (optional)"
            }
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              chat.setKey(e.target.value);
            }}
          />
        </div>
      )}
      <div className="assistant__log">
        {messages.length === 0 && (
          <div className="files__note">
            Try: "put a fence line from 0,0 to 10,0" or "make the selected box red".
          </div>
        )}
        {messages.map((message, index) => (
          // Messages only ever append, so the position is a stable key.
          // biome-ignore lint/suspicious/noArrayIndexKey: append-only list
          <Line key={index} message={message} />
        ))}
        {busy && <div className="files__note">thinking…</div>}
      </div>
      {problem && <div className="files__card files__card--problem">{problem}</div>}
      <div className="files__row">
        <input
          type="text"
          aria-label="message"
          placeholder="Ask the assistant…"
          value={draft}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void send();
          }}
        />
        <button type="button" disabled={busy || !draft.trim()} onClick={() => void send()}>
          send
        </button>
      </div>
      <div className="sim-history__actions">
        <button type="button" disabled={busy || messages.length === 0} onClick={() => show([])}>
          new chat
        </button>
      </div>
    </>
  );
}
