import type { Revision, Snapshot } from "../domain/types";

const recordedAt = "2026-12-18T20:00:00Z";
const entities = [
    { id: "person-a", kind: "person" as const, displayName: "Avery North", aliases: ["A. North"] },
    { id: "person-b", kind: "person" as const, displayName: "Blake Rivera", aliases: ["B. Rivera"] },
    { id: "person-e", kind: "person" as const, displayName: "Emery Chen", aliases: [] },
    { id: "company-c", kind: "organization" as const, displayName: "Cinder Labs", aliases: ["Cinder"] },
    { id: "agency-d", kind: "organization" as const, displayName: "Department Delta", aliases: ["Delta"] }
];
const relationships = [
    { id: "rel-adviser", typeId: "advises", sourceEntityId: "person-a", targetEntityId: "person-b", roleTitle: "Strategic adviser", description: "Avery serves as an adviser to Blake.", validFrom: "2024-01", validTo: "2024-12", endState: "ended" as const },
    { id: "rel-owns", typeId: "owns", sourceEntityId: "person-a", targetEntityId: "company-c", description: "Avery owns Cinder Labs.", validFrom: "2023", endState: "ongoing" as const },
    { id: "rel-contract", typeId: "contracts", sourceEntityId: "agency-d", targetEntityId: "company-c", description: "Department Delta awarded a contract to Cinder Labs.", validFrom: "2024-03-01", validTo: "2025-02-28", endState: "ended" as const },
    { id: "rel-leads", typeId: "leads", sourceEntityId: "person-b", targetEntityId: "agency-d", roleTitle: "Director", description: "Blake leads Department Delta.", validFrom: "2024-01-20", validTo: "2025-01-20", endState: "ended" as const }
];
const events = [1, 2, 3].map((number) => ({ id: `meeting-${number}`, type: "meeting", title: `Documented meeting ${number}`, description: "A documented fictional meeting for acceptance testing.", start: `2024-0${number}-10` }));
const interactions = events.map((event, index) => ({ id: `interaction-${index + 1}`, eventId: event.id, type: "meeting", sourceEntityId: "person-a", targetEntityId: "person-b", directed: false, description: "Avery and Blake met." }));
const participants = events.flatMap((event) => [
    { id: `${event.id}:person-a:attendee`, eventId: event.id, entityId: "person-a", role: "attendee" },
    { id: `${event.id}:person-b:attendee`, eventId: event.id, entityId: "person-b", role: "attendee" }
]);
const revisionFor = (recordKind: Revision["recordKind"], record: { id?: string; entityId?: string }): Revision => {
    const recordId = record.id ?? record.entityId!;
    return { id: `rev:${recordKind}:${recordId}`, recordKind, recordId, recordedAt, sequence: 1, status: "verified", verifiedAt: recordedAt, payload: record };
};
const sources = [{ id: "fictional-source", title: "Fictional acceptance-test source", publisher: "Power Atlas Demo", url: "https://example.invalid/fictional-source", accessedAt: recordedAt, sourceType: "fixture" }];

/** Every claim record gets one verified revision and one supporting citation, mirroring the real review workflow. */
function withRevisions(snapshot: Omit<Snapshot, "revisions" | "evidence">): Snapshot {
    const collections: [Revision["recordKind"], { id?: string; entityId?: string }[]][] = [
        ["entity", snapshot.entities], ["person", snapshot.people], ["organization", snapshot.organizations], ["entityCategory", snapshot.entityCategories], ["fact", snapshot.facts],
        ["relationship", snapshot.relationships], ["event", snapshot.events], ["eventParticipant", snapshot.eventParticipants], ["interaction", snapshot.interactions],
        ["statement", snapshot.statements], ["topicJunction", snapshot.topicJunctions]
    ];
    const revisions = collections.flatMap(([kind, records]) => records.map((record) => revisionFor(kind, record)));
    const evidence = revisions.map((revision) => ({ id: `evidence:${revision.id}`, revisionId: revision.id, fieldPath: "/", sourceId: "fictional-source", supportType: "supports" as const, locator: "Fixture record", explanation: "Fictional evidence used only to exercise the prototype; not a real-world claim." }));
    return { ...snapshot, revisions, evidence };
}

export const demoSnapshot: Snapshot = withRevisions({
    manifest: { schemaVersion: "1.0.0", snapshotDate: "2026-12-18", builtAt: recordedAt, coveragePeriod: { from: "2024-01-01", to: "2025-02-28" }, selectionMethod: "Fictional acceptance-test dataset only; real-data collection awaits human review.", rosterSourceIds: [], rankingSourceIds: [], approvedRecordCounts: { people: 0, organizations: 0, events: 0, relationships: 0, citations: 0 }, knownGaps: ["No human-reviewed real records are included.", "Phase 1 roster and wealth-ranking selections are pending human review."] },
    entities, people: [
        { entityId: "person-a", givenName: "Avery", familyName: "North", birthDate: "1978-05-14" },
        { entityId: "person-b", givenName: "Blake", familyName: "Rivera", birthDate: "1982-09" },
        { entityId: "person-e", givenName: "Emery", familyName: "Chen" }
    ], organizations: [{ entityId: "company-c", organizationType: "company" }, { entityId: "agency-d", organizationType: "government agency" }],
    categories: [
        { id: "executive", axis: "display", label: "Executive leadership" }, { id: "staff", axis: "display", label: "White House staff" }, { id: "cabinet", axis: "display", label: "Cabinet" }, { id: "billionaire", axis: "display", label: "Technology billionaire" }, { id: "organization", axis: "display", label: "Organization" },
        { id: "positional", axis: "power", label: "Positional" }, { id: "financial", axis: "power", label: "Financial" }
    ],
    entityCategories: [
        { id: "cat-a", entityId: "person-a", categoryId: "billionaire", basis: "Fictional fixture classification." }, { id: "cat-a-power", entityId: "person-a", categoryId: "financial", basis: "Fictional fixture classification." },
        { id: "cat-b", entityId: "person-b", categoryId: "cabinet", basis: "Fictional fixture classification." }, { id: "cat-b-power", entityId: "person-b", categoryId: "positional", basis: "Fictional fixture classification." },
        { id: "cat-e", entityId: "person-e", categoryId: "staff", basis: "Fictional fixture classification." }, { id: "cat-c", entityId: "company-c", categoryId: "organization", basis: "Entity kind." }, { id: "cat-d", entityId: "agency-d", categoryId: "organization", basis: "Entity kind." }
    ],
    facts: [{ id: "fact-a-bio", entityId: "person-a", field: "biography", value: "Fictional technology founder used to demonstrate sourced profiles." }],
    relationshipTypes: [
        { id: "advises", label: "advises", inverseLabel: "advised by", directed: true, allowedEndpointKinds: [["person", "person"]] },
        { id: "owns", label: "owns", inverseLabel: "owned by", directed: true, allowedEndpointKinds: [["person", "organization"]] },
        { id: "contracts", label: "awarded contract to", inverseLabel: "received contract from", directed: true, allowedEndpointKinds: [["organization", "organization"]] },
        { id: "leads", label: "leads", inverseLabel: "led by", directed: true, allowedEndpointKinds: [["person", "organization"]] }
    ], relationships, events, eventParticipants: participants, interactions, relationshipEvents: [],
    statements: [
        { id: "statement-old", speakerEntityId: "person-a", issuedOn: "2024-01-10", summary: "Expressed an early fictional position on AI.", quote: "We should move carefully.", kind: "position", eventId: "meeting-1" },
        { id: "statement-new", speakerEntityId: "person-a", issuedOn: "2024-03-10", summary: "Explicitly updated the earlier fictional position.", quote: "We should move decisively.", kind: "position", eventId: "meeting-3", supersedesStatementId: "statement-old" }
    ],
    topics: [{ id: "ai", label: "Artificial intelligence", aliases: ["AI"] }, { id: "spending", label: "Government spending", aliases: ["budget"] }],
    topicJunctions: [
        { id: "st-old:ai", statementId: "statement-old", topicId: "ai" }, { id: "st-new:ai", statementId: "statement-new", topicId: "ai" }, { id: "event-1:ai", eventId: "meeting-1", topicId: "ai" }, { id: "event-3:ai", eventId: "meeting-3", topicId: "ai" }
    ], sources
});
