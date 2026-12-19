import type { GraphNode } from "../domain/types";

/** Node colours by display category, in priority order. */
export const categoryColors: [categoryId: string, color: string][] = [
    ["executive", "#d7b55b"],
    ["governor", "#ef8f6b"],
    ["senator", "#5ec8d8"],
    ["representative", "#7dd3fc"],
    ["staff", "#6ea8fe"],
    ["cabinet", "#a78bfa"],
    ["justice", "#e5e7eb"],
    ["regulator", "#94a3b8"],
    ["family", "#e879f9"],
    ["donor", "#f59e0b"],
    ["media", "#2dd4bf"],
    ["tech", "#818cf8"],
    ["finance", "#fb923c"],
    ["ceo", "#f472b6"],
    ["advocacy", "#a3e635"],
    ["billionaire", "#61c78b"],
    ["other", "#9ca3af"]
];
const colorById = new Map(categoryColors);

/** The display group that decides a node's colour: the first group listed in the person's own record. */
export function primaryCategory(categories: string[]): string | undefined {
    return categories.find((id) => colorById.has(id));
}
export const defaultNodeColor = "#8a929b";

/** Display groups that hold public office: these people are coloured by party instead of by group. */
export const governmentCategories = new Set(["executive", "governor", "senator", "representative", "cabinet", "staff"]);

/**
 * People in government take their party's colour (Republican red, Democratic blue).
 * Everyone else, and officials without a major party, keep their display group's colour.
 */
export function colorFor(node: GraphNode): string {
    const inGovernment = node.categories.some((id) => governmentCategories.has(id));
    const party = inGovernment && node.party ? partyColor(node.party.name) : undefined;
    const group = primaryCategory(node.categories);
    return party ?? (group ? colorById.get(group) : undefined) ?? defaultNodeColor;
}

export function edgeColor(type: string): string {
    switch (type) {
        case "meeting": return "#f3f4f6";
        case "endorsement": return "#58c87d";
        case "contribution": return "#d7b55b";
        case "partnership": return "#9d7fea";
        case "criticism": return "#e26363";
        case "family": return "#ee8e52";
        case "appointment": return "#538eda";
        default: return "#727a82";
    }
}

/** Conventional U.S. party colours for the two major parties; other parties get no party colour. */
export function partyColor(name: string): string | undefined {
    if (/democrat/i.test(name)) return "#3b82f6";
    if (/republican/i.test(name)) return "#ef4444";
    return undefined;
}

export const dashedTypes = new Set(["meeting", "criticism"]);
