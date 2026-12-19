/**
 * Power Atlas chat proxy (Cloudflare Worker).
 *
 * POST { messages: [{ role, content }, …] }  →  { reply }
 *
 * The Worker keeps the Anthropic API key secret, reads the *published* dataset from the public site
 * (so it can only ever talk about what is already public), and enforces origin, size and rate limits
 * so it cannot be used as a general-purpose AI proxy.
 */
import { readSnapshot } from "../../src/data/collections";
import { buildChatContext } from "../../src/chat/context";
import { callAnthropic, ChatError } from "../../src/chat/anthropic";
import { chatTools, type ChatTools } from "../../src/chat/tools";
import { DEFAULT_MODEL, LIMITS, type ChatMessage } from "../../src/chat/prompt";

export interface Env {
    ANTHROPIC_API_KEY: string;
    /** Base URL of the published data, ending in /data/ */
    DATA_URL?: string;
    /** Comma-separated origins allowed to call the Worker. */
    ALLOWED_ORIGINS?: string;
    MODEL?: string;
    /** Optional Cloudflare rate-limiting binding (see wrangler.toml). */
    CHAT_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const DEFAULT_DATA_URL = "https://trentenmuw.github.io/PowerAtlas/data/";
const DEFAULT_ORIGINS = "https://trentenmuw.github.io,app://power-atlas,http://localhost:5173,http://localhost:4173";
const CONTEXT_TTL_MS = 10 * 60 * 1000;
let cached: { context: string; tools: ChatTools; loadedAt: number; source: string } | undefined;
// Best-effort per-instance limiter, used when no rate-limiting binding is configured.
const recent = new Map<string, number[]>();

async function datasetContext(env: Env): Promise<{ context: string; tools: ChatTools }> {
    const base = env.DATA_URL ?? DEFAULT_DATA_URL;
    if (cached && cached.source === base && Date.now() - cached.loadedAt < CONTEXT_TTL_MS) return cached;
    const snapshot = await readSnapshot(async (file) => {
        const response = await fetch(`${base}${file}`, { cf: { cacheTtl: 300 } } as RequestInit);
        if (!response.ok) throw new Error(`Could not load ${file} (${response.status})`);
        return response.json();
    });
    if (snapshot.manifest.preview) throw new Error("Refusing to serve a draft preview dataset.");
    cached = { context: buildChatContext(snapshot), tools: chatTools(snapshot), loadedAt: Date.now(), source: base };
    return cached;
}

function isValidConversation(value: unknown): value is ChatMessage[] {
    return Array.isArray(value) && value.length > 0 && value.length <= LIMITS.maxMessages
        && value.every((message) => message && (message.role === "user" || message.role === "assistant") && typeof message.content === "string" && message.content.length > 0 && message.content.length <= LIMITS.maxMessageChars)
        && value[0].role === "user" && value[value.length - 1].role === "user";
}

async function allowed(env: Env, key: string): Promise<boolean> {
    if (env.CHAT_LIMITER) return (await env.CHAT_LIMITER.limit({ key })).success;
    const now = Date.now(); const window = (recent.get(key) ?? []).filter((time) => now - time < 60_000);
    if (window.length >= 10) return false;
    window.push(now); recent.set(key, window); return true;
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const origin = request.headers.get("origin") ?? "";
        const origins = (env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS).split(",").map((item) => item.trim()).filter(Boolean);
        const cors: Record<string, string> = origins.includes(origin)
            ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400", vary: "origin" }
            : {};
        const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });

        if (request.method === "OPTIONS") return new Response(null, { status: origins.includes(origin) ? 204 : 403, headers: cors });
        // Status check: says whether the secret is visible to this deployment, never its value.
        if (request.method === "GET") return json(200, { ok: true, service: "Power Atlas chat", apiKeyConfigured: Boolean(env.ANTHROPIC_API_KEY), model: env.MODEL ?? DEFAULT_MODEL });
        if (request.method !== "POST") return json(405, { error: "Use POST." });
        if (!origins.includes(origin)) return json(403, { error: "This site is not allowed to use the assistant." });
        if (!env.ANTHROPIC_API_KEY) return json(500, { error: "The assistant is not configured (missing API key)." });

        const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
        if (!(await allowed(env, ip))) return json(429, { error: "Too many questions in a short time. Please wait a minute." });

        let messages: unknown;
        try { messages = ((await request.json()) as { messages?: unknown }).messages; } catch { return json(400, { error: "Invalid JSON." }); }
        if (!isValidConversation(messages)) return json(400, { error: `Send 1–${LIMITS.maxMessages} messages of up to ${LIMITS.maxMessageChars} characters, starting and ending with the user.` });

        try {
            const { context, tools } = await datasetContext(env);
            const reply = await callAnthropic({ apiKey: env.ANTHROPIC_API_KEY, model: env.MODEL ?? DEFAULT_MODEL, context, messages, tools });
            return json(200, { reply });
        } catch (error) {
            const message = error instanceof ChatError ? error.message : "The assistant could not answer right now.";
            console.error(error);
            return json(502, { error: message });
        }
    }
};
