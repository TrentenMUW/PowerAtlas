import { describe, expect, it } from "vitest";
import { compileRecords, RecordError, type RecordBundle } from "../src/data/records";
import { publishedSnapshot } from "../src/domain/publication";
import { validateSnapshot } from "../src/domain/validation";

const bundle = (): RecordBundle => ({
    selection: { snapshotDate: "2026-12-18", coveragePeriod: { from: "2000-01-01", to: "2026-12-18" }, selectionMethod: "Test", rosterSourceIds: [], rankingSourceIds: [], knownGaps: [] },
    categories: [{ id: "organization", axis: "display", label: "Organization" }],
    relationshipTypes: [{ id: "leads", label: "leads", inverseLabel: "led by", directed: true, allowedEndpointKinds: [["person", "organization"]] }],
    topics: [{ id: "ai", label: "AI", aliases: [] }],
    sources: [{ id: "src-a", title: "Source A", publisher: "Test", url: "https://example.invalid/a", accessedAt: "2026-12-18T00:00:00Z", sourceType: "test" }],
    entities: [
        { id: "person-a", kind: "person", displayName: "Person A", givenName: "A", review: { status: "verified", confidence: "sourced", sources: ["src-a"], reviewedBy: "tester", reviewedAt: "2026-12-18T01:00:00Z" },
          relationships: [{ id: "rel-a-leads-b", type: "leads", target: "org-b", description: "A leads B.", validFrom: "2020", endState: "ongoing", topics: ["ai"],
                            review: { status: "verified", confidence: "sourced", sources: [{ source: "src-a", locator: "p. 2" }], reviewedBy: "tester", reviewedAt: "2026-12-18T01:00:00Z" } }] },
        { id: "org-b", kind: "organization", displayName: "Org B", organizationType: "company", review: { status: "verified", confidence: "sourced", sources: ["src-a"], reviewedBy: "tester", reviewedAt: "2026-12-18T01:00:00Z" },
          categories: [{ category: "organization", basis: "Entity kind." }] },
        { id: "person-c", kind: "person", displayName: "Person C", review: { status: "draft", confidence: "guess" } }
    ],
    events: []
});

describe("record compiler", () => {
    it("publishes verified, sourced claims and keeps drafts private", () => {
        const raw = compileRecords(bundle(), { now: "2026-12-18T02:00:00Z" });
        validateSnapshot(raw);
        const published = publishedSnapshot(raw);
        expect(published.entities.map((item) => item.id).sort()).toEqual(["org-b", "person-a"]);
        expect(published.relationships).toHaveLength(1);
        expect(published.topicJunctions).toHaveLength(1);
        expect(published.evidence.find((item) => item.revisionId.startsWith("rev:relationship:rel-a-leads-b"))?.locator).toBe("p. 2");
        expect(published.manifest.preview).toBeUndefined();
    });

    it("includes drafts with a placeholder source only in preview mode", () => {
        const preview = publishedSnapshot(compileRecords(bundle(), { includeDrafts: true }));
        expect(preview.manifest.preview).toBe(true);
        expect(preview.entities.map((item) => item.id)).toContain("person-c");
        expect(preview.sources.some((item) => item.id === "src-unsourced-draft")).toBe(true);
    });

    it("keeps retracted claims out even in preview", () => {
        const records = bundle();
        records.entities[2].review = { status: "retracted" };
        expect(publishedSnapshot(compileRecords(records, { includeDrafts: true })).entities.map((item) => item.id)).not.toContain("person-c");
    });

    it.each([
        ["an unknown source", (records: RecordBundle) => { records.entities[0].review.sources = ["src-missing"]; }],
        ["a verified claim without a source", (records: RecordBundle) => { records.entities[0].review.sources = []; }],
        ["a verified claim without a reviewer", (records: RecordBundle) => { delete records.entities[0].review.reviewedBy; }]
    ])("rejects %s", (_, mutate) => { const records = bundle(); mutate(records); expect(() => compileRecords(records)).toThrow(RecordError); });
});

describe("auto-approval flag", () => {
    it("marks the manifest when any published claim was auto-approved", () => {
        const records = bundle();
        records.entities[1].review.reviewedBy = "auto-approve (testing)";
        expect(compileRecords(records).manifest.autoApproved).toBe(true);
        expect(compileRecords(bundle()).manifest.autoApproved).toBeUndefined();
    });
});
