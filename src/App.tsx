import { useEffect, useMemo, useState } from "react";
import { Filter, Focus, MessageSquareText, Network, RotateCcw, Search, Settings, X } from "lucide-react";
import { ChatPanel } from "./components/ChatPanel";
import { DetailPanel, type Selection } from "./components/DetailPanel";
import { FilterPanel, defaultFilters } from "./components/FilterPanel";
import { GraphCanvas } from "./components/GraphCanvas";
import { neighborhood, partyAffiliations, projectGraph, shortestPath } from "./domain/graph";
import { categoryColors, governmentCategories, partyColor, primaryCategory } from "./components/palette";
import { searchSnapshot } from "./domain/search";
import type { GraphFilters, ProjectedGraph } from "./domain/types";
import { DefaultSnapshotRepository, type LoadedSnapshot } from "./data/repository";

const preferenceKey = "power-atlas:preferences:v1";
type LocalDepth = 0 | 1 | 2;
interface Preferences { filters: GraphFilters; scaleByDegree: boolean; localDepth: LocalDepth }

function loadPreferences(): Preferences {
    try {
        const value = JSON.parse(localStorage.getItem(preferenceKey) ?? "null") as Partial<Preferences> | null;
        if (!value || typeof value !== "object" || typeof value.scaleByDegree !== "boolean" || !value.filters || !Array.isArray(value.filters.categoryIds)) throw new Error("Invalid preferences");
        const localDepth = value.localDepth === 1 || value.localDepth === 2 ? value.localDepth : 0;
        return { filters: { ...defaultFilters, ...value.filters }, scaleByDegree: value.scaleByDegree, localDepth };
    } catch {
        try { localStorage.removeItem(preferenceKey); } catch { /* storage unavailable */ }
        return { filters: defaultFilters, scaleByDegree: false, localDepth: 0 };
    }
}

/** Restricts a projected graph to the neighbourhood of one node (Obsidian's "local graph"). */
function localGraph(graph: ProjectedGraph, root: string, depth: number): ProjectedGraph {
    const keep = neighborhood(graph, root, depth);
    return { nodes: graph.nodes.filter((node) => keep.has(node.id)), edges: graph.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target)) };
}

export default function App() {
    const [loaded, setLoaded] = useState<LoadedSnapshot>();
    const initial = useMemo(loadPreferences, []);
    const [filters, setFilters] = useState(initial.filters);
    const [scaleByDegree, setScaleByDegree] = useState(initial.scaleByDegree);
    const [localDepth, setLocalDepth] = useState<LocalDepth>(initial.localDepth);
    const [query, setQuery] = useState("");
    const [selection, setSelection] = useState<Selection>();
    const [history, setHistory] = useState<Selection[]>([]);
    const [leftOpen, setLeftOpen] = useState(false);
    const [rightOpen, setRightOpen] = useState(false);
    const [rightTab, setRightTab] = useState<"details" | "chat">("details");
    const [connectionOpen, setConnectionOpen] = useState(false);
    const [fromId, setFromId] = useState("");
    const [toId, setToId] = useState("");
    const [pathMessage, setPathMessage] = useState("");
    const [resetToken, setResetToken] = useState(0);

    useEffect(() => { new DefaultSnapshotRepository().load().then(setLoaded); }, []);
    useEffect(() => { try { localStorage.setItem(preferenceKey, JSON.stringify({ filters, scaleByDegree, localDepth })); } catch { /* storage unavailable */ } }, [filters, scaleByDegree, localDepth]);

    const snapshot = loaded?.snapshot;
    const graph = useMemo(() => snapshot ? projectGraph(snapshot, filters) : { nodes: [], edges: [] }, [snapshot, filters]);
    const focusId = selection?.kind === "entity" ? selection.id : undefined;
    const displayGraph = useMemo(() => localDepth && focusId && graph.nodes.some((node) => node.id === focusId) ? localGraph(graph, focusId, localDepth) : graph, [graph, localDepth, focusId]);
    const results = useMemo(() => snapshot ? searchSnapshot(snapshot, query) : [], [snapshot, query]);
    const parties = useMemo(() => snapshot ? partyAffiliations(snapshot) : undefined, [snapshot]);
    // Legend mirrors colorFor: party colours for officials, group colours for everyone else.
    const legend = useMemo(() => {
        if (!snapshot || !parties) return [];
        const byEntity = new Map<string, string[]>();
        for (const item of snapshot.entityCategories) byEntity.set(item.entityId, [...(byEntity.get(item.entityId) ?? []), item.categoryId]);
        const entries = new Map<string, { id: string; color: string; label: string }>();
        for (const entity of snapshot.entities.filter((item) => item.kind === "person")) {
            const categories = byEntity.get(entity.id) ?? [];
            const party = categories.some((id) => governmentCategories.has(id)) ? parties.partyOf.get(entity.id) : undefined;
            const color = party ? partyColor(party.name) : undefined;
            if (party && color) { entries.set(party.id, { id: party.id, color, label: party.name.replace(/ Party$/, "") }); continue; }
            const groupId = primaryCategory(categories);
            const group = groupId ? categoryColors.find(([id]) => id === groupId) : undefined;
            if (group) entries.set(group[0], { id: group[0], color: group[1], label: snapshot.categories.find((item) => item.id === group[0])?.label ?? group[0] });
        }
        return [...entries.values()].sort((a, b) => a.label.localeCompare(b.label));
    }, [snapshot, parties]);

    if (!loaded || !snapshot) return <main className="loading">Loading Power Atlas…</main>;
    const demo = loaded.mode === "demo";
    const preview = loaded.mode === "preview";
    const autoApproved = !demo && !preview && Boolean(snapshot.manifest.autoApproved);
    const recordWarning = demo ? "Fictional demonstration record — not a real-world claim." : preview ? "Unreviewed draft — may be a guess. Not for publication."
        : autoApproved ? "Test record: approved automatically, not reviewed by a person. May contain errors." : undefined;
    const people = snapshot.entities.filter((item) => item.kind === "person").sort((a, b) => a.displayName.localeCompare(b.displayName));

    const navigate = (next: Selection) => { if (selection) setHistory((items) => [...items, selection]); setSelection(next); setRightOpen(true); };
    const showDetails = (next: Selection) => { navigate(next); setRightTab("details"); };
    const openChat = () => { setRightTab("chat"); setRightOpen(true); };
    const clearSelection = () => { setSelection(undefined); setRightOpen(false); };
    const findPath = () => {
        const ids = shortestPath(graph, fromId, toId);
        if (!ids) { setPathMessage("No documented path under these filters. Try clearing filters or showing organizations."); return; }
        setPathMessage(""); navigate({ kind: "path", ids }); setConnectionOpen(false);
    };
    const path = selection?.kind === "path" ? selection.ids : null;
    const hasOrganizations = snapshot.entities.some((item) => item.kind === "organization");
    const hasMeetings = snapshot.interactions.some((item) => item.type === "meeting");

    return <div className="app-shell" onKeyDown={(event) => { if (event.key !== "Escape") return; if (connectionOpen) setConnectionOpen(false); else if (query) setQuery(""); else clearSelection(); }}>
        <header className="topbar">
            <button className="brand" onClick={clearSelection}><Network size={21} /><span>Power Atlas</span></button>
            <div className="global-search"><Search size={16} />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search people, roles, topics…" aria-label="Search directory" />
                {query && <button className="clear-search" onClick={() => setQuery("")} aria-label="Clear search"><X size={14} /></button>}
                <div className={`search-results ${query ? "visible" : ""}`}>
                    {results.length ? results.map((result) => <button key={result.entityId} onClick={() => { showDetails({ kind: "entity", id: result.entityId }); setQuery(""); }}><span>{result.label}</span><small>Matched {result.reason}</small></button>) : <p className="no-results">No matches.</p>}
                </div>
            </div>
            <div className="snapshot-meta"><span>Snapshot {snapshot.manifest.snapshotDate}</span><small className={demo || preview || autoApproved ? "demo" : ""}>{demo ? "Fictional demo" : preview ? "Draft preview" : autoApproved ? "Test data" : "Reviewed records"}</small></div>
            <button className={`tool-button ask-button ${rightTab === "chat" && rightOpen ? "active" : ""}`} onClick={openChat} aria-label="Ask the AI assistant"><MessageSquareText size={16} /><span>Ask</span></button>
            <button className="icon-button" onClick={() => setLeftOpen(true)} aria-label="Open settings"><Settings size={18} /></button>
        </header>
        {autoApproved && <div className="demo-banner" role="status"><strong>Test data.</strong> These records about real people were approved automatically while the site is being tested. They have not been reviewed by a person and may contain errors.</div>}
        {preview && <div className="demo-banner preview-banner" role="status"><strong>Private draft preview.</strong> These records are unreviewed and some are guesses. Do not share or publish this view.</div>}
        {demo && <div className="demo-banner" role="status"><strong>Demonstration mode.</strong> All names and claims are fictional acceptance-test fixtures.{loaded.notice ? ` ${loaded.notice}` : " No human-reviewed real dataset is published."}</div>}
        <div className="workspace">
            <FilterPanel snapshot={snapshot} filters={filters} update={setFilters} open={leftOpen} close={() => setLeftOpen(false)} scaleByDegree={scaleByDegree} setScaleByDegree={setScaleByDegree} />
            <main className="graph-area">
                <div className="graph-tools">
                    <button className="tool-button mobile-only" onClick={() => setLeftOpen(true)}><Filter size={16} /> Filters</button>
                    <button className="tool-button" onClick={() => setConnectionOpen(true)}><Focus size={16} /> Find connection</button>
                    <div className="segmented" role="group" aria-label="Graph scope" title={focusId ? "Show the whole graph or only the selected person's neighbourhood" : "Select a person to see their local graph"}>
                        {([0, 1, 2] as const).map((depth) => <button key={depth} className={localDepth === depth ? "active" : ""} aria-pressed={localDepth === depth} disabled={depth > 0 && !focusId} onClick={() => setLocalDepth(depth)}>{depth === 0 ? "Whole graph" : `${depth} hop${depth > 1 ? "s" : ""}`}</button>)}
                    </div>
                    <button className="icon-button" onClick={() => setResetToken((value) => value + 1)} title="Reset layout" aria-label="Reset layout"><RotateCcw size={16} /></button>
                </div>
                <GraphCanvas graph={displayGraph} selectedId={focusId} path={path} scaleByDegree={scaleByDegree} resetToken={resetToken} onSelectNode={(id) => showDetails({ kind: "entity", id })} onSelectEdge={(edge) => showDetails({ kind: "edge", edge })} />
                <div className="legend">
                    {legend.map((item) => <span key={item.id}><i className="dot" style={{ background: item.color }} />{item.label}</span>)}
                    {hasOrganizations && <span><i className="square" />Organization</span>}
                    {hasMeetings && <span><i className="line dashed" />Meeting</span>}
                    <span className="legend-hint">Drag to rearrange · scroll to zoom</span>
                </div>
                {!snapshot.entities.length ? <div className="empty-graph"><h2>No published records yet</h2><p>Approved records will appear here once they pass review.</p></div>
                    : !displayGraph.nodes.length && <div className="empty-graph"><h2>No records match</h2><p>Clear filters to restore eligible records.</p><button className="secondary-button" onClick={() => setFilters(defaultFilters)}>Reset filters</button></div>}
            </main>
            <aside className={`right-panel ${rightOpen ? "panel-open" : ""}`} aria-label="Details and assistant">
                <div className="panel-tabs" role="tablist">
                    <button role="tab" aria-selected={rightTab === "details"} className={rightTab === "details" ? "active" : ""} onClick={() => setRightTab("details")}>Details</button>
                    <button role="tab" aria-selected={rightTab === "chat"} className={rightTab === "chat" ? "active" : ""} onClick={() => setRightTab("chat")}><MessageSquareText size={14} /> Ask AI</button>
                </div>
                <div className="panel-tab-body" hidden={rightTab !== "details"}>
                    <DetailPanel snapshot={snapshot} graph={graph} warning={recordWarning} selection={selection} open={rightOpen} close={clearSelection} canBack={history.length > 0}
                        back={() => { const prior = history.at(-1); if (prior) { setSelection(prior); setHistory((items) => items.slice(0, -1)); } }} selectEntity={(id) => navigate({ kind: "entity", id })} />
                </div>
                {/* Kept mounted while hidden so the conversation survives switching tabs. */}
                <div className="panel-tab-body chat-tab" hidden={rightTab !== "chat"}>
                    <ChatPanel snapshot={snapshot} selectEntity={(id) => navigate({ kind: "entity", id })} />
                </div>
            </aside>
        </div>
        {connectionOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setConnectionOpen(false); }}>
            <section className="connection-modal" role="dialog" aria-modal="true" aria-labelledby="connection-title">
                <div className="panel-heading"><div><span className="eyebrow">Path explorer</span><h2 id="connection-title">Find a connection</h2></div><button className="icon-button" onClick={() => setConnectionOpen(false)} aria-label="Close"><X size={18} /></button></div>
                <label>First person<select value={fromId} onChange={(event) => setFromId(event.target.value)}><option value="">Choose a person</option>{people.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</select></label>
                <label>Second person<select value={toId} onChange={(event) => setToId(event.target.value)}><option value="">Choose a person</option>{people.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</select></label>
                {pathMessage && <p className="path-message">{pathMessage}</p>}
                <button className="primary-button" disabled={!fromId || !toId || fromId === toId} onClick={findPath}>Find fewest documented hops</button>
            </section>
        </div>}
    </div>;
}
