import { afterEach, describe, expect, it, vi } from "vitest";
import { demoSnapshot } from "../src/data/demo";
import { collectionFiles, manifestFile } from "../src/data/collections";
import { buildChatContext } from "../src/chat/context";
import { trimConversation } from "../src/chat/client";
import { ENTITY_LINK, LIMITS } from "../src/chat/prompt";
import { callAnthropic } from "../src/chat/anthropic";
import { chatTools } from "../src/chat/tools";
import { publishedSnapshot } from "../src/domain/publication";
import worker from "../worker/src/index";

const snapshot = publishedSnapshot(demoSnapshot);
const ORIGIN = "https://trentenmuw.github.io";
const env = { ANTHROPIC_API_KEY: "test-key", DATA_URL: "https://data.example/data/", ALLOWED_ORIGINS: ORIGIN };

function mockNetwork(reply = "See [[person-a|Avery North]].") {
    const calls: { url: string; body?: unknown; headers?: Record<string, string> }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith("https://api.anthropic.com")) {
            calls.push({ url, body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> });
            return new Response(JSON.stringify({ content: [{ type: "text", text: reply }] }), { status: 200 });
        }
        const file = url.split("/").pop()!.split("?")[0];
        const key = Object.entries(collectionFiles).find(([, name]) => name === file)?.[0] as keyof typeof snapshot | undefined;
        const value = file === manifestFile ? snapshot.manifest : key ? snapshot[key] : null;
        calls.push({ url });
        return new Response(JSON.stringify(value), { status: value ? 200 : 404 });
    }));
    return calls;
}
const ask = (body: unknown, origin = ORIGIN) => worker.fetch(new Request("https://chat.example/", { method: "POST", headers: { origin, "content-type": "application/json", "cf-connecting-ip": Math.random().toString() }, body: JSON.stringify(body) }), env);

afterEach(() => vi.unstubAllGlobals());

describe("chat context", () => {
    it("lists people, organizations and relationships with ids", () => {
        const context = buildChatContext(snapshot);
        expect(context).toContain("person-a | Avery North");
        expect(context).toContain("company-c | Cinder Labs");
        expect(context).toMatch(/rel-adviser: Avery North \(person-a\) —advises→ Blake Rivera \(person-b\)/);
    });
    it("finds entity links in replies", () => {
        expect([..."Ask [[person-a|Avery North]] and [[org-x|X]].".matchAll(ENTITY_LINK)].map((match) => match[1])).toEqual(["person-a", "org-x"]);
    });
    it("trims long conversations to the limits", () => {
        const long = Array.from({ length: 30 }, (_, index) => ({ role: index % 2 ? "assistant" as const : "user" as const, content: "x".repeat(5000) }));
        const trimmed = trimConversation(long);
        expect(trimmed.length).toBeLessThanOrEqual(LIMITS.maxMessages);
        expect(trimmed[0].role).toBe("user");
        expect(trimmed.every((message) => message.content.length <= LIMITS.maxMessageChars)).toBe(true);
    });
});

describe("Cloudflare Worker", () => {
    it("answers from the published dataset with the key kept server-side", async () => {
        const calls = mockNetwork();
        const response = await ask({ messages: [{ role: "user", content: "Who advises Blake?" }] });
        expect(response.status).toBe(200);
        expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
        expect(((await response.json()) as { reply: string }).reply).toContain("[[person-a|Avery North]]");
        const anthropic = calls.find((call) => call.url.startsWith("https://api.anthropic.com"))!;
        expect(anthropic.headers?.["x-api-key"]).toBe("test-key");
        const system = (anthropic.body as { system: { text: string; cache_control?: unknown }[] }).system;
        expect(system[1].text).toContain("person-a | Avery North");
        expect(system[1].cache_control).toEqual({ type: "ephemeral" });
    });
    it("rejects other origins, bad payloads and oversized conversations", async () => {
        mockNetwork();
        expect((await ask({ messages: [{ role: "user", content: "hi" }] }, "https://evil.example")).status).toBe(403);
        expect((await ask({ nope: true })).status).toBe(400);
        expect((await ask({ messages: [{ role: "assistant", content: "hi" }] })).status).toBe(400);
        expect((await ask({ messages: [{ role: "user", content: "x".repeat(LIMITS.maxMessageChars + 1) }] })).status).toBe(400);
    });
    it("reports whether the key is configured without revealing it", async () => {
        const status = await (await worker.fetch(new Request("https://chat.example/"), env)).json() as Record<string, unknown>;
        expect(status.apiKeyConfigured).toBe(true);
        expect(JSON.stringify(status)).not.toContain("test-key");
        expect(((await (await worker.fetch(new Request("https://chat.example/"), { ...env, ANTHROPIC_API_KEY: "" })).json()) as Record<string, unknown>).apiKeyConfigured).toBe(false);
    });
    it("rate-limits a visitor who sends too many questions", async () => {
        mockNetwork();
        const request = () => worker.fetch(new Request("https://chat.example/", { method: "POST", headers: { origin: ORIGIN, "cf-connecting-ip": "1.2.3.4" }, body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) }), env);
        const statuses = [];
        for (let index = 0; index < 12; index++) statuses.push((await request()).status);
        expect(statuses.slice(0, 10).every((status) => status === 200)).toBe(true);
        expect(statuses.at(-1)).toBe(429);
    });
});

describe("Claude replies", () => {
    it("explains a refusal instead of reporting an empty answer", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ content: [], stop_reason: "refusal" }), { status: 200 })));
        await expect(callAnthropic({ apiKey: "k", model: "m", context: "c", messages: [{ role: "user", content: "q" }] })).rejects.toThrow(/declined/);
    });
    it("keeps a reply cut off at the length limit and says so", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "text", text: "Partial list" }], stop_reason: "max_tokens" }), { status: 200 })));
        const reply = await callAnthropic({ apiKey: "k", model: "m", context: "c", messages: [{ role: "user", content: "q" }] });
        expect(reply).toMatch(/^Partial list/); expect(reply).toMatch(/cut short/);
    });
});

describe("chat tools", () => {
    const tools = chatTools(snapshot);
    const run = (name: string, input: Record<string, unknown>) => JSON.parse(tools.run(name, input));

    it("finds a shortest path by id or name and can route around an entity", () => {
        const a = snapshot.entities.find((entity) => entity.id === "person-b")!, b = snapshot.entities.find((entity) => entity.id === "company-c")!;
        const path = run("find_path", { from: a.id, to: b.displayName });
        expect(path.found).toBe(true);
        expect(path.path[0]).toContain(a.id);
        expect(path.steps).toHaveLength(path.length);
        expect(path.length).toBe(2);
        {
            const middle = path.path[1].match(/\(([^)]+)\)$/)[1];
            const detour = run("find_path", { from: a.id, to: b.id, avoid: [middle] });
            expect(JSON.stringify(detour.path ?? [])).not.toContain(`(${middle})`);
        }
        expect(run("find_path", { from: "person-nobody", to: a.id }).error).toMatch(/Unknown entity/);
    });
    it("ranks by direct connections and counts people exactly", () => {
        const ranked = run("rank_entities", { kind: "person", limit: 2 }).ranked;
        expect(ranked).toHaveLength(2);
        expect(ranked[0].directConnections).toBeGreaterThanOrEqual(ranked[1].directConnections);
        const counts = run("count_people", { by: "group" });
        expect(counts.totalPeople).toBe(snapshot.entities.filter((entity) => entity.kind === "person").length);
        expect(run("rank_entities", { group: "no-such-group" }).error).toMatch(/Unknown group/);
    });
    it("runs the tool loop: the model asks for a tool, gets the result, then answers", async () => {
        const bodies: { messages: { role: string; content: unknown }[]; tools?: unknown[] }[] = [];
        let turn = 0;
        vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body)));
            const reply = turn++ === 0
                ? { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "count_people", input: { by: "group" } }] }
                : { stop_reason: "end_turn", content: [{ type: "text", text: "Counted exactly." }] };
            return new Response(JSON.stringify(reply), { status: 200 });
        }));
        const reply = await callAnthropic({ apiKey: "k", model: "m", context: "c", messages: [{ role: "user", content: "How many?" }], tools });
        expect(reply).toBe("Counted exactly.");
        expect(bodies).toHaveLength(2);
        expect(bodies[0].tools).toHaveLength(3);
        const result = bodies[1].messages[2].content as { type: string; tool_use_id: string; content: string }[];
        expect(result[0]).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
        expect(JSON.parse(result[0].content).totalPeople).toBeGreaterThan(0);
    });
});
