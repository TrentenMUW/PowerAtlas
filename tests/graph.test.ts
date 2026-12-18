import { describe, expect, it } from "vitest";
import { demoSnapshot } from "../src/data/demo";
import { projectGraph, shortestPath } from "../src/domain/graph";
import type { GraphFilters, Snapshot } from "../src/domain/types";

const filters: GraphFilters = { includeOrganizations: false, categoryIds: [], contributionTypes: [], topicIds: [], hideIsolated: false };

describe("graph projection", () => {
    it("groups three meetings and one advisory relationship into one line", () => {
        const graph = projectGraph(demoSnapshot, filters);
        const edge = graph.edges.find((item) => item.id === "person-a::person-b");
        expect(edge).toBeDefined();
        expect(edge?.eventCount).toBe(3);
        expect(edge?.relationshipCount).toBe(1);
        expect(edge?.contributions).toHaveLength(4);
    });

    it("counts an event once regardless of citation count and filters before grouping", () => {
        const snapshot = structuredClone(demoSnapshot);
        snapshot.evidence.push({ ...snapshot.evidence.find((item) => item.revisionId === "rev:interaction:interaction-1")!, id: "second-citation" });
        const all = projectGraph(snapshot, filters).edges.find((item) => item.id === "person-a::person-b")!;
        expect(all.eventCount).toBe(3);
        const meetings = projectGraph(snapshot, { ...filters, contributionTypes: ["meeting"] }).edges[0];
        expect(meetings.relationshipCount).toBe(0);
        expect(meetings.eventCount).toBe(3);
    });

    it("does not create links from participants or statements alone", () => {
        const snapshot = structuredClone(demoSnapshot);
        snapshot.events.push({ id: "conference", type: "conference", title: "Large conference", description: "Fixture", start: "2024-04-01" });
        snapshot.eventParticipants.push(...Array.from({ length: 15 }, (_, index) => ({ id: `conference:p${index}:attendee`, eventId: "conference", entityId: index % 2 ? "person-a" : "person-b", role: `attendee-${index}` })));
        snapshot.statements.push({ id: "conference-quote", speakerEntityId: "person-a", eventId: "conference", summary: "Fixture quote", quote: "Hello", kind: "other" });
        const before = projectGraph(snapshot, filters).edges.find((item) => item.id === "person-a::person-b")!;
        expect(before.eventCount).toBe(3);
        snapshot.interactions.push({ id: "conference-conversation", eventId: "conference", type: "meeting", sourceEntityId: "person-a", targetEntityId: "person-b", directed: false, description: "Documented pair-specific conversation." });
        const after = projectGraph(snapshot, filters).edges.find((item) => item.id === "person-a::person-b")!;
        expect(after.eventCount).toBe(4);
    });

    it("retains organization paths without inventing a hidden shortcut", () => {
        const visible = projectGraph(demoSnapshot, { ...filters, includeOrganizations: true });
        expect(shortestPath(visible, "person-a", "person-b")).toEqual(["person-a", "person-b"]);
        const withoutDirect = structuredClone(demoSnapshot); withoutDirect.relationships = withoutDirect.relationships.filter((item) => item.id !== "rel-adviser"); withoutDirect.interactions = [];
        expect(shortestPath(projectGraph(withoutDirect, { ...filters, includeOrganizations: true }), "person-a", "person-b")).toEqual(["person-a", "company-c", "agency-d", "person-b"]);
        expect(shortestPath(projectGraph(withoutDirect, filters), "person-a", "person-b")).toBeNull();
    });

    it("removes a filtered path and restores it deterministically", () => {
        const snapshot = structuredClone(demoSnapshot); snapshot.relationships = snapshot.relationships.filter((item) => item.id !== "rel-adviser"); snapshot.interactions = [];
        const all = projectGraph(snapshot, { ...filters, includeOrganizations: true });
        expect(shortestPath(all, "person-a", "person-b")).not.toBeNull();
        expect(shortestPath(projectGraph(snapshot, { ...filters, includeOrganizations: true, contributionTypes: ["owns"] }), "person-a", "person-b")).toBeNull();
        expect(shortestPath(all, "person-a", "person-b")).toEqual(["person-a", "company-c", "agency-d", "person-b"]);
    });

    it("keeps statements separate and shared topics create no edges", () => {
        expect(demoSnapshot.statements).toHaveLength(2);
        expect(demoSnapshot.statements[1].supersedesStatementId).toBe("statement-old");
        const snapshot = structuredClone(demoSnapshot); snapshot.relationships = []; snapshot.interactions = [];
        expect(projectGraph(snapshot, { ...filters, topicIds: ["ai"] }).edges).toHaveLength(0);
    });
});

describe("political parties", () => {
    it("shows party as an attribute, not a node or a path", () => {
        const snapshot = structuredClone(demoSnapshot);
        snapshot.entities.push({ id: "party-x", kind: "organization", displayName: "Democratic Party", aliases: [] });
        snapshot.organizations.push({ entityId: "party-x", organizationType: "political party" });
        snapshot.relationshipTypes.push({ id: "member_of", label: "member of", inverseLabel: "has member", directed: true, allowedEndpointKinds: [["person", "organization"]] });
        snapshot.relationships.push({ id: "m-b", typeId: "member_of", sourceEntityId: "person-b", targetEntityId: "party-x", description: "Member.", endState: "ongoing" },
            { id: "m-e", typeId: "member_of", sourceEntityId: "person-e", targetEntityId: "party-x", description: "Member.", endState: "ongoing" });
        const graph = projectGraph(snapshot, { ...filters, includeOrganizations: true });
        expect(graph.nodes.some((node) => node.id === "party-x")).toBe(false);
        expect(graph.nodes.find((node) => node.id === "person-b")?.party?.name).toBe("Democratic Party");
        expect(shortestPath(graph, "person-b", "person-e")).toBeNull();
    });
});

describe("node colours", () => {
    it("colours officials by party and everyone else by group", async () => {
        const { colorFor } = await import("../src/components/palette");
        const base = { entity: demoSnapshot.entities[0], neighborCount: 0 };
        expect(colorFor({ ...base, id: "s", categories: ["senator"], party: { id: "r", name: "Republican Party" } })).toBe("#ef4444");
        expect(colorFor({ ...base, id: "g", categories: ["governor"], party: { id: "d", name: "Democratic Party" } })).toBe("#3b82f6");
        expect(colorFor({ ...base, id: "b", categories: ["billionaire"], party: { id: "r", name: "Republican Party" } })).toBe("#61c78b");
        expect(colorFor({ ...base, id: "i", categories: ["senator"], party: { id: "x", name: "Independent" } })).toBe("#5ec8d8");
    });
});
