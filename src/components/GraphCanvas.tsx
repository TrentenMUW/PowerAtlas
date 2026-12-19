import { useEffect, useRef } from "react";
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from "d3-force";
import type { GraphEdge, GraphNode, ProjectedGraph } from "../domain/types";
import { colorFor, dashedTypes, edgeColor } from "./palette";

interface PositionedNode extends SimulationNodeDatum { id: string; node: GraphNode }
interface Props { graph: ProjectedGraph; selectedId?: string; path: string[] | null; scaleByDegree: boolean; onSelectNode(id: string): void; onSelectEdge(edge: GraphEdge): void; resetToken: number }
type Drag = { mode: "pan" | "node"; node?: PositionedNode; startX: number; startY: number; lastX: number; lastY: number; moved: boolean; pointerId: number };

/** How long the cursor must rest on a node before the rest of the graph dims. */
const HOVER_DIM_DELAY_MS = 500;
/** Minimum on-screen distance (px) at which the nearest node is captured by the cursor. */
const MAGNET_RADIUS_PX = 26;
/** How far, at most, a captured node leans toward the cursor (px on screen). */
const MAGNET_PULL_PX = 9;
interface MagnetOffset { x: number; y: number; targetX: number; targetY: number }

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
    /** Node under the cursor (outlined immediately). */
    const hoverId = useRef<string>(undefined);
    /** Node whose neighbourhood is highlighted after a steady hover. */
    const dimId = useRef<string>(undefined);
    const dimTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    /** Render-only offsets for nodes leaning toward the cursor; never touch the layout. */
    const magnet = useRef(new Map<string, MagnetOffset>());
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
        const focusId = dimId.current ?? (currentPath ? undefined : selected);
        if (focusId) {
            focusNodes = new Set([focusId]); focusEdges = new Set();
            for (const edge of currentGraph.edges) if (edge.source === focusId || edge.target === focusId) { focusNodes.add(edge.source); focusNodes.add(edge.target); focusEdges.add(edge.id); }
        } else if (currentPath) { focusNodes = new Set(currentPath); focusEdges = pathEdges; }

        // In large graphs only the best-connected nodes keep a label until zoomed in.
        const labelDegree = labelThreshold.current;
        // Ease magnetised nodes toward their targets; keep animating until they settle.
        let animating = false;
        for (const [id, offset] of magnet.current) {
            offset.x += (offset.targetX - offset.x) * 0.3; offset.y += (offset.targetY - offset.y) * 0.3;
            const settled = Math.abs(offset.targetX - offset.x) < 0.05 && Math.abs(offset.targetY - offset.y) < 0.05;
            if (settled && offset.targetX === 0 && offset.targetY === 0) magnet.current.delete(id); else if (!settled) animating = true;
        }
        const shown = (item: PositionedNode) => { const offset = magnet.current.get(item.id); return { x: item.x! + (offset?.x ?? 0), y: item.y! + (offset?.y ?? 0) }; };
        const byId = new Map(nodes.current.map((item) => [item.id, item]));
        for (const edge of currentGraph.edges) {
            const nodeA = byId.get(edge.source), nodeB = byId.get(edge.target); if (nodeA?.x == null || nodeA.y == null || nodeB?.x == null || nodeB.y == null) continue;
            const a = shown(nodeA), b = shown(nodeB);
            const types = new Set(edge.contributions.map((item) => item.type)); const onPath = pathEdges.has(edge.id);
            context.globalAlpha = focusEdges && !focusEdges.has(edge.id) ? 0.12 : 1;
            context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y);
            context.strokeStyle = onPath ? "#f8fafc" : types.size > 1 ? "#8b939b" : edgeColor([...types][0]);
            context.lineWidth = (onPath ? 3.5 : focusEdges?.has(edge.id) ? 2.2 : 1.5) / Math.sqrt(k);
            context.setLineDash([...types].some((type) => dashedTypes.has(type)) ? [7, 5] : []); context.stroke(); context.setLineDash([]);
            if (edge.contributions.length > 1) { context.fillStyle = "#d7dbe0"; context.font = "11px Inter, sans-serif"; context.textAlign = "left"; context.fillText(String(edge.contributions.length), (a.x + b.x) / 2 + 5, (a.y + b.y) / 2 - 5); }
        }
        for (const node of nodes.current) {
            if (node.x == null || node.y == null) continue;
            const item = { ...node, ...shown(node) };
            const radius = radiusOf(item.node); const dim = focusNodes && !focusNodes.has(item.id); const emphasised = item.id === selected || item.id === hoverId.current;
            context.globalAlpha = dim ? 0.18 : 1;
            context.beginPath();
            if (item.node.entity.kind === "organization") context.roundRect(item.x - radius, item.y - radius, radius * 2, radius * 2, 3); else context.arc(item.x, item.y, radius, 0, Math.PI * 2);
            context.fillStyle = colorFor(item.node); context.fill();
            context.lineWidth = emphasised ? 3.5 : 1.5; context.strokeStyle = item.id === selected ? "#ffffff" : emphasised ? "#d7dbe0" : "#202428"; context.stroke();
            // Labels fade out when zoomed far out, except for the focused neighbourhood.
            if (focusNodes?.has(item.id) || emphasised || (k >= 0.3 && item.node.neighborCount >= labelDegree) || k >= 1.2) { context.fillStyle = "#e8eaed"; context.font = `${emphasised ? 600 : 400} ${12 / Math.max(k, 0.6)}px Inter, sans-serif`; context.textAlign = "center"; const labelY = item.y + radius + 16 / Math.max(k, 0.6); context.lineJoin = "round"; context.lineWidth = 4 / Math.max(k, 0.6); context.strokeStyle = "#121416"; const name = item.node.entity.displayName; context.strokeText(name, item.x, labelY); context.fillText(name, item.x, labelY); }
        }
        context.globalAlpha = 1;
        if (animating) requestDraw();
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

    // Bring a node chosen elsewhere (search, assistant links, details) into view; clicks on the canvas itself leave the view alone.
    const pickedOnCanvas = useRef<string>(undefined);
    useEffect(() => {
        const picked = pickedOnCanvas.current; pickedOnCanvas.current = undefined;
        if (!selectedId || selectedId === picked) return;
        const node = nodes.current.find((item) => item.id === selectedId);
        const element = canvas.current;
        if (!node || node.x == null || node.y == null || !element) return;
        // Centre within the part of the canvas not covered by an overlaid side panel (narrow screens).
        const rect = element.getBoundingClientRect();
        let left = rect.left, right = rect.right;
        for (const panel of document.querySelectorAll<HTMLElement>(".right-panel.panel-open, .left-panel.panel-open")) {
            const box = panel.getBoundingClientRect();
            if (getComputedStyle(panel).position !== "absolute" || box.width >= rect.width * 0.9) continue;
            if (box.left + box.width / 2 > rect.left + rect.width / 2) right = Math.min(right, box.left); else left = Math.max(left, box.right);
        }
        if (right - left < 120) { left = rect.left; right = rect.right; }
        const offsetX = (left + right) / 2 - (rect.left + rect.width / 2);
        autoFit.current = false;
        const start = { ...view.current }, k = Math.max(start.k, 0.9);
        const goal = { k, x: offsetX - node.x * k, y: -node.y * k };
        if (reducedMotion()) { view.current = goal; requestDraw(); return; }
        const began = performance.now();
        let handle = 0;
        const step = (now: number) => {
            const t = Math.min(1, (now - began) / 450), ease = 1 - (1 - t) ** 3;
            view.current = { k: start.k + (goal.k - start.k) * ease, x: start.x + (goal.x - start.x) * ease, y: start.y + (goal.y - start.y) * ease };
            requestDraw();
            if (t < 1) handle = requestAnimationFrame(step);
        };
        handle = requestAnimationFrame(step);
        return () => cancelAnimationFrame(handle);
    }, [selectedId]);

    // Pointer interaction: drag nodes, pan the background, wheel to zoom, click to select, hover to highlight.
    useEffect(() => {
        const element = canvas.current; if (!element) return;
        let drag: Drag | null = null;
        const toWorld = (event: { clientX: number; clientY: number }) => {
            const rect = element.getBoundingClientRect(); const { x, y, k } = view.current;
            return { x: (event.clientX - rect.left - rect.width / 2 - x) / k, y: (event.clientY - rect.top - rect.height / 2 - y) / k };
        };
        // Magnetised hit test: the nearest node within reach wins, with reach at least MAGNET_RADIUS_PX on screen.
        const nodeAt = (point: { x: number; y: number }) => {
            const k = view.current.k;
            let best: PositionedNode | undefined; let bestDistance = Infinity;
            for (const item of nodes.current) {
                if (item.x == null || item.y == null) continue;
                const distance = Math.hypot(item.x - point.x, item.y - point.y);
                const reach = Math.max(radiusOf(item.node) + 6 / k, MAGNET_RADIUS_PX / k);
                if (distance < reach && distance < bestDistance) { best = item; bestDistance = distance; }
            }
            return best;
        };
        const pull = (node: PositionedNode | undefined, point: { x: number; y: number } | undefined) => {
            for (const [id, offset] of magnet.current) if (id !== node?.id) { offset.targetX = 0; offset.targetY = 0; }
            if (node && point && node.x != null && node.y != null && !reducedMotion()) {
                const k = view.current.k; const dx = point.x - node.x, dy = point.y - node.y; const distance = Math.hypot(dx, dy);
                const lean = Math.min(distance * 0.35, MAGNET_PULL_PX / k, radiusOf(node.node) * 0.8);
                const offset = magnet.current.get(node.id) ?? { x: 0, y: 0, targetX: 0, targetY: 0 };
                offset.targetX = distance ? (dx / distance) * lean : 0; offset.targetY = distance ? (dy / distance) * lean : 0;
                magnet.current.set(node.id, offset);
            }
            requestDraw();
        };
        const edgeAt = (point: { x: number; y: number }) => {
            const byId = new Map(nodes.current.map((item) => [item.id, item]));
            return latest.current.graph.edges.find((item) => { const a = byId.get(item.source), b = byId.get(item.target); return a?.x != null && a.y != null && b?.x != null && b.y != null && distanceToSegment(point.x, point.y, a.x, a.y, b.x, b.y) < 7 / view.current.k; });
        };
        // Outline at once; dim the rest only after a steady hover (or immediately while dragging).
        const setHover = (id: string | undefined, immediate = false) => {
            if (hoverId.current === id && (!immediate || dimId.current === id)) return;
            hoverId.current = id;
            clearTimeout(dimTimer.current);
            if (immediate) dimId.current = id;
            else {
                if (dimId.current !== id) dimId.current = undefined;
                if (id) dimTimer.current = setTimeout(() => { if (hoverId.current === id) { dimId.current = id; requestDraw(); } }, HOVER_DIM_DELAY_MS);
            }
            requestDraw();
        };
        const wheel = (event: WheelEvent) => {
            event.preventDefault(); autoFit.current = false;
            const rect = element.getBoundingClientRect(); const old = view.current.k; const next = Math.max(0.25, Math.min(4, old * Math.exp(-event.deltaY * 0.0015)));
            const cx = event.clientX - rect.left - rect.width / 2, cy = event.clientY - rect.top - rect.height / 2;
            view.current = { k: next, x: cx - (cx - view.current.x) * next / old, y: cy - (cy - view.current.y) * next / old }; requestDraw();
        };
        const down = (event: PointerEvent) => {
            if (event.button !== 0) return;
            const node = nodeAt(toWorld(event));
            pull(undefined, undefined);
            drag = { mode: node ? "node" : "pan", node, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false, pointerId: event.pointerId };
            element.setPointerCapture(event.pointerId);
            if (node) { node.fx = node.x; node.fy = node.y; }
            element.style.cursor = "grabbing";
        };
        const move = (event: PointerEvent) => {
            if (!drag) { const point = toWorld(event); const node = nodeAt(point); setHover(node?.id); pull(node, point); element.style.cursor = node || edgeAt(point) ? "pointer" : "grab"; return; }
            if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3 && !drag.moved) {
                drag.moved = true;
                if (drag.mode === "node" && !reducedMotion()) simulation.current?.alphaTarget(0.25).restart();
            }
            if (!drag.moved) return;
            if (drag.mode === "node" && drag.node) { const point = toWorld(event); drag.node.fx = point.x; drag.node.fy = point.y; if (reducedMotion()) { drag.node.x = point.x; drag.node.y = point.y; } setHover(drag.node.id, true); }
            else { autoFit.current = false; view.current.x += event.clientX - drag.lastX; view.current.y += event.clientY - drag.lastY; }
            drag.lastX = event.clientX; drag.lastY = event.clientY; requestDraw();
        };
        const up = (event: PointerEvent) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            const finished = drag; drag = null;
            if (finished.node) { finished.node.fx = null; finished.node.fy = null; simulation.current?.alphaTarget(0); }
            element.style.cursor = "grab";
            if (finished.moved) return;
            if (finished.node) { pickedOnCanvas.current = finished.node.id; latest.current.onSelectNode(finished.node.id); return; }
            const edge = edgeAt(toWorld(event)); if (edge) latest.current.onSelectEdge(edge);
        };
        const leave = () => { if (!drag) { setHover(undefined); pull(undefined, undefined); } };
        element.addEventListener("wheel", wheel, { passive: false }); element.addEventListener("pointerdown", down); element.addEventListener("pointermove", move);
        element.addEventListener("pointerup", up); element.addEventListener("pointercancel", up); element.addEventListener("pointerleave", leave);
        return () => {
            element.removeEventListener("wheel", wheel); element.removeEventListener("pointerdown", down); element.removeEventListener("pointermove", move);
            element.removeEventListener("pointerup", up); element.removeEventListener("pointercancel", up); element.removeEventListener("pointerleave", leave);
        };
    }, []);

    useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); clearTimeout(dimTimer.current); }, []);

    return <div ref={host} className="graph-host"><canvas ref={canvas} aria-label="Interactive connection graph. Drag people to rearrange, scroll to zoom. Use the search box for keyboard navigation." /></div>;
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) { const dx = x2 - x1, dy = y2 - y1; if (!dx && !dy) return Math.hypot(px - x1, py - y1); const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)); }
