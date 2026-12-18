import { describe, expect, it } from "vitest";
import { demoSnapshot } from "../src/data/demo";
import { resolveApprovedRevisions, validateSnapshot, ValidationError } from "../src/domain/validation";
import { overlaps } from "../src/domain/dates";
import { projectGraph } from "../src/domain/graph";
import type { Revision } from "../src/domain/types";

describe("publication validation and revision resolution", () => {
    it("accepts the isolated fixture", () => expect(() => validateSnapshot(demoSnapshot)).not.toThrow());
    it.each([
        ["duplicate ID", (snapshot: typeof demoSnapshot) => snapshot.relationships.push({ ...snapshot.relationships[0] })],
        ["invalid reference", (snapshot: typeof demoSnapshot) => { snapshot.relationships[0].sourceEntityId = "missing"; }],
        ["contradictory interval", (snapshot: typeof demoSnapshot) => { snapshot.relationships[0].validFrom = "2025-01-01"; snapshot.relationships[0].validTo = "2024-01-01"; }],
        ["malformed relationship date", (snapshot: typeof demoSnapshot) => { snapshot.relationships[0].validFrom = "2024-13"; }],
        ["unknown relationship type", (snapshot: typeof demoSnapshot) => { snapshot.relationships[0].typeId = "befriends"; }],
        ["disallowed endpoint kinds", (snapshot: typeof demoSnapshot) => { snapshot.relationships.find((item) => item.id === "rel-owns")!.sourceEntityId = "agency-d"; }],
        ["ended role marked ongoing", (snapshot: typeof demoSnapshot) => { snapshot.relationships[0].endState = "ongoing"; }],
        ["unknown topic", (snapshot: typeof demoSnapshot) => { snapshot.topicJunctions[0].topicId = "missing"; }],
        ["statement superseding nothing", (snapshot: typeof demoSnapshot) => { snapshot.statements[1].supersedesStatementId = "missing"; }]
    ])("rejects %s", (_, mutate) => { const snapshot = structuredClone(demoSnapshot); mutate(snapshot); expect(() => validateSnapshot(snapshot)).toThrow(ValidationError); });

    it("excludes unsupported, pending, and retracted current revisions while preserving history", () => {
        const revisions: Revision[] = [
            { id: "r1", recordKind: "relationship", recordId: "x", recordedAt: "2024-03-06T00:00:00Z", sequence: 1, status: "pending", payload: { id: "x" } },
            { id: "r2", recordKind: "relationship", recordId: "y", recordedAt: "2024-03-08T00:00:00Z", sequence: 1, status: "verified", payload: { id: "y" } },
            { id: "r3", recordKind: "relationship", recordId: "y", recordedAt: "2024-04-01T00:00:00Z", sequence: 1, status: "retracted", payload: { id: "y" } },
            { id: "r4", recordKind: "relationship", recordId: "z", recordedAt: "2024-03-08T00:00:00Z", sequence: 1, status: "verified", payload: { id: "z" } }
        ];
        const evidence = [{ id: "e2", revisionId: "r2", fieldPath: "/", sourceId: "s", supportType: "supports" as const, explanation: "fixture" }];
        expect(resolveApprovedRevisions(revisions, evidence)).toEqual([]);
        expect(resolveApprovedRevisions(revisions, evidence, "2024-03-31T23:59:59Z").map((item) => item.id)).toEqual(["r2"]);
    });

    it("separates valid time from the January/March knowledge cutoff", () => {
        const meetingRevision: Revision = { id: "meeting-rev", recordKind: "event", recordId: "jan-meeting", recordedAt: "2024-03-06T00:00:00Z", sequence: 1, status: "verified", verifiedAt: "2024-03-08T00:00:00Z", payload: { id: "jan-meeting", start: "2024-01-10" } };
        const evidence = [{ id: "meeting-evidence", revisionId: "meeting-rev", fieldPath: "/", sourceId: "s", supportType: "supports" as const, explanation: "fixture" }];
        expect(overlaps("2024-01-10", undefined, "2024-01-01", "2024-01-31")).toBe(true);
        expect(resolveApprovedRevisions([meetingRevision], evidence, "2024-02-01T00:00:00Z")).toHaveLength(0);
        expect(resolveApprovedRevisions([meetingRevision], evidence, "2024-03-09T00:00:00Z")).toHaveLength(1);
    });

    it("treats only documented ongoing roles as continuing past their start", () => {
        expect(overlaps("2023", undefined, "2024-06-01", "2024-06-30", true)).toBe(true);
        expect(overlaps("2023", undefined, "2024-06-01", "2024-06-30", false)).toBe(false);
        const ongoing = demoSnapshot.relationships.find((item) => item.id === "rel-owns")!;
        expect(ongoing.validTo).toBeUndefined();
        const window = { includeOrganizations: true, categoryIds: [], contributionTypes: ["owns"], topicIds: [], hideIsolated: false, dateFrom: "2024-06-01", dateTo: "2024-06-30" };
        expect(projectGraph(demoSnapshot, window).edges).toHaveLength(1);
        const unknown = structuredClone(demoSnapshot);
        unknown.relationships.find((item) => item.id === "rel-owns")!.endState = "unknown";
        expect(projectGraph(unknown, window).edges).toHaveLength(0);
    });
});
