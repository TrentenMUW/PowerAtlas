import { overlaps } from "./dates";
import type { EdgeContribution, GraphEdge, GraphFilters, ProjectedGraph, Snapshot } from "./types";

const pairKey = (a: string, b: string) => [a, b].sort().join("::");

function recordEvidence(snapshot: Snapshot, kind: string, id: string) {
    const revisionIds = snapshot.revisions.filter((item) => item.recordKind === kind && item.recordId === id && item.status === "verified").map((item) => item.id);
    return snapshot.evidence.filter((item) => revisionIds.includes(item.revisionId) && item.supportType === "supports");
}

function topicsFor(snapshot: Snapshot, kind: "event" | "relationship", id: string): string[] {
    return snapshot.topicJunctions.filter((item) => item[`${kind}Id`] === id).map((item) => item.topicId);
}

export function projectGraph(snapshot: Snapshot, filters: GraphFilters): ProjectedGraph {
    const visibleEntities = snapshot.entities.filter((entity) => {
        if (entity.kind === "organization" && !filters.includeOrganizations) return false;
        if (!filters.categoryIds.length) return true;
        return snapshot.entityCategories.some((item) => item.entityId === entity.id && filters.categoryIds.includes(item.categoryId));
    });
    const visibleIds = new Set(visibleEntities.map((item) => item.id));
    const contributions: EdgeContribution[] = [];
    for (const relationship of snapshot.relationships) {
        if (!visibleIds.has(relationship.sourceEntityId) || !visibleIds.has(relationship.targetEntityId)) continue;
        if (filters.contributionTypes.length && !filters.contributionTypes.includes(relationship.typeId)) continue;
        if (filters.topicIds.length && !topicsFor(snapshot, "relationship", relationship.id).some((id) => filters.topicIds.includes(id))) continue;
        if (!overlaps(relationship.validFrom, relationship.validTo, filters.dateFrom, filters.dateTo, relationship.endState === "ongoing")) continue;
        const type = snapshot.relationshipTypes.find((item) => item.id === relationship.typeId);
        contributions.push({ id: relationship.id, kind: "relationship", type: relationship.typeId, sourceEntityId: relationship.sourceEntityId, targetEntityId: relationship.targetEntityId, directed: type?.directed ?? true, description: relationship.description, start: relationship.validFrom, end: relationship.validTo, evidence: recordEvidence(snapshot, "relationship", relationship.id) });
    }
    for (const interaction of snapshot.interactions) {
        const event = snapshot.events.find((item) => item.id === interaction.eventId);
        if (!event || !visibleIds.has(interaction.sourceEntityId) || !visibleIds.has(interaction.targetEntityId)) continue;
        if (filters.contributionTypes.length && !filters.contributionTypes.includes(interaction.type)) continue;
        if (filters.topicIds.length && !topicsFor(snapshot, "event", event.id).some((id) => filters.topicIds.includes(id))) continue;
        if (!overlaps(event.start, event.end, filters.dateFrom, filters.dateTo)) continue;
        contributions.push({ id: interaction.id, kind: "interaction", type: interaction.type, sourceEntityId: interaction.sourceEntityId, targetEntityId: interaction.targetEntityId, directed: interaction.directed, description: interaction.description, start: event.start, end: event.end, eventId: event.id, evidence: recordEvidence(snapshot, "interaction", interaction.id) });
    }
    const grouped = new Map<string, EdgeContribution[]>();
    for (const item of contributions) grouped.set(pairKey(item.sourceEntityId, item.targetEntityId), [...(grouped.get(pairKey(item.sourceEntityId, item.targetEntityId)) ?? []), item]);
    const edges: GraphEdge[] = [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, items]) => ({
        id, source: id.split("::")[0], target: id.split("::")[1], contributions: items.sort((a, b) => (a.start ?? "9999").localeCompare(b.start ?? "9999") || a.id.localeCompare(b.id)),
        relationshipCount: items.filter((item) => item.kind === "relationship").length,
        eventCount: new Set(items.filter((item) => item.eventId).map((item) => item.eventId)).size
    }));
    const degree = new Map<string, Set<string>>();
    for (const edge of edges) { if (!degree.has(edge.source)) degree.set(edge.source, new Set()); if (!degree.has(edge.target)) degree.set(edge.target, new Set()); degree.get(edge.source)!.add(edge.target); degree.get(edge.target)!.add(edge.source); }
    const nodes = visibleEntities.filter((entity) => !filters.hideIsolated || degree.has(entity.id)).map((entity) => ({ entity, id: entity.id, categories: snapshot.entityCategories.filter((item) => item.entityId === entity.id).map((item) => item.categoryId), neighborCount: degree.get(entity.id)?.size ?? 0 }));
    return { nodes, edges };
}

export function shortestPath(graph: ProjectedGraph, start: string, goal: string): string[] | null {
    if (start === goal) return graph.nodes.some((node) => node.id === start) ? [start] : null;
    const adjacency = new Map<string, string[]>();
    for (const edge of graph.edges) { adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target]); adjacency.set(edge.target, [...(adjacency.get(edge.target) ?? []), edge.source]); }
    for (const values of adjacency.values()) values.sort();
    const queue = [start]; const previous = new Map<string, string | null>([[start, null]]);
    while (queue.length) {
        const current = queue.shift()!;
        for (const next of adjacency.get(current) ?? []) {
            if (previous.has(next)) continue;
            previous.set(next, current);
            if (next === goal) { const path = [goal]; let cursor: string | null = current; while (cursor) { path.push(cursor); cursor = previous.get(cursor) ?? null; } return path.reverse(); }
            queue.push(next);
        }
    }
    return null;
}

export function edgeBetween(graph: ProjectedGraph, a: string, b: string): GraphEdge | undefined { return graph.edges.find((edge) => edge.id === pairKey(a, b)); }

export function neighborhood(graph: ProjectedGraph, root: string, depth: number): Set<string> {
    const result = new Set([root]); let frontier = [root];
    for (let step = 0; step < depth; step++) { const next: string[] = []; for (const id of frontier) for (const edge of graph.edges) { const neighbor = edge.source === id ? edge.target : edge.target === id ? edge.source : undefined; if (neighbor && !result.has(neighbor)) { result.add(neighbor); next.push(neighbor); } } frontier = next; }
    return result;
}
