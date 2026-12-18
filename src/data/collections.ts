import type { Snapshot } from "../domain/types";

/** Maps each snapshot collection to its UTF-8 JSON file in `public/data/`. */
export const collectionFiles = {
    entities: "entities.json",
    people: "people.json",
    organizations: "organizations.json",
    categories: "categories.json",
    entityCategories: "entity-categories.json",
    facts: "facts.json",
    relationshipTypes: "relationship-types.json",
    relationships: "relationships.json",
    events: "events.json",
    eventParticipants: "event-participants.json",
    interactions: "interactions.json",
    relationshipEvents: "relationship-events.json",
    statements: "statements.json",
    topics: "topics.json",
    topicJunctions: "topic-junctions.json",
    sources: "sources.json",
    revisions: "revisions.json",
    evidence: "evidence.json"
} as const satisfies Record<Exclude<keyof Snapshot, "manifest">, string>;

export const manifestFile = "manifest.json";

/** Assembles a snapshot from a file reader (fetch in the browser, fs in scripts). */
export async function readSnapshot(read: (file: string) => Promise<unknown>): Promise<Snapshot> {
    const entries = await Promise.all(Object.entries(collectionFiles).map(async ([key, file]) => {
        const value = await read(file);
        if (!Array.isArray(value)) throw new Error(`${file} must contain a JSON array.`);
        return [key, value] as const;
    }));
    const manifest = await read(manifestFile);
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error(`${manifestFile} must contain a JSON object.`);
    return { manifest, ...Object.fromEntries(entries) } as Snapshot;
}
