/**
 * Turns a published snapshot into a compact plain-text briefing for the chat model.
 * Shared by the Cloudflare Worker (hosted mode) and the browser (bring-your-own-key mode),
 * so both answer from exactly the same view of the data.
 */
import type { Snapshot } from "../domain/types";

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const period = (from?: string, to?: string, endState?: string) => {
    if (!from && !to) return "";
    if (to) return ` [${from ?? "?"}–${to}]`;
    return endState === "ongoing" ? ` [${from}–present]` : ` [${from}]`;
};

export function buildChatContext(snapshot: Snapshot): string {
    const names = new Map(snapshot.entities.map((entity) => [entity.id, entity.displayName]));
    const label = (id: string) => `${names.get(id) ?? id} (${id})`;
    const categories = new Map(snapshot.categories.map((item) => [item.id, item.label]));
    const groupsOf = new Map<string, string[]>();
    // Each group carries its basis (e.g. "Convicted in 2021 of…"), which is often the only place such facts live.
    for (const item of snapshot.entityCategories) groupsOf.set(item.entityId, [...(groupsOf.get(item.entityId) ?? []), `${categories.get(item.categoryId) ?? item.categoryId}${item.basis && item.categoryId !== "organization" ? ` (${clip(item.basis, 170)})` : ""}`]);
    const types = new Map(snapshot.relationshipTypes.map((item) => [item.id, item.label]));
    const factsOf = new Map<string, string[]>();
    for (const fact of snapshot.facts) factsOf.set(fact.entityId, [...(factsOf.get(fact.entityId) ?? []), `${fact.field}: ${[fact.value, fact.unit, fact.currency].filter(Boolean).join(" ")}${fact.asOf ? ` (as of ${fact.asOf})` : ""}`]);
    const birth = new Map(snapshot.people.filter((item) => item.birthDate).map((item) => [item.entityId, item.birthDate!]));

    const lines: string[] = [];
    const manifest = snapshot.manifest;
    lines.push(`POWER ATLAS DATASET — snapshot ${manifest.snapshotDate}`);
    lines.push(`Selection: ${manifest.selectionMethod}`);
    if (manifest.autoApproved) lines.push("Status: TEST DATA. Records were approved automatically and have not been reviewed by a person; they may contain errors.");
    if (manifest.preview) lines.push("Status: PRIVATE DRAFT PREVIEW. Records are unreviewed and some are guesses.");
    if (manifest.knownGaps.length) lines.push(`Known gaps: ${manifest.knownGaps.join(" | ")}`);

    lines.push("", "## People (id | name | groups | details)");
    for (const entity of snapshot.entities.filter((item) => item.kind === "person").sort((a, b) => a.displayName.localeCompare(b.displayName))) {
        const details = [birth.has(entity.id) ? `born ${birth.get(entity.id)}` : "", ...(factsOf.get(entity.id) ?? [])].filter(Boolean).join("; ");
        lines.push(`${entity.id} | ${entity.displayName} | ${(groupsOf.get(entity.id) ?? []).filter((group) => !group.startsWith("Organization")).join("; ")}${details ? ` | ${details}` : ""}`);
    }
    lines.push("", "## Organizations (id | name | type | details)");
    const orgType = new Map(snapshot.organizations.map((item) => [item.entityId, item.organizationType]));
    for (const entity of snapshot.entities.filter((item) => item.kind === "organization").sort((a, b) => a.displayName.localeCompare(b.displayName))) {
        const details = (factsOf.get(entity.id) ?? []).join("; ");
        lines.push(`${entity.id} | ${entity.displayName} | ${orgType.get(entity.id) ?? "organization"}${details ? ` | ${details}` : ""}`);
    }
    lines.push("", "## Relationships (record id: source —type→ target [dates] role: description)");
    for (const item of snapshot.relationships) {
        lines.push(`${item.id}: ${label(item.sourceEntityId)} —${types.get(item.typeId) ?? item.typeId}→ ${label(item.targetEntityId)}${period(item.validFrom, item.validTo, item.endState)}${item.roleTitle ? ` role: ${item.roleTitle}` : ""}: ${clip(item.description, 140)}`);
    }
    if (snapshot.events.length) {
        lines.push("", "## Events (id | date | title | participants) and pair interactions");
        for (const event of snapshot.events) {
            const participants = snapshot.eventParticipants.filter((item) => item.eventId === event.id).map((item) => `${names.get(item.entityId) ?? item.entityId} (${item.role})`);
            lines.push(`${event.id} | ${event.start ?? "undated"} | ${event.title} | ${participants.join(", ")}`);
            for (const interaction of snapshot.interactions.filter((item) => item.eventId === event.id)) lines.push(`  ${interaction.id}: ${label(interaction.sourceEntityId)} —${interaction.type}— ${label(interaction.targetEntityId)}: ${clip(interaction.description, 120)}`);
        }
    }
    if (snapshot.statements.length) {
        lines.push("", "## Public statements (id | date | speaker | kind | summary)");
        for (const statement of snapshot.statements) lines.push(`${statement.id} | ${statement.issuedOn ?? "undated"} | ${names.get(statement.speakerEntityId) ?? statement.speakerEntityId} | ${statement.kind}${statement.targetEntityId ? ` → ${names.get(statement.targetEntityId)}` : ""} | ${clip(statement.summary, 160)}`);
    }
    return lines.join("\n");
}
