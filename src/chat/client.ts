/**
 * Sends a conversation to Claude, either through the Power Atlas Cloudflare Worker (hosted mode)
 * or straight from the browser with the user's own Anthropic API key (bring-your-own-key mode).
 */
import type { Snapshot } from "../domain/types";
import { buildChatContext } from "./context";
import { DEFAULT_MODEL, LIMITS, type ChatMessage } from "./prompt";
import { callAnthropic, ChatError } from "./anthropic";
import { chatTools } from "./tools";
export { ChatError } from "./anthropic";

/** Set at build time from the GitHub repository variable CHAT_ENDPOINT; empty means no hosted chat. */
export const HOSTED_ENDPOINT: string = (import.meta.env.VITE_CHAT_ENDPOINT as string | undefined)?.trim() ?? "";

export type ChatMode = "hosted" | "own-key";
export interface ChatSettings { mode: ChatMode; apiKey?: string; model?: string }

/** Keeps the request within the limits the Worker enforces, dropping the oldest turns first. */
export function trimConversation(messages: ChatMessage[]): ChatMessage[] {
    const trimmed = messages.slice(-LIMITS.maxMessages).map((message) => ({ ...message, content: message.content.slice(0, LIMITS.maxMessageChars) }));
    while (trimmed.length && trimmed[0].role !== "user") trimmed.shift();
    return trimmed;
}

export async function sendChat(messages: ChatMessage[], snapshot: Snapshot, settings: ChatSettings, signal?: AbortSignal): Promise<string> {
    const conversation = trimConversation(messages);
    if (settings.mode === "hosted") {
        if (!HOSTED_ENDPOINT) throw new ChatError("The hosted assistant isn't set up for this site yet. Use your own API key instead.");
        const response = await fetch(HOSTED_ENDPOINT, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: conversation }), signal });
        const body = await response.json().catch(() => ({})) as { reply?: string; error?: string };
        if (!response.ok || !body.reply) throw new ChatError(body.error ?? `The assistant is unavailable (${response.status}).`);
        return body.reply;
    }
    if (!settings.apiKey) throw new ChatError("Enter your Anthropic API key in the assistant settings.");
    return callAnthropic({ apiKey: settings.apiKey, model: settings.model ?? DEFAULT_MODEL, context: buildChatContext(snapshot), messages: conversation, browser: true, signal, tools: chatTools(snapshot) });
}

