import type { Evidence, Revision, Snapshot } from "./types";
import { dateBounds, isPartialDate } from "./dates";

export class ValidationError extends Error {
    constructor(public readonly issues: string[]) { super(issues.join("\n")); }
}

/**
 * Returns the current revision of each record when it is verified and supported by evidence.
 * Pending revisions are proposals, not decisions: they never replace the current decision until reviewed.
 */
export function resolveApprovedRevisions(revisions: Revision[], evidence: Evidence[], cutoff?: string): Revision[] {
    const eligible = revisions.filter((revision) => revision.status !== "pending" && (!cutoff || revision.recordedAt <= cutoff));
    const supported = new Set(evidence.filter((item) => item.supportType === "supports").map((item) => item.revisionId));
    const latest = new Map<string, Revision>();
    for (const revision of eligible) {
        const key = `${revision.recordKind}:${revision.recordId}`;
        const existing = latest.get(key);
        if (!existing || revision.recordedAt > existing.recordedAt || (revision.recordedAt === existing.recordedAt && revision.sequence > existing.sequence)) latest.set(key, revision);
    }
    return [...latest.values()].filter((revision) => revision.status === "verified" && supported.has(revision.id));
}

export function validateSnapshot(snapshot: Snapshot): void {
    const issues: string[] = [];
    const unique = <T extends { id: string }>(name: string, records: T[]) => {
        const seen = new Set<string>();
        for (const record of records) { if (seen.has(record.id)) issues.push(`Duplicate ${name} ID: ${record.id}`); seen.add(record.id); }
    };
    unique("entity", snapshot.entities); unique("category", snapshot.categories); unique("entity category", snapshot.entityCategories); unique("fact", snapshot.facts);
    unique("relationship type", snapshot.relationshipTypes); unique("relationship", snapshot.relationships); unique("event", snapshot.events); unique("participant", snapshot.eventParticipants);
    unique("interaction", snapshot.interactions); unique("statement", snapshot.statements); unique("topic", snapshot.topics); unique("topic link", snapshot.topicJunctions);
    unique("source", snapshot.sources); unique("revision", snapshot.revisions); unique("evidence", snapshot.evidence);

    const entities = new Map(snapshot.entities.map((item) => [item.id, item]));
    const entityRefs: [string, string][] = [
        ...snapshot.people.map((item) => [`person ${item.entityId}`, item.entityId] as [string, string]),
        ...snapshot.organizations.map((item) => [`organization ${item.entityId}`, item.entityId] as [string, string]),
        ...snapshot.entityCategories.map((item) => [`entity category ${item.id}`, item.entityId] as [string, string]),
        ...snapshot.facts.map((item) => [`fact ${item.id}`, item.entityId] as [string, string]),
        ...snapshot.relationships.flatMap((item) => [[`relationship ${item.id}`, item.sourceEntityId], [`relationship ${item.id}`, item.targetEntityId]] as [string, string][]),
        ...snapshot.interactions.flatMap((item) => [[`interaction ${item.id}`, item.sourceEntityId], [`interaction ${item.id}`, item.targetEntityId]] as [string, string][]),
        ...snapshot.eventParticipants.map((item) => [`participant ${item.id}`, item.entityId] as [string, string]),
        ...snapshot.statements.flatMap((item) => [[`statement ${item.id}`, item.speakerEntityId], ...(item.targetEntityId ? [[`statement ${item.id}`, item.targetEntityId]] : [])] as [string, string][])
    ];
    for (const [label, id] of entityRefs) if (!entities.has(id)) issues.push(`Invalid entity reference in ${label}: ${id}`);
    for (const person of snapshot.people) if (entities.get(person.entityId) && entities.get(person.entityId)!.kind !== "person") issues.push(`Person record for non-person entity: ${person.entityId}`);
    for (const organization of snapshot.organizations) if (entities.get(organization.entityId) && entities.get(organization.entityId)!.kind !== "organization") issues.push(`Organization record for non-organization entity: ${organization.entityId}`);

    const categoryIds = new Set(snapshot.categories.map((item) => item.id));
    for (const item of snapshot.entityCategories) if (!categoryIds.has(item.categoryId)) issues.push(`Invalid category reference in ${item.id}: ${item.categoryId}`);

    const relationshipTypes = new Map(snapshot.relationshipTypes.map((item) => [item.id, item]));
    for (const relationship of snapshot.relationships) {
        if (relationship.sourceEntityId === relationship.targetEntityId) issues.push(`Self-link: ${relationship.id}`);
        const type = relationshipTypes.get(relationship.typeId);
        const source = entities.get(relationship.sourceEntityId), target = entities.get(relationship.targetEntityId);
        if (!type) issues.push(`Unknown relationship type in ${relationship.id}: ${relationship.typeId}`);
        else if (source && target && !type.allowedEndpointKinds.some(([from, to]) => from === source.kind && to === target.kind)) issues.push(`Relationship ${relationship.id} (${relationship.typeId}) cannot connect ${source.kind} → ${target.kind}`);
        checkInterval(issues, `relationship ${relationship.id}`, relationship.validFrom, relationship.validTo);
        if (relationship.validTo && relationship.endState === "ongoing") issues.push(`Relationship ${relationship.id} has an end date but is marked ongoing`);
    }
    for (const item of snapshot.entityCategories) checkInterval(issues, `entity category ${item.id}`, item.validFrom, item.validTo);
    for (const item of snapshot.facts) { checkInterval(issues, `fact ${item.id}`, item.validFrom, item.validTo); if (item.asOf && !isPartialDate(item.asOf)) issues.push(`Invalid partial date in fact ${item.id}: ${item.asOf}`); }
    for (const person of snapshot.people) if (person.birthDate && !isPartialDate(person.birthDate)) issues.push(`Invalid birth date for ${person.entityId}: ${person.birthDate}`);
    for (const statement of snapshot.statements) if (statement.issuedOn && !isPartialDate(statement.issuedOn)) issues.push(`Invalid partial date in statement ${statement.id}: ${statement.issuedOn}`);

    const events = new Set(snapshot.events.map((item) => item.id));
    for (const event of snapshot.events) checkInterval(issues, `event ${event.id}`, event.start, event.end);
    for (const participant of snapshot.eventParticipants) if (!events.has(participant.eventId)) issues.push(`Invalid event reference in participant ${participant.id}: ${participant.eventId}`);
    const participantKeys = new Set(snapshot.eventParticipants.map((item) => `${item.eventId}:${item.entityId}`));
    for (const interaction of snapshot.interactions) {
        if (!events.has(interaction.eventId)) issues.push(`Invalid event reference: ${interaction.id}`);
        if (interaction.sourceEntityId === interaction.targetEntityId) issues.push(`Self-link: ${interaction.id}`);
        if (!participantKeys.has(`${interaction.eventId}:${interaction.sourceEntityId}`) || !participantKeys.has(`${interaction.eventId}:${interaction.targetEntityId}`)) issues.push(`Interaction endpoints must participate: ${interaction.id}`);
    }

    const statementIds = new Set(snapshot.statements.map((item) => item.id));
    for (const statement of snapshot.statements) {
        if (statement.eventId && !events.has(statement.eventId)) issues.push(`Invalid event reference in statement ${statement.id}: ${statement.eventId}`);
        if (statement.supersedesStatementId && !statementIds.has(statement.supersedesStatementId)) issues.push(`Statement ${statement.id} supersedes unknown statement ${statement.supersedesStatementId}`);
    }
    const topicIds = new Set(snapshot.topics.map((item) => item.id));
    const relationshipIds = new Set(snapshot.relationships.map((item) => item.id));
    for (const junction of snapshot.topicJunctions) {
        if (!topicIds.has(junction.topicId)) issues.push(`Invalid topic reference in ${junction.id}: ${junction.topicId}`);
        const targets = [junction.statementId, junction.eventId, junction.relationshipId].filter(Boolean).length;
        if (targets !== 1) issues.push(`Topic link ${junction.id} must point at exactly one statement, event, or relationship`);
        if (junction.statementId && !statementIds.has(junction.statementId)) issues.push(`Invalid statement reference in ${junction.id}`);
        if (junction.eventId && !events.has(junction.eventId)) issues.push(`Invalid event reference in ${junction.id}`);
        if (junction.relationshipId && !relationshipIds.has(junction.relationshipId)) issues.push(`Invalid relationship reference in ${junction.id}`);
    }
    for (const link of snapshot.relationshipEvents) if (!relationshipIds.has(link.relationshipId) || !events.has(link.eventId)) issues.push(`Invalid relationship-event link: ${link.id}`);

    const sourceIds = new Set(snapshot.sources.map((item) => item.id));
    const revisionIds = new Set(snapshot.revisions.map((item) => item.id));
    for (const item of snapshot.evidence) { if (!sourceIds.has(item.sourceId)) issues.push(`Invalid source reference: ${item.id}`); if (!revisionIds.has(item.revisionId)) issues.push(`Invalid revision reference: ${item.id}`); }
    for (const revision of snapshot.revisions) if (revision.status === "verified" && !revision.verifiedAt) issues.push(`Verified revision ${revision.id} has no verifiedAt timestamp`);
    if (issues.length) throw new ValidationError(issues);
}

function checkInterval(issues: string[], label: string, from?: string, to?: string) {
    if (from && !isPartialDate(from)) issues.push(`Invalid partial date in ${label}: ${from}`);
    if (to && !isPartialDate(to)) issues.push(`Invalid partial date in ${label}: ${to}`);
    if (from && to && isPartialDate(from) && isPartialDate(to) && dateBounds(from)[0] > dateBounds(to)[1]) issues.push(`Contradictory interval in ${label}`);
}
