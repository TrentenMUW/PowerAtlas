import { describe, expect, it } from "vitest";
import { demoSnapshot } from "../src/data/demo";
import { projectGraph } from "../src/domain/graph";
import { approvedRecordCounts, publishedSnapshot } from "../src/domain/publication";
import type { GraphFilters, Relationship, Revision, Snapshot } from "../src/domain/types";
import { validateSnapshot } from "../src/domain/validation";

const filters: GraphFilters = { includeOrganizations: true, categoryIds: [], contributionTypes: [], topicIds: [], hideIsolated: false };
const later = "2026-12-19T00:00:00Z";

function appendRevision(snapshot: Snapshot, recordKind: Revision["recordKind"], recordId: string, status: Revision["status"], payload: unknown, withEvidence = true) {
    const id = `rev:${recordKind}:${recordId}:${status}:${snapshot.revisions.length}`;
    snapshot.revisions.push({ id, recordKind, recordId, recordedAt: later, sequence: 1, status, verifiedAt: status === "verified" ? later : undefined, payload });
    if (withEvidence) snapshot.evidence.push({ id: `evidence:${id}`, revisionId: id, fieldPath: "/", sourceId: "fictional-source", supportType: "supports", explanation: "fixture" });
}

describe("publication", () => {
    it("publishes the whole verified fixture unchanged and valid", () => {
        const published = publishedSnapshot(demoSnapshot);
        expect(() => validateSnapshot(published)).not.toThrow();
        expect(approvedRecordCounts(published)).toEqual(approvedRecordCounts(demoSnapshot));
        expect(projectGraph(published, filters).edges).toEqual(projectGraph(demoSnapshot, filters).edges);
    });

    it("removes a retracted relationship from the graph instead of falling back to the earlier approval", () => {
        const snapshot = structuredClone(demoSnapshot);
        appendRevision(snapshot, "relationship", "rel-contract", "retracted", snapshot.relationships.find((item) => item.id === "rel-contract"));
        const published = publishedSnapshot(snapshot);
        expect(published.relationships.map((item) => item.id)).not.toContain("rel-contract");
        expect(projectGraph(published, filters).edges.map((item) => item.id)).not.toContain("agency-d::company-c");
        expect(published.revisions.some((item) => item.recordId === "rel-contract")).toBe(false);
    });

    it("ignores pending proposals and unsupported approvals but keeps the approved version", () => {
        const snapshot = structuredClone(demoSnapshot);
        const original = snapshot.relationships.find((item) => item.id === "rel-adviser")!;
        appendRevision(snapshot, "relationship", "rel-adviser", "pending", { ...original, description: "Pending rewrite" });
        expect(publishedSnapshot(snapshot).relationships.find((item) => item.id === "rel-adviser")?.description).toBe(original.description);
        const unsupported = structuredClone(demoSnapshot);
        appendRevision(unsupported, "relationship", "rel-new", "verified", { ...original, id: "rel-new" }, false);
        expect(publishedSnapshot(unsupported).relationships.map((item) => item.id)).not.toContain("rel-new");
    });

    it("publishes the corrected payload from the latest verified revision", () => {
        const snapshot = structuredClone(demoSnapshot);
        const corrected: Relationship = { ...snapshot.relationships.find((item) => item.id === "rel-adviser")!, description: "Corrected description." };
        appendRevision(snapshot, "relationship", "rel-adviser", "verified", corrected);
        const published = publishedSnapshot(snapshot);
        expect(published.relationships.find((item) => item.id === "rel-adviser")?.description).toBe("Corrected description.");
        expect(published.evidence.filter((item) => item.revisionId.startsWith("rev:relationship:rel-adviser"))).toHaveLength(1);
    });

    it("drops dependent records when an entity is retracted", () => {
        const snapshot = structuredClone(demoSnapshot);
        appendRevision(snapshot, "entity", "person-b", "retracted", snapshot.entities.find((item) => item.id === "person-b"));
        const published = publishedSnapshot(snapshot);
        expect(() => validateSnapshot(published)).not.toThrow();
        expect(published.people.map((item) => item.entityId)).not.toContain("person-b");
        expect(published.interactions).toHaveLength(0);
        expect(published.relationships.some((item) => item.sourceEntityId === "person-b" || item.targetEntityId === "person-b")).toBe(false);
    });

    it("respects a knowledge cutoff", () => {
        expect(publishedSnapshot(demoSnapshot, "2026-01-01T00:00:00Z").entities).toHaveLength(0);
    });
});
