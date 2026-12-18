/**
 * Deterministic fictional datasets for scale testing. Names are generated ("Person 0042"), never real.
 * Shape loosely follows the real data: most people connect through organizations, a few hubs have many links.
 */
import type { Evidence, EventParticipant, Interaction, Relationship, Revision, Snapshot } from "../domain/types";
import { demoSnapshot } from "./demo";

export interface SyntheticOptions { people: number; organizations?: number; relationshipsPerPerson?: number; meetings?: number; seed?: number }

function random(seed: number) {
    let state = seed >>> 0;
    return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
}

export function syntheticSnapshot({ people, organizations = Math.ceil(people / 3), relationshipsPerPerson = 4, meetings = people * 2, seed = 7 }: SyntheticOptions): Snapshot {
    const rand = random(seed);
    const pick = <T>(items: T[]) => items[Math.floor(rand() * items.length)];
    // Preferential attachment: some people and organizations become hubs, like real power networks.
    const weighted = (count: number) => { const bag: number[] = []; return () => { const index = bag.length && rand() < 0.6 ? pick(bag) : Math.floor(rand() * count); bag.push(index); return index; }; };
    const pad = (value: number) => String(value).padStart(4, "0");
    const categories = ["executive", "governor", "senator", "billionaire"];
    const entities = [
        ...Array.from({ length: people }, (_, index) => ({ id: `p${index}`, kind: "person" as const, displayName: `Person ${pad(index)}`, aliases: [] })),
        ...Array.from({ length: organizations }, (_, index) => ({ id: `o${index}`, kind: "organization" as const, displayName: `Organization ${pad(index)}`, aliases: [] }))
    ];
    const personHub = weighted(people), orgHub = weighted(organizations);
    const relationships: Relationship[] = [];
    for (let index = 0; index < people; index++) {
        for (let count = 0; count < relationshipsPerPerson; count++) {
            let target = rand() < 0.2 ? `p${personHub()}` : `o${orgHub()}`;
            if (target === `p${index}`) target = `o${orgHub()}`;
            const toPerson = target.startsWith("p");
            const year = 1990 + Math.floor(rand() * 36);
            relationships.push({ id: `r${relationships.length}`, typeId: toPerson ? "advises" : pick(["owns", "leads"]), sourceEntityId: `p${index}`, targetEntityId: target,
                description: "Synthetic relationship.", validFrom: String(year), ...(rand() < 0.5 ? { validTo: String(year + 1 + Math.floor(rand() * 8)), endState: "ended" as const } : { endState: "ongoing" as const }) });
        }
    }
    const events = Array.from({ length: meetings }, (_, index) => ({ id: `e${index}`, type: "meeting", title: `Meeting ${index}`, description: "Synthetic meeting.", start: `20${10 + Math.floor(rand() * 16)}-0${1 + Math.floor(rand() * 9)}-1${Math.floor(rand() * 9)}` }));
    const eventParticipants: EventParticipant[] = []; const interactions: Interaction[] = [];
    for (const event of events) {
        const a = personHub(); let b = personHub(); if (a === b) b = (b + 1) % people;
        eventParticipants.push({ id: `${event.id}:a`, eventId: event.id, entityId: `p${a}`, role: "participant" }, { id: `${event.id}:b`, eventId: event.id, entityId: `p${b}`, role: "participant" });
        interactions.push({ id: `i${event.id}`, eventId: event.id, type: "meeting", sourceEntityId: `p${a}`, targetEntityId: `p${b}`, directed: false, description: "Synthetic meeting." });
    }
    const entityCategories = entities.map((entity, index) => ({ id: `c${index}`, entityId: entity.id, categoryId: entity.kind === "organization" ? "organization" : pick(categories), basis: "Synthetic." }));
    const recordedAt = "2026-01-01T00:00:00Z";
    const revisions: Revision[] = []; const evidence: Evidence[] = [];
    const add = (recordKind: Revision["recordKind"], recordId: string, payload: unknown) => {
        const id = `rev:${recordKind}:${recordId}`;
        revisions.push({ id, recordKind, recordId, recordedAt, sequence: 1, status: "verified", verifiedAt: recordedAt, payload });
        evidence.push({ id: `ev:${id}`, revisionId: id, fieldPath: "/", sourceId: "synthetic", supportType: "supports", explanation: "Synthetic." });
    };
    for (const item of entities) add("entity", item.id, item);
    for (const item of entityCategories) add("entityCategory", item.id, item);
    for (const item of relationships) add("relationship", item.id, item);
    for (const item of events) add("event", item.id, item);
    for (const item of eventParticipants) add("eventParticipant", item.id, item);
    for (const item of interactions) add("interaction", item.id, item);
    return {
        manifest: { ...demoSnapshot.manifest, selectionMethod: "Synthetic scale-test data." },
        entities, people: [], organizations: [], categories: [...demoSnapshot.categories, { id: "governor", axis: "display", label: "Governor" }, { id: "senator", axis: "display", label: "U.S. senator" }],
        entityCategories, facts: [], relationshipTypes: demoSnapshot.relationshipTypes.map((type) => type.id === "advises" ? type : { ...type, allowedEndpointKinds: [["person", "organization"], ["organization", "organization"]] }),
        relationships, events, eventParticipants, interactions, relationshipEvents: [], statements: [], topics: demoSnapshot.topics, topicJunctions: [],
        sources: [{ id: "synthetic", title: "Synthetic data", publisher: "Power Atlas", url: "https://example.invalid/synthetic", accessedAt: recordedAt, sourceType: "fixture" }],
        revisions, evidence
    };
}
