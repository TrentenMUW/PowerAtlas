import type { Snapshot } from "./types";

export interface SearchResult { entityId: string; label: string; reason: string }

export function searchSnapshot(snapshot: Snapshot, query: string): SearchResult[] {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return snapshot.entities.map((entity) => ({ entityId: entity.id, label: entity.displayName, reason: entity.kind }));
    const results = new Map<string, SearchResult>();
    const add = (entityId: string, reason: string) => { const entity = snapshot.entities.find((item) => item.id === entityId); if (entity && !results.has(entityId)) results.set(entityId, { entityId, label: entity.displayName, reason }); };
    for (const entity of snapshot.entities) if ([entity.displayName, ...entity.aliases].some((value) => value.toLocaleLowerCase().includes(needle))) add(entity.id, "name or alias");
    for (const relationship of snapshot.relationships) if (`${relationship.roleTitle ?? ""} ${relationship.description}`.toLocaleLowerCase().includes(needle)) { add(relationship.sourceEntityId, "role or connection"); add(relationship.targetEntityId, "role or connection"); }
    for (const junction of snapshot.topicJunctions) { const topic = snapshot.topics.find((item) => item.id === junction.topicId); if (!topic || ![topic.label, ...topic.aliases].some((value) => value.toLocaleLowerCase().includes(needle))) continue; if (junction.statementId) { const statement = snapshot.statements.find((item) => item.id === junction.statementId); if (statement) add(statement.speakerEntityId, `topic: ${topic.label}`); } if (junction.eventId) for (const participant of snapshot.eventParticipants.filter((item) => item.eventId === junction.eventId)) add(participant.entityId, `topic: ${topic.label}`); }
    return [...results.values()].sort((a, b) => a.label.localeCompare(b.label));
}
