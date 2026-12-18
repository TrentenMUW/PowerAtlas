import { overlaps } from "./dates";
import type { EdgeContribution, Event, Evidence, GraphEdge, GraphFilters, PartyAffiliation, ProjectedGraph, Snapshot } from "./types";

const pairKey = (a: string, b: string) => [a, b].sort().join("::");

/** Lookup tables built once per snapshot, so re-filtering stays fast with thousands of records. */
interface SnapshotIndex { evidence: Map<string, Evidence[]>; events: Map<string, Event>; topics: Map<string, string[]>; categories: Map<string, string[]>; parties: Set<string>; partyOf: Map<string, PartyAffiliation> }
const indexes = new WeakMap<Snapshot, SnapshotIndex>();
const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); };

function indexFor(snapshot: Snapshot): SnapshotIndex {
    const cached = indexes.get(snapshot); if (cached) return cached;
    const verified = new Map<string, string>();
    for (const revision of snapshot.revisions) if (revision.status === "verified") verified.set(revision.id, `${revision.recordKind}:${revision.recordId}`);
    const evidence = new Map<string, Evidence[]>();
    for (const item of snapshot.evidence) { const key = verified.get(item.revisionId); if (key && item.supportType === "supports") push(evidence, key, item); }
    const topics = new Map<string, string[]>();
    for (const item of snapshot.topicJunctions) { if (item.eventId) push(topics, `event:${item.eventId}`, item.topicId); if (item.relationshipId) push(topics, `relationship:${item.relationshipId}`, item.topicId); }
    const categories = new Map<string, string[]>();
    for (const item of snapshot.entityCategories) push(categories, item.entityId, item.categoryId);
    const { parties, partyOf } = partyAffiliations(snapshot);
    const index = { evidence, events: new Map(snapshot.events.map((item) => [item.id, item])), topics, categories, parties, partyOf };
    indexes.set(snapshot, index);
    return index;
}

const isPartyType = (type: string) => /political party/i.test(type);

/**
 * Political parties are shown as a coloured dot beside each member's name instead of as nodes:
 * as nodes they connect everyone in them and swamp every path.
 */
export function partyAffiliations(snapshot: Snapshot): { parties: Set<string>; partyOf: Map<string, PartyAffiliation> } {
    const parties = new Set(snapshot.organizations.filter((item) => isPartyType(item.organizationType)).map((item) => item.entityId));
    const names = new Map(snapshot.entities.map((item) => [item.id, item.displayName]));
    const partyOf = new Map<string, PartyAffiliation>();
    const current = snapshot.relationships.filter((item) => parties.has(item.targetEntityId) && item.typeId === "member_of" && !item.validTo)
        .sort((a, b) => (a.validFrom ?? "").localeCompare(b.validFrom ?? ""));
    for (const item of current) partyOf.set(item.sourceEntityId, { id: item.targetEntityId, name: names.get(item.targetEntityId) ?? item.targetEntityId });
    return { parties, partyOf };
}

export function projectGraph(snapshot: Snapshot, filters: GraphFilters): ProjectedGraph {
    const index = indexFor(snapshot);
    const wantedCategories = new Set(filters.categoryIds), wantedTypes = new Set(filters.contributionTypes), wantedTopics = new Set(filters.topicIds);
    const hasTopic = (key: string) => (index.topics.get(key) ?? []).some((id) => wantedTopics.has(id));
    const visibleEntities = snapshot.entities.filter((entity) => {
        if (entity.kind === "organization" && (!filters.includeOrganizations || index.parties.has(entity.id))) return false;
        if (!wantedCategories.size) return true;
        return (index.categories.get(entity.id) ?? []).some((id) => wantedCategories.has(id));
    });
    const visibleIds = new Set(visibleEntities.map((item) => item.id));
    const contributions: EdgeContribution[] = [];
    for (const relationship of snapshot.relationships) {
        if (!visibleIds.has(relationship.sourceEntityId) || !visibleIds.has(relationship.targetEntityId)) continue;
        if (wantedTypes.size && !wantedTypes.has(relationship.typeId)) continue;
        if (wantedTopics.size && !hasTopic(`relationship:${relationship.id}`)) continue;
        if (!overlaps(relationship.validFrom, relationship.validTo, filters.dateFrom, filters.dateTo, relationship.endState === "ongoing")) continue;
        const type = snapshot.relationshipTypes.find((item) => item.id === relationship.typeId);
        contributions.push({ id: relationship.id, kind: "relationship", type: relationship.typeId, sourceEntityId: relationship.sourceEntityId, targetEntityId: relationship.targetEntityId, directed: type?.directed ?? true, description: relationship.description, start: relationship.validFrom, end: relationship.validTo, evidence: index.evidence.get(`relationship:${relationship.id}`) ?? [] });
    }
    for (const interaction of snapshot.interactions) {
        const event = index.events.get(interaction.eventId);
        if (!event || !visibleIds.has(interaction.sourceEntityId) || !visibleIds.has(interaction.targetEntityId)) continue;
        if (wantedTypes.size && !wantedTypes.has(interaction.type)) continue;
        if (wantedTopics.size && !hasTopic(`event:${event.id}`)) continue;
        if (!overlaps(event.start, event.end, filters.dateFrom, filters.dateTo)) continue;
        contributions.push({ id: interaction.id, kind: "interaction", type: interaction.type, sourceEntityId: interaction.sourceEntityId, targetEntityId: interaction.targetEntityId, directed: interaction.directed, description: interaction.description, start: event.start, end: event.end, eventId: event.id, evidence: index.evidence.get(`interaction:${interaction.id}`) ?? [] });
    }
    const grouped = new Map<string, EdgeContribution[]>();
    for (const item of contributions) push(grouped, pairKey(item.sourceEntityId, item.targetEntityId), item);
    const edges: GraphEdge[] = [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, items]) => ({
        id, source: id.split("::")[0], target: id.split("::")[1], contributions: items.sort((a, b) => (a.start ?? "9999").localeCompare(b.start ?? "9999") || a.id.localeCompare(b.id)),
        relationshipCount: items.filter((item) => item.kind === "relationship").length,
        eventCount: new Set(items.filter((item) => item.eventId).map((item) => item.eventId)).size
    }));
    const degree = new Map<string, Set<string>>();
    for (const edge of edges) { if (!degree.has(edge.source)) degree.set(edge.source, new Set()); if (!degree.has(edge.target)) degree.set(edge.target, new Set()); degree.get(edge.source)!.add(edge.target); degree.get(edge.target)!.add(edge.source); }
    const nodes = visibleEntities.filter((entity) => !filters.hideIsolated || degree.has(entity.id)).map((entity) => ({ entity, id: entity.id, categories: index.categories.get(entity.id) ?? [], neighborCount: degree.get(entity.id)?.size ?? 0, ...(index.partyOf.has(entity.id) ? { party: index.partyOf.get(entity.id) } : {}) }));
    return { nodes, edges };
}

export function shortestPath(graph: ProjectedGraph, start: string, goal: string): string[] | null {
    if (start === goal) return graph.nodes.some((node) => node.id === start) ? [start] : null;
    const adjacency = new Map<string, string[]>();
    for (const edge of graph.edges) { push(adjacency, edge.source, edge.target); push(adjacency, edge.target, edge.source); }
    for (const values of adjacency.values()) values.sort();
    const queue = [start]; const previous = new Map<string, string | null>([[start, null]]);
    for (let head = 0; head < queue.length; head++) {
        const current = queue[head];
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
    const adjacency = new Map<string, string[]>();
    for (const edge of graph.edges) { push(adjacency, edge.source, edge.target); push(adjacency, edge.target, edge.source); }
    const result = new Set([root]); let frontier = [root];
    for (let step = 0; step < depth; step++) { const next: string[] = []; for (const id of frontier) for (const neighbor of adjacency.get(id) ?? []) if (!result.has(neighbor)) { result.add(neighbor); next.push(neighbor); } frontier = next; }
    return result;
}
