/** Anthropic Messages API call shared by the browser (own-key mode) and the Cloudflare Worker. */
import { LIMITS, SYSTEM_PROMPT, type ChatMessage } from "./prompt";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
export class ChatError extends Error {}

/** One Messages API call with the dataset as a cached system block. Used by the browser and by the Worker. */
export async function callAnthropic({ apiKey, model, context, messages, browser = false, signal }: { apiKey: string; model: string; context: string; messages: ChatMessage[]; browser?: boolean; signal?: AbortSignal }): Promise<string> {
    const headers: Record<string, string> = { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" };
    if (browser) headers["anthropic-dangerous-direct-browser-access"] = "true";
    const response = await fetch(ANTHROPIC_URL, {
        method: "POST", headers, signal,
        body: JSON.stringify({
            model, max_tokens: LIMITS.maxOutputTokens,
            system: [{ type: "text", text: SYSTEM_PROMPT }, { type: "text", text: context, cache_control: { type: "ephemeral" } }],
            messages
        })
    });
    const body = await response.json().catch(() => ({})) as { content?: { type: string; text?: string }[]; stop_reason?: string; error?: { message?: string } };
    if (!response.ok) {
        const reason = body.error?.message ?? `HTTP ${response.status}`;
        throw new ChatError(response.status === 401 ? "The API key was rejected. Check it in the assistant settings." : response.status === 429 ? "Rate limit reached. Wait a moment and try again." : `Claude returned an error: ${reason}`);
    }
    const text = (body.content ?? []).filter((block) => block.type === "text").map((block) => block.text ?? "").join("").trim();
    if (body.stop_reason === "refusal") throw new ChatError("Claude declined to answer that question as asked. Try asking about one person's connections instead.");
    if (!text) throw new ChatError(body.stop_reason === "max_tokens" ? "That question needs a longer answer than the assistant allows. Try narrowing it, for example to one person or one organization." : `Claude returned an empty answer${body.stop_reason ? ` (stop reason: ${body.stop_reason})` : ""}.`);
    return body.stop_reason === "max_tokens" ? `${text}\n\n*(Answer cut short at the length limit. Ask a narrower follow-up for the rest.)*` : text;
}
