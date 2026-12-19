/**
 * Exact graph queries the chat model can call instead of working them out in its head:
 * shortest paths, rankings and counts. Shared by the Worker and the browser (own-key mode).
 */
import { partyAffiliations, projectGraph, shortestPath } from "../domain/graph";
import type { GraphFilters, ProjectedGraph, Snapshot } from "../domain/types";

export interface ToolDefinition { name: string; description: string; input_schema: Record<string, unknown> }
export interface ChatTools { definitions: ToolDefinition[]; run: (name: string, input: Record<string, unknown>) => string }

const everything: GraphFilters = { includeOrganizations: true, categoryIds: [], contributionTypes: [], topicIds: [], hideIsolated: false };
const MAX_LIMIT = 30;

export const TOOL_DEFINITIONS: ToolDefinition[] = [
    {
        name: "find_path",
        description: "Find the shortest chain of recorded links between two entities in the dataset (political parties are never used as steps). Use this for any 'how is X connected to Y' question where the link is not direct, instead of searching the relationship list yourself. Returns every step with its record ids.",
        input_schema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Entity id (preferred) or exact display name." },
                to: { type: "string", description: "Entity id (preferred) or exact display name." },
                avoid: { type: "array", items: { type: "string" }, description: "Entity ids or names the path must not pass through, e.g. ['person-donald-trump']." },
                people_only: { type: "boolean", description: "If true, only people may be steps (no organizations)." }
            },
            required: ["from", "to"]
        }
    },
    {
        name: "rank_entities",
        description: "Rank entities by how many distinct other entities they are directly linked to (parties excluded). Use this for 'who/which is most connected' questions instead of counting by hand.",
        input_schema: {
            type: "object",
            properties: {
                kind: { type: "string", enum: ["person", "organization"], description: "Limit to people or to organizations." },
                group: { type: "string", description: "Limit to one display group, by id or label (e.g. 'senator', 'Billionaire')." },
                organization_type: { type: "string", description: "Limit organizations to a type, e.g. 'federal agency', 'company'." },
                exclude: { type: "array", items: { type: "string" }, description: "Entity ids or names to leave out of the ranking." },
                limit: { type: "integer", description: `How many to return (1–${MAX_LIMIT}, default 10).` }
            }
        }
    },
    {
        name: "count_people",
        description: "Exact counts of people by current political party or by display group, with the names in each bucket. Use this for any 'how many' question about people instead of counting by hand.",
        input_schema: {
            type: "object",
            properties: {
                by: { type: "string", enum: ["party", "group"], description: "Count by current party membership or by display group." },
                group: { type: "string", description: "With by='party', count only people in this display group (id or label)." }
            },
            required: ["by"]
        }
    }
];

/** Tools bound to one snapshot. Every result is JSON text the model can quote from. */
export function chatTools(snapshot: Snapshot): ChatTools {
    let graph: ProjectedGraph | undefined;
    const full = () => (graph ??= projectGraph(snapshot, everything));
    const byId = new Map(snapshot.entities.map((entity) => [entity.id, entity]));
    const byName = new Map(snapshot.entities.map((entity) => [entity.displayName.toLowerCase(), entity]));
    const categoryLabel = new Map(snapshot.categories.map((item) => [item.id, item.label]));
    const categoryId = (value: string) => snapshot.categories.find((item) => item.id === value.toLowerCase() || item.label.toLowerCase() === value.toLowerCase())?.id;
    const resolve = (value: unknown) => typeof value === "string" ? byId.get(value) ?? byName.get(value.trim().toLowerCase()) : undefined;
    const name = (id: string) => byId.get(id)?.displayName ?? id;

    const findPath = (input: Record<string, unknown>) => {
        const from = resolve(input.from), to = resolve(input.to);
        if (!from || !to) return { error: `Unknown entity: ${!from ? input.from : input.to}. Use an id from the dataset.` };
        const avoid = new Set((Array.isArray(input.avoid) ? input.avoid : []).map((value) => resolve(value)?.id).filter((id): id is string => Boolean(id)));
        const base = input.people_only ? projectGraph(snapshot, { ...everything, includeOrganizations: false }) : full();
        const filtered: ProjectedGraph = avoid.size
            ? { nodes: base.nodes.filter((node) => !avoid.has(node.id)), edges: base.edges.filter((edge) => !avoid.has(edge.source) && !avoid.has(edge.target)) }
            : base;
        const ids = shortestPath(filtered, from.id, to.id);
        if (!ids) return { found: false, note: "No chain of recorded links connects them under these conditions." };
        const steps = ids.slice(1).map((id, index) => {
            const previous = ids[index];
            const edge = filtered.edges.find((item) => (item.source === previous && item.target === id) || (item.source === id && item.target === previous))!;
            return { from: `${name(previous)} (${previous})`, to: `${name(id)} (${id})`, records: edge.contributions.slice(0, 3).map((item) => `${item.id}: ${name(item.sourceEntityId)} —${item.type}→ ${name(item.targetEntityId)}: ${item.description}`) };
        });
        return { found: true, length: steps.length, path: ids.map((id) => `${name(id)} (${id})`), steps, note: "This is one shortest chain; others of the same length may exist." };
    };

    const rank = (input: Record<string, unknown>) => {
        const group = typeof input.group === "string" ? categoryId(input.group) : undefined;
        if (input.group && !group) return { error: `Unknown group: ${input.group}. Groups: ${snapshot.categories.map((item) => item.label).join(", ")}.` };
        const orgType = typeof input.organization_type === "string" ? input.organization_type.toLowerCase() : undefined;
        const types = new Map(snapshot.organizations.map((item) => [item.entityId, item.organizationType.toLowerCase()]));
        const exclude = new Set((Array.isArray(input.exclude) ? input.exclude : []).map((value) => resolve(value)?.id).filter(Boolean));
        const limit = Math.min(MAX_LIMIT, Math.max(1, Number(input.limit) || 10));
        const ranked = full().nodes
            .filter((node) => !input.kind || node.entity.kind === input.kind)
            .filter((node) => !group || node.categories.includes(group))
            .filter((node) => !orgType || types.get(node.id)?.includes(orgType))
            .filter((node) => !exclude.has(node.id))
            .sort((a, b) => b.neighborCount - a.neighborCount || a.entity.displayName.localeCompare(b.entity.displayName))
            .slice(0, limit)
            .map((node, index) => ({ rank: index + 1, entity: `${node.entity.displayName} (${node.id})`, directConnections: node.neighborCount }));
        return { ranked, note: "Counts distinct directly linked entities; political parties are not counted." };
    };

    const count = (input: Record<string, unknown>) => {
        const people = snapshot.entities.filter((entity) => entity.kind === "person");
        const groupsOf = new Map<string, string[]>();
        for (const item of snapshot.entityCategories) groupsOf.set(item.entityId, [...(groupsOf.get(item.entityId) ?? []), item.categoryId]);
        const buckets = new Map<string, string[]>();
        const add = (key: string, id: string) => buckets.set(key, [...(buckets.get(key) ?? []), name(id)]);
        if (input.by === "party") {
            const group = typeof input.group === "string" ? categoryId(input.group) : undefined;
            if (input.group && !group) return { error: `Unknown group: ${input.group}.` };
            const { partyOf } = partyAffiliations(snapshot);
            for (const person of people) if (!group || (groupsOf.get(person.id) ?? []).includes(group)) add(partyOf.get(person.id)?.name ?? "No party recorded", person.id);
        } else {
            for (const person of people) for (const id of groupsOf.get(person.id) ?? []) if (id !== "organization" && categoryLabel.has(id)) add(categoryLabel.get(id)!, person.id);
        }
        return { totalPeople: people.length, counts: Object.fromEntries([...buckets.entries()].sort((a, b) => b[1].length - a[1].length).map(([key, names]) => [key, { count: names.length, names: names.sort() }])),
            note: input.by === "party" ? "Party is the current recorded membership; people without one are listed separately." : "A person can be in more than one group." };
    };

    const run = (toolName: string, input: Record<string, unknown>) => {
        try {
            const result = toolName === "find_path" ? findPath(input) : toolName === "rank_entities" ? rank(input) : toolName === "count_people" ? count(input) : { error: `Unknown tool ${toolName}.` };
            return JSON.stringify(result);
        } catch (error) {
            return JSON.stringify({ error: `Tool failed: ${error instanceof Error ? error.message : String(error)}` });
        }
    };
    return { definitions: TOOL_DEFINITIONS, run };
}
