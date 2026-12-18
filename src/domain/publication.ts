import type { RecordKind, Revision, Snapshot } from "./types";
import { resolveApprovedRevisions } from "./validation";

/** Snapshot collections whose records are claims and must carry an approved, supported revision. */
const governed = [
    ["entities", "entity"],
    ["people", "person"],
    ["organizations", "organization"],
    ["entityCategories", "entityCategory"],
    ["facts", "fact"],
    ["relationships", "relationship"],
    ["events", "event"],
    ["eventParticipants", "eventParticipant"],
    ["interactions", "interaction"],
    ["statements", "statement"],
    ["topicJunctions", "topicJunction"]
] as const satisfies readonly (readonly [keyof Snapshot, RecordKind])[];

/**
 * Builds the public view of a maintainer snapshot.
 *
 * For every governed record the current revision (latest by `recordedAt`, then `sequence`, optionally
 * limited to a knowledge cutoff) must be `verified` and have supporting evidence. The published record is
 * that revision's payload, so corrections take effect without editing approved data in place, and a later
 * `retracted`/`disputed` decision removes the record rather than falling back to an older approval.
 * Records that point at something no longer published are dropped, and only evidence for the published
 * revisions is kept.
 */
export function publishedSnapshot(snapshot: Snapshot, cutoff?: string): Snapshot {
    const approved = resolveApprovedRevisions(snapshot.revisions, snapshot.evidence, cutoff);
    const byKind = new Map<RecordKind, Revision[]>();
    for (const revision of approved) { const list = byKind.get(revision.recordKind); if (list) list.push(revision); else byKind.set(revision.recordKind, [revision]); }
    const payloads = <T>(kind: RecordKind) => (byKind.get(kind) ?? []).sort((a, b) => a.recordId.localeCompare(b.recordId)).map((revision) => revision.payload as T);

    const result: Snapshot = { ...snapshot };
    for (const [collection, kind] of governed) (result as unknown as Record<string, unknown[]>)[collection] = payloads(kind);

    // Referential cascade: never publish a record whose endpoints were not themselves published.
    const entityIds = new Set(result.entities.map((item) => item.id));
    const entityKinds = new Map(result.entities.map((item) => [item.id, item.kind]));
    result.people = result.people.filter((item) => entityKinds.get(item.entityId) === "person");
    result.organizations = result.organizations.filter((item) => entityKinds.get(item.entityId) === "organization");
    result.entityCategories = result.entityCategories.filter((item) => entityIds.has(item.entityId));
    result.facts = result.facts.filter((item) => entityIds.has(item.entityId));
    result.relationships = result.relationships.filter((item) => entityIds.has(item.sourceEntityId) && entityIds.has(item.targetEntityId));
    const eventIds = new Set(result.events.map((item) => item.id));
    result.eventParticipants = result.eventParticipants.filter((item) => eventIds.has(item.eventId) && entityIds.has(item.entityId));
    const participants = new Set(result.eventParticipants.map((item) => `${item.eventId}:${item.entityId}`));
    result.interactions = result.interactions.filter((item) => participants.has(`${item.eventId}:${item.sourceEntityId}`) && participants.has(`${item.eventId}:${item.targetEntityId}`));
    result.statements = result.statements.filter((item) => entityIds.has(item.speakerEntityId) && (!item.eventId || eventIds.has(item.eventId)) && (!item.targetEntityId || entityIds.has(item.targetEntityId)));
    const relationshipIds = new Set(result.relationships.map((item) => item.id));
    const statementIds = new Set(result.statements.map((item) => item.id));
    result.relationshipEvents = snapshot.relationshipEvents.filter((item) => relationshipIds.has(item.relationshipId) && eventIds.has(item.eventId));
    result.topicJunctions = result.topicJunctions.filter((item) => (!item.statementId || statementIds.has(item.statementId)) && (!item.eventId || eventIds.has(item.eventId)) && (!item.relationshipId || relationshipIds.has(item.relationshipId)));

    // Only the revisions and evidence behind what is actually published.
    const published = new Set<string>();
    const keep = (kind: RecordKind, ids: Iterable<string>) => { for (const id of ids) published.add(`${kind}:${id}`); };
    keep("entity", entityIds); keep("person", result.people.map((item) => item.entityId)); keep("organization", result.organizations.map((item) => item.entityId));
    keep("entityCategory", result.entityCategories.map((item) => item.id)); keep("fact", result.facts.map((item) => item.id)); keep("relationship", relationshipIds);
    keep("event", eventIds); keep("eventParticipant", result.eventParticipants.map((item) => item.id)); keep("interaction", result.interactions.map((item) => item.id));
    keep("statement", statementIds); keep("topicJunction", result.topicJunctions.map((item) => item.id));
    result.revisions = approved.filter((revision) => published.has(`${revision.recordKind}:${revision.recordId}`));
    const revisionIds = new Set(result.revisions.map((item) => item.id));
    result.evidence = snapshot.evidence.filter((item) => revisionIds.has(item.revisionId));
    const sourceIds = new Set(result.evidence.map((item) => item.sourceId));
    result.sources = snapshot.sources.filter((item) => sourceIds.has(item.id));
    return result;
}

/** Counts that `manifest.json` must report for a published snapshot. */
export function approvedRecordCounts(snapshot: Snapshot): Record<string, number> {
    return { people: snapshot.people.length, organizations: snapshot.organizations.length, events: snapshot.events.length, relationships: snapshot.relationships.length, citations: snapshot.evidence.length };
}
