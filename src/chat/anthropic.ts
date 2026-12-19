/** Anthropic Messages API call shared by the browser (own-key mode) and the Cloudflare Worker. */
import { LIMITS, SYSTEM_PROMPT, type ChatMessage } from "./prompt";
import type { ChatTools } from "./tools";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const MAX_TOOL_ROUNDS = 5;
export class ChatError extends Error {}

type Block = { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> };
type ApiMessage = { role: "user" | "assistant"; content: string | Block[] | { type: "tool_result"; tool_use_id: string; content: string }[] };

/**
 * One chat turn with the dataset as a cached system block. When `tools` is given, the model may call them
 * (shortest path, rankings, counts) and the loop feeds the results back until it answers.
 */
export async function callAnthropic({ apiKey, model, context, messages, browser = false, signal, tools }: { apiKey: string; model: string; context: string; messages: ChatMessage[]; browser?: boolean; signal?: AbortSignal; tools?: ChatTools }): Promise<string> {
    const headers: Record<string, string> = { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" };
    if (browser) headers["anthropic-dangerous-direct-browser-access"] = "true";
    const conversation: ApiMessage[] = messages.map((message) => ({ role: message.role, content: message.content }));

    for (let round = 0; ; round++) {
        const useTools = Boolean(tools) && round < MAX_TOOL_ROUNDS;
        const response = await fetch(ANTHROPIC_URL, {
            method: "POST", headers, signal,
            body: JSON.stringify({
                model, max_tokens: LIMITS.maxOutputTokens,
                system: [{ type: "text", text: SYSTEM_PROMPT }, { type: "text", text: context, cache_control: { type: "ephemeral" } }],
                ...(tools ? { tools: tools.definitions, ...(useTools ? {} : { tool_choice: { type: "none" } }) } : {}),
                messages: conversation
            })
        });
        const body = await response.json().catch(() => ({})) as { content?: Block[]; stop_reason?: string; error?: { message?: string } };
        if (!response.ok) {
            const reason = body.error?.message ?? `HTTP ${response.status}`;
            throw new ChatError(response.status === 401 ? "The API key was rejected. Check it in the assistant settings." : response.status === 429 ? "Rate limit reached. Wait a moment and try again." : `Claude returned an error: ${reason}`);
        }
        const content = body.content ?? [];
        const calls = content.filter((block) => block.type === "tool_use");
        if (body.stop_reason === "tool_use" && calls.length && useTools) {
            conversation.push({ role: "assistant", content });
            conversation.push({ role: "user", content: calls.map((call) => ({ type: "tool_result" as const, tool_use_id: call.id!, content: tools!.run(call.name!, call.input ?? {}) })) });
            continue;
        }
        const text = content.filter((block) => block.type === "text").map((block) => block.text ?? "").join("").trim();
        if (body.stop_reason === "refusal") throw new ChatError("Claude declined to answer that question as asked. Try asking about one person's connections instead.");
        if (!text) throw new ChatError(body.stop_reason === "max_tokens" ? "That question needs a longer answer than the assistant allows. Try narrowing it, for example to one person or one organization." : `Claude returned an empty answer${body.stop_reason ? ` (stop reason: ${body.stop_reason})` : ""}.`);
        return body.stop_reason === "max_tokens" ? `${text}\n\n*(Answer cut short at the length limit. Ask a narrower follow-up for the rest.)*` : text;
    }
}
