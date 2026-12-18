import { useEffect, useRef } from "react";
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from "d3-force";
import type { GraphEdge, GraphNode, ProjectedGraph } from "../domain/types";
import { colorFor, dashedTypes, edgeColor, partyColor } from "./palette";

interface PositionedNode extends SimulationNodeDatum { id: string; node: GraphNode }
interface Props { graph: ProjectedGraph; selectedId?: string; path: string[] | null; scaleByDegree: boolean; onSelectNode(id: string): void; onSelectEdge(edge: GraphEdge): void; resetToken: number }
type Drag = { mode: "pan" | "node"; node?: PositionedNode; startX: number; startY: number; lastX: number; lastY: number; moved: boolean; pointerId: number };

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const pairKey = (a: string, b: string) => [a, b].sort().join("::");

/**
 * Obsidian-style force graph on a canvas.
 * World coordinates are centred on (0, 0); the view transform pans and zooms them. Positions survive
 * filter changes so the layout does not jump, and only the reset button starts the layout over.
 */
export function GraphCanvas({ graph, selectedId, path, scaleByDegree, onSelectNode, onSelectEdge, resetToken }: Props) {
    const host = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const view = useRef({ x: 0, y: 0, k: 1 });
    const size = useRef({ width: 800, height: 600 });
    const nodes = useRef<PositionedNode[]>([]);
    const saved = useRef(new Map<string, { x: number; y: number }>());
    const simulation = useRef<Simulation<PositionedNode, undefined>>(undefined);
    const hoverId = useRef<string>(undefined);
    const frame = useRef(0);
    const lastReset = useRef(resetToken);
    /** Keep the whole graph in view until the person pans or zooms themselves. */
    const autoFit = useRef(true);
    const labelThreshold = useRef(0);
    const latest = useRef({ graph, selectedId, path, scaleByDegree, onSelectNode, onSelectEdge });
    latest.current = { graph, selectedId, path, scaleByDegree, onSelectNode, onSelectEdge };

    const radiusOf = (node: GraphNode) => latest.current.scaleByDegree ? 10 + Math.min(12, node.neighborCount * 2) : 14;

    const draw = () => {
        frame.current = 0;
        const element = canvas.current; if (!element) return;
        const { width, height } = size.current; const dpr = window.devicePixelRatio || 1;
        if (element.width !== Math.round(width * dpr) || element.height !== Math.round(height * dpr)) { element.width = Math.round(width * dpr); element.height = Math.round(height * dpr); element.style.width = `${width}px`; element.style.height = `${height}px`; }
        const context = element.getContext("2d"); if (!context) return;
        const { graph: currentGraph, selectedId: selected, path: currentPath } = latest.current;
        const { x: tx, y: ty, k } = view.current;
        context.setTransform(dpr, 0, 0, dpr, 0, 0); context.clearRect(0, 0, width, height);
        context.translate(width / 2 + tx, height / 2 + ty); context.scale(k, k);

        // Which nodes and edges stay bright: hover first, then a found path, then the selection.
        const pathEdges = new Set((currentPath ?? []).slice(1).map((id, index) => pairKey(id, currentPath![index])));
        let focusNodes: Set<string> | undefined; let focusEdges: Set<string> | undefined;
        const focusId = hoverId.current ?? (currentPath ? undefined : selected);
        if (focusId) {
            focusNodes = new Set([focusId]); focusEdges = new Set();
            for (const edge of currentGraph.edges) if (edge.source === focusId || edge.target === focusId) { focusNodes.add(edge.source); focusNodes.add(edge.target); focusEdges.add(edge.id); }
        } else if (currentPath) { focusNodes = new Set(currentPath); focusEdges = pathEdges; }

        // In large graphs only the best-connected nodes keep a label until zoomed in.
        const labelDegree = labelThreshold.current;
        const byId = new Map(nodes.current.map((item) => [item.id, item]));
        for (const edge of currentGraph.edges) {
            const a = byId.get(edge.source), b = byId.get(edge.target); if (a?.x == null || a.y == null || b?.x == null || b.y == null) continue;
            const types = new Set(edge.contributions.map((item) => item.type)); const onPath = pathEdges.has(edge.id);
            context.globalAlpha = focusEdges && !focusEdges.has(edge.id) ? 0.12 : 1;
            context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y);
            context.strokeStyle = onPath ? "#f8fafc" : types.size > 1 ? "#8b939b" : edgeColor([...types][0]);
            context.lineWidth = (onPath ? 3.5 : focusEdges?.has(edge.id) ? 2.2 : 1.5) / Math.sqrt(k);
            context.setLineDash([...types].some((type) => dashedTypes.has(type)) ? [7, 5] : []); context.stroke(); context.setLineDash([]);
            if (edge.contributions.length > 1) { context.fillStyle = "#d7dbe0"; context.font = "11px Inter, sans-serif"; context.textAlign = "left"; context.fillText(String(edge.contributions.length), (a.x + b.x) / 2 + 5, (a.y + b.y) / 2 - 5); }
        }
        for (const item of nodes.current) {
            if (item.x == null || item.y == null) continue;
            const radius = radiusOf(item.node); const dim = focusNodes && !focusNodes.has(item.id); const emphasised = item.id === selected || item.id === hoverId.current;
            context.globalAlpha = dim ? 0.18 : 1;
            context.beginPath();
            if (item.node.entity.kind === "organization") context.roundRect(item.x - radius, item.y - radius, radius * 2, radius * 2, 3); else context.arc(item.x, item.y, radius, 0, Math.PI * 2);
            context.fillStyle = colorFor(item.node); context.fill();
            context.lineWidth = emphasised ? 3.5 : 1.5; context.strokeStyle = item.id === selected ? "#ffffff" : emphasised ? "#d7dbe0" : "#202428"; context.stroke();
            // Labels fade out when zoomed far out, except for the focused neighbourhood.
            if (focusNodes?.has(item.id) || emphasised || (k >= 0.3 && item.node.neighborCount >= labelDegree) || k >= 1.2) { context.fillStyle = "#e8eaed"; context.font = `${emphasised ? 600 : 400} ${12 / Math.max(k, 0.6)}px Inter, sans-serif`; context.textAlign = "center"; const labelY = item.y + radius + 16 / Math.max(k, 0.6); context.lineJoin = "round"; context.lineWidth = 4 / Math.max(k, 0.6); context.strokeStyle = "#121416"; const name = item.node.entity.displayName; const party = item.node.party;
                const dot = party ? 4.5 / Math.max(k, 0.6) : 0; const gap = party ? 5 / Math.max(k, 0.6) : 0;
                const textWidth = context.measureText(name).width; const startX = item.x - (textWidth + gap + dot * 2) / 2;
                context.textAlign = "left"; context.strokeText(name, startX, labelY); context.fillText(name, startX, labelY);
                if (party) { context.beginPath(); context.arc(startX + textWidth + gap + dot, labelY - dot * 0.9, dot, 0, Math.PI * 2); context.fillStyle = partyColor(party.name); context.fill(); context.lineWidth = 1 / Math.max(k, 0.6); context.strokeStyle = "#121416"; context.stroke(); } }
        }
        context.globalAlpha = 1;
    };
    const requestDraw = () => { if (!frame.current) frame.current = requestAnimationFrame(draw); };
    const fitToView = () => {
        const placed = nodes.current.filter((item) => item.x != null && item.y != null);
        if (!placed.length) return;
        const xs = placed.map((item) => item.x!), ys = placed.map((item) => item.y!);
        const minX = Math.min(...xs) - 70, maxX = Math.max(...xs) + 70, minY = Math.min(...ys) - 40, maxY = Math.max(...ys) + 50;
        const { width, height } = size.current;
        const k = Math.max(0.25, Math.min(1.4, width / (maxX - minX), (height - 60) / (maxY - minY)));
        view.current = { k, x: -((minX + maxX) / 2) * k, y: -((minY + maxY) / 2) * k + 10 };
    };
    const onTick = () => { if (autoFit.current) fitToView(); requestDraw(); };

    // Track the host size; the layout itself is size-independent.
    useEffect(() => {
        if (!host.current) return;
        const observer = new ResizeObserver(([entry]) => { size.current = { width: Math.max(1, entry.contentRect.width), height: Math.max(1, entry.contentRect.height) }; if (autoFit.current) fitToView(); requestDraw(); });
        observer.observe(host.current); return () => observer.disconnect();
    }, []);

    // (Re)build the simulation when the projected graph changes, keeping existing positions.
    useEffect(() => {
        const reset = lastReset.current !== resetToken; lastReset.current = resetToken;
        if (reset) { saved.current.clear(); view.current = { x: 0, y: 0, k: 1 }; autoFit.current = true; }
        for (const item of nodes.current) if (item.x != null && item.y != null) saved.current.set(item.id, { x: item.x, y: item.y });
        const adjacency = new Map<string, string[]>();
        for (const edge of graph.edges) { adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target]); adjacency.set(edge.target, [...(adjacency.get(edge.target) ?? []), edge.source]); }
        let reused = 0;
        nodes.current = graph.nodes.map((node, index) => {
            const known = saved.current.get(node.id);
            if (known) { reused++; return { id: node.id, node, x: known.x, y: known.y }; }
            const anchor = (adjacency.get(node.id) ?? []).map((id) => saved.current.get(id)).find(Boolean);
            const angle = index * 2.399963; // golden angle spreads new nodes evenly
            const spread = anchor ? 40 : 60 + 18 * Math.sqrt(index);
            return { id: node.id, node, x: (anchor?.x ?? 0) + Math.cos(angle) * spread, y: (anchor?.y ?? 0) + Math.sin(angle) * spread };
        });
        const degrees = graph.nodes.map((node) => node.neighborCount).sort((a, b) => b - a);
        labelThreshold.current = degrees.length > 60 ? Math.max(1, degrees[29]) : 0;
        simulation.current?.stop();
        const sim = forceSimulation(nodes.current)
            .force("link", forceLink<PositionedNode, { source: string; target: string }>(graph.edges.map((edge) => ({ source: edge.source, target: edge.target }))).id((node) => node.id).distance(115))
            .force("charge", forceManyBody<PositionedNode>().strength(-320))
            .force("collision", forceCollide<PositionedNode>(40))
            .force("x", forceX<PositionedNode>(0).strength(0.05))
            .force("y", forceY<PositionedNode>(0).strength(0.05))
            .alpha(reused === graph.nodes.length && reused > 0 ? 0.15 : reused ? 0.5 : 1)
            .on("tick", onTick);
        if (reducedMotion()) { sim.stop(); sim.tick(300); if (autoFit.current) fitToView(); }
        simulation.current = sim; requestDraw();
        return () => { sim.stop(); };
    }, [graph, resetToken]);

    // Redraw for prop-only changes (selection, path, sizing mode).
    useEffect(requestDraw, [selectedId, path, scaleByDegree]);

    // Pointer interaction: drag nodes, pan the background, wheel to zoom, click to select, hover to highlight.
    useEffect(() => {
        const element = canvas.current; if (!element) return;
        let drag: Drag | null = null;
        const toWorld = (event: { clientX: number; clientY: number }) => {
            const rect = element.getBoundingClientRect(); const { x, y, k } = view.current;
            return { x: (event.clientX - rect.left - rect.width / 2 - x) / k, y: (event.clientY - rect.top - rect.height / 2 - y) / k };
        };
        const nodeAt = (point: { x: number; y: number }) => {
            let best: PositionedNode | undefined; let bestDistance = Infinity;
            for (const item of nodes.current) { if (item.x == null || item.y == null) continue; const distance = Math.hypot(item.x - point.x, item.y - point.y); if (distance < radiusOf(item.node) + 6 / view.current.k && distance < bestDistance) { best = item; bestDistance = distance; } }
            return best;
        };
        const edgeAt = (point: { x: number; y: number }) => {
            const byId = new Map(nodes.current.map((item) => [item.id, item]));
            return latest.current.graph.edges.find((item) => { const a = byId.get(item.source), b = byId.get(item.target); return a?.x != null && a.y != null && b?.x != null && b.y != null && distanceToSegment(point.x, point.y, a.x, a.y, b.x, b.y) < 7 / view.current.k; });
        };
        const setHover = (id: string | undefined) => { if (hoverId.current !== id) { hoverId.current = id; requestDraw(); } };
        const wheel = (event: WheelEvent) => {
            event.preventDefault(); autoFit.current = false;
            const rect = element.getBoundingClientRect(); const old = view.current.k; const next = Math.max(0.25, Math.min(4, old * Math.exp(-event.deltaY * 0.0015)));
            const cx = event.clientX - rect.left - rect.width / 2, cy = event.clientY - rect.top - rect.height / 2;
            view.current = { k: next, x: cx - (cx - view.current.x) * next / old, y: cy - (cy - view.current.y) * next / old }; requestDraw();
        };
        const down = (event: PointerEvent) => {
            if (event.button !== 0) return;
            const node = nodeAt(toWorld(event));
            drag = { mode: node ? "node" : "pan", node, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false, pointerId: event.pointerId };
            element.setPointerCapture(event.pointerId);
            if (node) { node.fx = node.x; node.fy = node.y; }
            element.style.cursor = "grabbing";
        };
        const move = (event: PointerEvent) => {
            if (!drag) { const node = nodeAt(toWorld(event)); setHover(node?.id); element.style.cursor = node || edgeAt(toWorld(event)) ? "pointer" : "grab"; return; }
            if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3 && !drag.moved) {
                drag.moved = true;
                if (drag.mode === "node" && !reducedMotion()) simulation.current?.alphaTarget(0.25).restart();
            }
            if (!drag.moved) return;
            if (drag.mode === "node" && drag.node) { const point = toWorld(event); drag.node.fx = point.x; drag.node.fy = point.y; if (reducedMotion()) { drag.node.x = point.x; drag.node.y = point.y; } setHover(drag.node.id); }
            else { autoFit.current = false; view.current.x += event.clientX - drag.lastX; view.current.y += event.clientY - drag.lastY; }
            drag.lastX = event.clientX; drag.lastY = event.clientY; requestDraw();
        };
        const up = (event: PointerEvent) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            const finished = drag; drag = null;
            if (finished.node) { finished.node.fx = null; finished.node.fy = null; simulation.current?.alphaTarget(0); }
            element.style.cursor = "grab";
            if (finished.moved) return;
            if (finished.node) { latest.current.onSelectNode(finished.node.id); return; }
            const edge = edgeAt(toWorld(event)); if (edge) latest.current.onSelectEdge(edge);
        };
        const leave = () => { if (!drag) setHover(undefined); };
        element.addEventListener("wheel", wheel, { passive: false }); element.addEventListener("pointerdown", down); element.addEventListener("pointermove", move);
        element.addEventListener("pointerup", up); element.addEventListener("pointercancel", up); element.addEventListener("pointerleave", leave);
        return () => {
            element.removeEventListener("wheel", wheel); element.removeEventListener("pointerdown", down); element.removeEventListener("pointermove", move);
            element.removeEventListener("pointerup", up); element.removeEventListener("pointercancel", up); element.removeEventListener("pointerleave", leave);
        };
    }, []);

    useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);

    return <div ref={host} className="graph-host"><canvas ref={canvas} aria-label="Interactive connection graph. Drag people to rearrange, scroll to zoom. Use the search box for keyboard navigation." /></div>;
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) { const dx = x2 - x1, dy = y2 - y1; if (!dx && !dy) return Math.hypot(px - x1, py - y1); const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)); }
