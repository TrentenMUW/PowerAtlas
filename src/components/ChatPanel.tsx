import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { KeyRound, Send, Settings2, Square, Trash2 } from "lucide-react";
import type { Snapshot } from "../domain/types";
import { HOSTED_ENDPOINT, sendChat, type ChatMode } from "../chat/client";
import { DEFAULT_MODEL, ENTITY_LINK, LIMITS, MODEL_OPTIONS, type ChatMessage } from "../chat/prompt";

const settingsKey = "power-atlas:chat:v1";
const keyStorageKey = "power-atlas:chat:key";
interface StoredSettings { mode: ChatMode; model: string; rememberKey: boolean }

function loadSettings(): StoredSettings {
    try {
        const value = JSON.parse(localStorage.getItem(settingsKey) ?? "null") as Partial<StoredSettings> | null;
        const mode = value?.mode === "own-key" || !HOSTED_ENDPOINT ? "own-key" : "hosted";
        const model = MODEL_OPTIONS.some((option) => option.id === value?.model) ? value!.model! : DEFAULT_MODEL;
        return { mode, model, rememberKey: Boolean(value?.rememberKey) };
    } catch { return { mode: HOSTED_ENDPOINT ? "hosted" : "own-key", model: DEFAULT_MODEL, rememberKey: false }; }
}
function loadKey(): string {
    try { return localStorage.getItem(keyStorageKey) ?? sessionStorage.getItem(keyStorageKey) ?? ""; } catch { return ""; }
}
function storeKey(key: string, remember: boolean) {
    try {
        localStorage.removeItem(keyStorageKey); sessionStorage.removeItem(keyStorageKey);
        if (key) (remember ? localStorage : sessionStorage).setItem(keyStorageKey, key);
    } catch { /* storage unavailable: the key lives in memory only */ }
}

interface Props { snapshot: Snapshot; selectEntity(id: string): void }

export function ChatPanel({ snapshot, selectEntity }: Props) {
    const initial = useMemo(loadSettings, []);
    const [mode, setMode] = useState<ChatMode>(initial.mode);
    const [model, setModel] = useState(initial.model);
    const [rememberKey, setRememberKey] = useState(initial.rememberKey);
    const [apiKey, setApiKey] = useState(loadKey);
    const [showSettings, setShowSettings] = useState(!HOSTED_ENDPOINT && !loadKey());
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState("");
    const [pending, setPending] = useState(false);
    const [error, setError] = useState("");
    const abort = useRef<AbortController>(undefined);
    const log = useRef<HTMLDivElement>(null);
    const entityNames = useMemo(() => new Map(snapshot.entities.map((entity) => [entity.id, entity.displayName])), [snapshot]);

    useEffect(() => { try { localStorage.setItem(settingsKey, JSON.stringify({ mode, model, rememberKey })); } catch { /* ignore */ } }, [mode, model, rememberKey]);
    useEffect(() => { storeKey(apiKey.trim(), rememberKey); }, [apiKey, rememberKey]);
    useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" }); }, [messages, pending]);

    const ready = mode === "hosted" ? Boolean(HOSTED_ENDPOINT) : Boolean(apiKey.trim());
    const ask = async (question: string) => {
        const text = question.trim().slice(0, LIMITS.maxMessageChars);
        if (!text || pending) return;
        if (!ready) { setShowSettings(true); setError(mode === "hosted" ? "The hosted assistant isn't available. Switch to your own API key." : "Add your Anthropic API key first."); return; }
        const next = [...messages, { role: "user" as const, content: text }];
        setMessages(next); setInput(""); setError(""); setPending(true);
        abort.current = new AbortController();
        try {
            const reply = await sendChat(next, snapshot, { mode, apiKey: apiKey.trim(), model }, abort.current.signal);
            setMessages((items) => [...items, { role: "assistant", content: reply }]);
        } catch (caught) {
            if ((caught as Error).name !== "AbortError") setError((caught as Error).message || "Something went wrong.");
            setMessages((items) => items.slice(0, -1)); setInput(text);
        } finally { setPending(false); }
    };

    const people = snapshot.entities.filter((entity) => entity.kind === "person");
    const suggestions = [
        people.length > 1 ? `How are ${people[0].displayName} and ${people[people.length - 1].displayName} connected?` : "Who is in this dataset?",
        "Who are the most connected people in the dataset?",
        "Which roles change hands in January 2027?"
    ];

    return <div className="chat-panel">
        <div className="chat-header">
            <div><span className="eyebrow">Assistant</span><h2>Ask about the data</h2></div>
            <div className="chat-actions">
                {messages.length > 0 && <button className="icon-button" onClick={() => { setMessages([]); setError(""); }} title="Clear conversation" aria-label="Clear conversation"><Trash2 size={16} /></button>}
                <button className={`icon-button ${showSettings ? "active" : ""}`} onClick={() => setShowSettings((value) => !value)} title="Assistant settings" aria-label="Assistant settings" aria-expanded={showSettings}><Settings2 size={16} /></button>
            </div>
        </div>
        {showSettings && <section className="chat-settings" aria-label="Assistant settings">
            <fieldset className="chat-mode">
                <label className={!HOSTED_ENDPOINT ? "disabled" : ""}><input type="radio" name="chat-mode" checked={mode === "hosted"} disabled={!HOSTED_ENDPOINT} onChange={() => setMode("hosted")} /> Power Atlas assistant{!HOSTED_ENDPOINT && <small> (not set up on this site)</small>}</label>
                <label><input type="radio" name="chat-mode" checked={mode === "own-key"} onChange={() => setMode("own-key")} /> My own Anthropic API key</label>
            </fieldset>
            {mode === "own-key" && <>
                <label className="chat-field"><span><KeyRound size={13} /> API key</span>
                    <input type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={apiKey} onChange={(event) => setApiKey(event.target.value)} /></label>
                <label className="chat-field"><span>Model</span>
                    <select value={model} onChange={(event) => setModel(event.target.value)}>{MODEL_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
                <label className="check"><input type="checkbox" checked={rememberKey} onChange={(event) => setRememberKey(event.target.checked)} /><span>Remember the key on this device</span></label>
                <p className="chat-note">Your key is sent only to Anthropic, directly from this browser, and is billed to your account. {rememberKey ? "It is saved in this browser until you clear it." : "It is forgotten when you close this tab."}</p>
            </>}
            {mode === "hosted" && <p className="chat-note">Questions go to the Power Atlas assistant, which answers from the published data only.</p>}
        </section>}
        <div className="chat-log" ref={log} aria-live="polite">
            {!messages.length && <div className="chat-empty">
                <p>Ask questions about the people, organizations and connections on the graph. Answers come only from this dataset, and names link to the graph.</p>
                {suggestions.map((item) => <button key={item} className="chat-suggestion" onClick={() => void ask(item)} disabled={pending}>{item}</button>)}
            </div>}
            {messages.map((message, index) => <div key={index} className={`chat-message ${message.role}`}>
                {message.role === "assistant" ? <RichText text={message.content} entityNames={entityNames} selectEntity={selectEntity} /> : <p>{message.content}</p>}
            </div>)}
            {pending && <div className="chat-message assistant pending"><span className="typing"><i /><i /><i /></span></div>}
            {error && <p className="chat-error" role="alert">{error}</p>}
        </div>
        <form className="chat-input" onSubmit={(event) => { event.preventDefault(); void ask(input); }}>
            <textarea value={input} rows={2} maxLength={LIMITS.maxMessageChars} placeholder={ready ? "Ask about a person, company or connection…" : mode === "hosted" ? "Assistant not available here" : "Add your API key in settings to start"}
                onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void ask(input); } }} aria-label="Question" />
            {pending ? <button type="button" className="icon-button" onClick={() => abort.current?.abort()} aria-label="Stop"><Square size={15} /></button>
                : <button type="submit" className="icon-button send" disabled={!input.trim()} aria-label="Send"><Send size={15} /></button>}
        </form>
        <p className="chat-footnote">AI answers can be wrong. Check the linked records.</p>
    </div>;
}

/**
 * Minimal rendering for assistant replies: paragraphs, bullet and numbered lists, **bold**, and [[entity-id|Name]] links.
 * A bare [[id]] becomes a link with the entity's name, or plain "(record-id)" text for relationship and event ids.
 */
function RichText({ text, entityNames, selectEntity }: { text: string; entityNames: Map<string, string>; selectEntity(id: string): void }) {
    const inline = (line: string, keyPrefix: string): ReactNode[] => {
        const parts: ReactNode[] = []; let last = 0; let index = 0;
        for (const match of line.matchAll(new RegExp(`${ENTITY_LINK.source}|\\[\\[([a-z0-9][a-z0-9-]*)\\]\\]|\\*\\*([^*]+)\\*\\*`, "g"))) {
            if (match.index! > last) parts.push(line.slice(last, match.index));
            const id = match[1] ?? match[3];
            if (id) {
                const label = match[2] ?? entityNames.get(id);
                parts.push(entityNames.has(id) ? <button key={`${keyPrefix}-${index++}`} className="entity-link" onClick={() => selectEntity(id)}>{label}</button> : (label ?? `(${id})`));
            } else parts.push(<strong key={`${keyPrefix}-${index++}`}>{match[4]}</strong>);
            last = match.index! + match[0].length;
        }
        if (last < line.length) parts.push(line.slice(last));
        return parts;
    };
    // Split each blank-line block into runs of list lines and runs of ordinary lines, so a lead-in line above bullets still gets a real list.
    const listLine = /^\s*([-*•]|\d+\.)\s+/;
    const blocks = text.split(/\n{2,}/);
    return <>{blocks.flatMap((block, blockIndex) => {
        const runs: { list: boolean; lines: string[] }[] = [];
        for (const line of block.split("\n").filter((item) => item.trim())) {
            const list = listLine.test(line);
            if (runs.length && runs[runs.length - 1].list === list) runs[runs.length - 1].lines.push(line); else runs.push({ list, lines: [line] });
        }
        return runs.map((run, runIndex) => {
            const key = `${blockIndex}-${runIndex}`;
            if (run.list) {
                const items = run.lines.map((line, lineIndex) => <li key={lineIndex}>{inline(line.replace(listLine, ""), `${key}-${lineIndex}`)}</li>);
                return /^\s*\d+\./.test(run.lines[0]) ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
            }
            return <p key={key}>{run.lines.map((line, lineIndex) => <span key={lineIndex}>{lineIndex > 0 && <br />}{inline(line, `${key}-${lineIndex}`)}</span>)}</p>;
        });
    })}</>;
}
