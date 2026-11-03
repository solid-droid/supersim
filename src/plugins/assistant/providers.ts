import type Anthropic from "@anthropic-ai/sdk";
import type { ChatMessage, ChatProvider, HubCall, ToolCall, ToolInfo } from "./index.ts";

/**
 * Models without native tool calling (the hub's local model, most OpenAI-compatible servers) answer in this JSON
 * shape; the tool list goes into the system prompt.
 */
const JSON_PROTOCOL = `Answer with JSON only, no other text:
{"say": "what you tell the person", "calls": [{"tool": "<tool name>", "args": { ... }}]}
Use "calls": [] when you are done. Tools (name: description; JSON Schema of args):`;

export function jsonSystem(system: string, tools: readonly ToolInfo[]): string {
  const list = tools.map((tool) => `- ${tool.name}: ${tool.description}; ${JSON.stringify(tool.schema)}`);
  return `${system}\n\n${JSON_PROTOCOL}\n${list.join("\n")}`;
}

/** Reads a JSON-protocol answer; text that isn't JSON is taken as a plain reply without calls. */
export function parseJsonReply(text: string, nextId: () => string): { text: string; calls: ToolCall[] } {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { text: text.trim(), calls: [] };
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as { say?: unknown; calls?: unknown };
    const calls = Array.isArray(parsed.calls)
      ? parsed.calls
          .filter((call): call is { tool: string; args?: unknown } => typeof call?.tool === "string")
          .map((call) => ({ id: nextId(), tool: call.tool, args: call.args ?? {} }))
      : [];
    return { text: typeof parsed.say === "string" ? parsed.say : "", calls };
  } catch {
    return { text: text.trim(), calls: [] };
  }
}

/** The conversation as plain turns for text-only models (tool results read as notes from the app). */
function plainTurns(messages: readonly ChatMessage[]): { role: "user" | "assistant"; content: string }[] {
  return messages.map((message) => {
    if (message.role === "tool")
      return {
        role: "user",
        content: `[result of ${message.tool}${message.ok ? "" : " (failed)"}] ${message.text}`,
      };
    if (message.role === "assistant")
      return {
        role: "assistant",
        content: JSON.stringify({
          say: message.text,
          calls: (message.calls ?? []).map(({ tool, args }) => ({ tool, args })),
        }),
      };
    return { role: "user", content: message.text };
  });
}

const counter = () => {
  const state = { next: 1 };
  return () => `call-${state.next++}`;
};

/** The hub's local model (`ai.chat`): free, offline, no key. The default. */
export function hubProvider(call: HubCall, model: string): ChatProvider {
  const nextId = counter();
  return {
    id: "hub",
    async reply(system, messages, tools) {
      const prompt = plainTurns(messages)
        .map((turn) => `${turn.role === "user" ? "PERSON" : "YOU"}: ${turn.content}`)
        .join("\n\n");
      const response = (await call("ai.chat", {
        system: jsonSystem(system, tools),
        prompt,
        ...(model ? { model } : {}),
      })) as { text?: string };
      return parseJsonReply(response.text ?? "", nextId);
    },
  };
}

/** Any OpenAI-compatible server: Ollama (http://localhost:11434/v1), llama.cpp, LM Studio, or a hosted one. */
export function openAiCompatibleProvider(
  baseUrl: string,
  model: string,
  key: string | undefined,
): ChatProvider {
  const nextId = counter();
  return {
    id: "openai-compatible",
    async reply(system, messages, tools) {
      const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: jsonSystem(system, tools) }, ...plainTurns(messages)],
        }),
      });
      if (!response.ok) throw new Error(`${baseUrl}: HTTP ${response.status}`);
      const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
      return parseJsonReply(body.choices?.[0]?.message?.content ?? "", nextId);
    },
  };
}

/** Tool names may only hold letters, digits, _ and -: `gm.spawn` travels as `gm__spawn`. */
const toWire = (name: string) => name.replaceAll(".", "__");
const fromWire = (name: string) => name.replaceAll("__", ".");

/**
 * Claude through the Anthropic API with the person's own key (kept on this device only). Native tool use; the
 * model's own content blocks are kept and sent back unchanged, as the API expects.
 */
export function anthropicProvider(key: string, model: string): ChatProvider {
  return {
    id: "anthropic",
    async reply(system, messages, tools) {
      const { default: AnthropicClient } = await import("@anthropic-ai/sdk");
      const client = new AnthropicClient({ apiKey: key, dangerouslyAllowBrowser: true });
      type Param = Anthropic.Beta.BetaMessageParam;
      const wire: Param[] = [];
      for (const message of messages) {
        if (message.role === "tool") {
          const result: Anthropic.Beta.BetaToolResultBlockParam = {
            type: "tool_result",
            tool_use_id: message.id,
            content: message.text,
            is_error: !message.ok,
          };
          const last = wire.at(-1);
          // Every result of one step goes back in a single user message.
          if (last?.role === "user" && Array.isArray(last.content)) last.content.push(result);
          else wire.push({ role: "user", content: [result] });
        } else if (message.role === "user") wire.push({ role: "user", content: message.text });
        else {
          const raw = message.raw as Param["content"] | undefined;
          if (raw) wire.push({ role: "assistant", content: raw });
          else if (message.text) wire.push({ role: "assistant", content: message.text });
        }
      }
      const response = await client.beta.messages.create({
        model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system,
        tools: tools.map((tool) => ({
          name: toWire(tool.name),
          description: tool.description,
          input_schema: tool.schema as Anthropic.Beta.BetaTool.InputSchema,
        })),
        messages: wire,
      });
      if (response.stop_reason === "refusal")
        return { text: "(the model declined this request)", calls: [], raw: response.content };
      const text = response.content
        .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
        .map((block) => block.text)
        .join("\n");
      const calls = response.content
        .filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use")
        .map((block) => ({ id: block.id, tool: fromWire(block.name), args: block.input }));
      return { text, calls, raw: response.content };
    },
  };
}
