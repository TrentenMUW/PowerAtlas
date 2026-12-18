import type { GraphNode } from "../domain/types";

/** Node colours by display category, in priority order. */
export const categoryColors: [categoryId: string, color: string][] = [
    ["executive", "#d7b55b"],
    ["governor", "#ef8f6b"],
    ["senator", "#5ec8d8"],
    ["staff", "#6ea8fe"],
    ["cabinet", "#a78bfa"],
    ["billionaire", "#61c78b"]
];
export const defaultNodeColor = "#8a929b";

export function colorFor(node: GraphNode): string {
    return categoryColors.find(([id]) => node.categories.includes(id))?.[1] ?? defaultNodeColor;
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

/** Conventional U.S. party colours; anything else gets a neutral dot. */
export function partyColor(name: string): string {
    if (/democrat/i.test(name)) return "#3b82f6";
    if (/republican/i.test(name)) return "#ef4444";
    if (/libertarian/i.test(name)) return "#eab308";
    if (/green/i.test(name)) return "#22c55e";
    return "#a3a3a3";
}

export const dashedTypes = new Set(["meeting", "criticism"]);
