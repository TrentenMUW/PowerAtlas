/**
 * Maintainer record format (one YAML file per person, organization or event) and its compiler.
 *
 * Every claim carries its own `review` block. The compiler turns those into the revision/evidence model
 * the app already uses, so the publication rules in `domain/publication.ts` decide what goes public.
 */
import type { Category, Entity, EntityCategory, EntityKind, Event, EventParticipant, Evidence, Fact, Interaction, Manifest, Organization, Person, RecordKind, Relationship, RelationshipType, ReviewStatus, Revision, Snapshot, Source, Statement, Topic, TopicJunction } from "../domain/types";

export type DraftStatus = ReviewStatus | "draft";
export type Confidence = "sourced" | "recalled" | "guess";
export interface Citation { source: string; locator?: string; excerpt?: string; explanation?: string }
export interface ReviewHistoryEntry { status: DraftStatus; at: string; by?: string; note?: string }
export interface Review {
    status: DraftStatus;
    /** How the drafter arrived at the claim: read in a cited source, recalled from memory, or guessed. */
    confidence?: Confidence;
    sources?: (string | Citation)[];
    reviewedBy?: string;
    reviewedAt?: string;
    recordedAt?: string;
    note?: string;
    /** Earlier decisions, oldest first. The top-level fields are always the current decision. */
    history?: ReviewHistoryEntry[];
}

export interface CategoryClaim { category: string; basis: string; validFrom?: string; validTo?: string; review?: Review }
export interface FactClaim { id: string; field: string; value: string; unit?: string; currency?: string; asOf?: string; validFrom?: string; validTo?: string; review: Review }
export interface RelationshipClaim { id: string; type: string; target: string; roleTitle?: string; description: string; validFrom?: string; validTo?: string; endState?: Relationship["endState"]; topics?: string[]; review: Review }
export interface StatementClaim { id: string; issuedOn?: string; summary: string; quote?: string; kind: Statement["kind"]; event?: string; target?: string; supersedes?: string; topics?: string[]; review: Review }
export interface EntityFile {
    id: string; kind: EntityKind; displayName: string; aliases?: string[];
    givenName?: string; middleName?: string; familyName?: string; birthDate?: string;
    organizationType?: string; foundedOn?: string; dissolvedOn?: string; website?: string;
    review: Review;
    categories?: CategoryClaim[]; facts?: FactClaim[]; relationships?: RelationshipClaim[]; statements?: StatementClaim[];
}
export interface EventFile {
    id: string; type: string; title: string; description: string; start?: string; end?: string; location?: string; amount?: string; currency?: string; topics?: string[];
    review: Review;
    participants: { entity: string; role: string; review?: Review }[];
    interactions?: { id: string; type: string; source: string; target: string; directed?: boolean; description: string; review: Review }[];
}
export interface Selection { snapshotDate?: string; coveragePeriod: { from: string; to: string }; selectionMethod: string; rosterSourceIds: string[]; rankingSourceIds: string[]; knownGaps: string[] }
export interface RecordBundle {
    selection: Selection; categories: Category[]; relationshipTypes: RelationshipType[]; topics: Topic[]; sources: Source[];
    entities: EntityFile[]; events: EventFile[];
}
export interface CompileOptions {
    /** Treat every draft, pending or unverified claim as verified, for a private preview. Never publish the result. */
    includeDrafts?: boolean;
    now?: string;
}

export const unsourcedDraftSource: Source = { id: "src-unsourced-draft", title: "Unsourced draft — needs research", publisher: "Power Atlas drafts", url: "https://example.invalid/unsourced-draft", accessedAt: "1970-01-01T00:00:00Z", sourceType: "placeholder" };

export class RecordError extends Error {
    constructor(public readonly issues: string[]) { super(issues.join("\n")); }
}

const toStatus = (status: DraftStatus): ReviewStatus => status === "draft" ? "pending" : status;

/** Compiles maintainer records into a full (unfiltered) snapshot with revision history and evidence. */
export function compileRecords(bundle: RecordBundle, options: CompileOptions = {}): Snapshot {
    const issues: string[] = [];
    const now = options.now ?? new Date().toISOString();
    const fallbackRecordedAt = bundle.selection.snapshotDate ? `${bundle.selection.snapshotDate}T00:00:00Z` : now;
    const sourceIds = new Set(bundle.sources.map((item) => item.id));
    const sources = [...bundle.sources];
    if (options.includeDrafts) sources.push(unsourcedDraftSource);
    const revisions: Revision[] = []; const evidence: Evidence[] = [];
    let autoApproved = false;

    const record = (kind: RecordKind, recordId: string, payload: unknown, review: Review | undefined, where: string) => {
        if (!review || !review.status) { issues.push(`${where}: missing review.status`); return; }
        const citations = (review.sources ?? []).map((item) => typeof item === "string" ? { source: item } : item);
        for (const citation of citations) if (!sourceIds.has(citation.source)) issues.push(`${where}: unknown source "${citation.source}"`);
        if (review.status === "verified" && !citations.length) issues.push(`${where}: verified without a source`);
        if (review.status === "verified" && !review.reviewedBy) issues.push(`${where}: verified without reviewedBy`);
        const history = review.history ?? [];
        history.forEach((entry, index) => {
            revisions.push({ id: `rev:${kind}:${recordId}:${index + 1}`, recordKind: kind, recordId, recordedAt: entry.at, sequence: index + 1, status: toStatus(entry.status), verifiedAt: entry.status === "verified" ? entry.at : undefined, changeReason: entry.note, payload });
        });
        if (review.status === "verified" && /^auto-approve/i.test(review.reviewedBy ?? "")) autoApproved = true;
        let status = toStatus(review.status);
        const draftLike = status === "pending" || status === "unverified";
        if (options.includeDrafts && draftLike) status = "verified";
        const recordedAt = review.reviewedAt ?? review.recordedAt ?? fallbackRecordedAt;
        const id = `rev:${kind}:${recordId}:${history.length + 1}`;
        revisions.push({ id, recordKind: kind, recordId, recordedAt, sequence: history.length + 1, status, verifiedAt: status === "verified" ? (review.reviewedAt ?? recordedAt) : undefined, lastCheckedAt: review.reviewedAt, changeReason: review.note, payload });
        const label = review.confidence ? ` (${review.confidence})` : "";
        if (citations.length) citations.forEach((citation, index) => evidence.push({ id: `evidence:${id}:${index + 1}`, revisionId: id, fieldPath: "/", sourceId: citation.source, supportType: "supports", locator: citation.locator, excerpt: citation.excerpt, explanation: citation.explanation ?? (review.status === "verified" ? (/^auto-approve/i.test(review.reviewedBy ?? "") ? `Auto-approved for testing${label}; not reviewed by a person.` : "Reviewed against this source.") : `Draft${label}; not yet reviewed.`) }));
        else if (options.includeDrafts && draftLike) evidence.push({ id: `evidence:${id}:draft`, revisionId: id, fieldPath: "/", sourceId: unsourcedDraftSource.id, supportType: "supports", explanation: `Draft${label} with no source yet.` });
    };

    const entities: Entity[] = []; const people: Person[] = []; const organizations: Organization[] = []; const entityCategories: EntityCategory[] = [];
    const facts: Fact[] = []; const relationships: Relationship[] = []; const statements: Statement[] = []; const topicJunctions: TopicJunction[] = [];
    const events: Event[] = []; const eventParticipants: EventParticipant[] = []; const interactions: Interaction[] = [];
    const topicLinks = (owner: "relationshipId" | "eventId" | "statementId", ownerId: string, topics: string[] | undefined, review: Review, where: string) => {
        for (const topicId of topics ?? []) { const item: TopicJunction = { id: `${ownerId}:topic:${topicId}`, topicId, [owner]: ownerId }; topicJunctions.push(item); record("topicJunction", item.id, item, review, `${where} topic ${topicId}`); }
    };

    for (const file of bundle.entities) {
        const where = `entity ${file.id}`;
        const entity: Entity = { id: file.id, kind: file.kind, displayName: file.displayName, aliases: file.aliases ?? [] };
        entities.push(entity); record("entity", entity.id, entity, file.review, where);
        if (file.kind === "person") { const person: Person = clean({ entityId: file.id, givenName: file.givenName, middleName: file.middleName, familyName: file.familyName, birthDate: file.birthDate }); people.push(person); record("person", file.id, person, file.review, where); }
        else { const organization: Organization = clean({ entityId: file.id, organizationType: file.organizationType ?? "organization", foundedOn: file.foundedOn, dissolvedOn: file.dissolvedOn, website: file.website }); organizations.push(organization); record("organization", file.id, organization, file.review, where); }
        for (const claim of file.categories ?? []) { const item: EntityCategory = clean({ id: `${file.id}:category:${claim.category}`, entityId: file.id, categoryId: claim.category, validFrom: claim.validFrom, validTo: claim.validTo, basis: claim.basis }); entityCategories.push(item); record("entityCategory", item.id, item, claim.review ?? file.review, `${where} category ${claim.category}`); }
        for (const claim of file.facts ?? []) { const item: Fact = clean({ id: claim.id, entityId: file.id, field: claim.field, value: String(claim.value), unit: claim.unit, currency: claim.currency, asOf: claim.asOf, validFrom: claim.validFrom, validTo: claim.validTo }); facts.push(item); record("fact", item.id, item, claim.review, `${where} fact ${claim.id}`); }
        for (const claim of file.relationships ?? []) {
            const item: Relationship = clean({ id: claim.id, typeId: claim.type, sourceEntityId: file.id, targetEntityId: claim.target, roleTitle: claim.roleTitle, description: claim.description, validFrom: claim.validFrom, validTo: claim.validTo, endState: claim.endState ?? (claim.validTo ? "ended" : "unknown") });
            relationships.push(item); record("relationship", item.id, item, claim.review, `${where} relationship ${claim.id}`); topicLinks("relationshipId", item.id, claim.topics, claim.review, `${where} relationship ${claim.id}`);
        }
        for (const claim of file.statements ?? []) {
            const item: Statement = clean({ id: claim.id, speakerEntityId: file.id, issuedOn: claim.issuedOn, summary: claim.summary, quote: claim.quote, kind: claim.kind, eventId: claim.event, targetEntityId: claim.target, supersedesStatementId: claim.supersedes });
            statements.push(item); record("statement", item.id, item, claim.review, `${where} statement ${claim.id}`); topicLinks("statementId", item.id, claim.topics, claim.review, `${where} statement ${claim.id}`);
        }
    }
    for (const file of bundle.events) {
        const where = `event ${file.id}`;
        const event: Event = clean({ id: file.id, type: file.type, title: file.title, description: file.description, start: file.start, end: file.end, location: file.location, amount: file.amount, currency: file.currency });
        events.push(event); record("event", event.id, event, file.review, where); topicLinks("eventId", event.id, file.topics, file.review, where);
        for (const participant of file.participants) { const item: EventParticipant = { id: `${file.id}:${participant.entity}:${participant.role}`, eventId: file.id, entityId: participant.entity, role: participant.role }; eventParticipants.push(item); record("eventParticipant", item.id, item, participant.review ?? file.review, `${where} participant ${participant.entity}`); }
        for (const claim of file.interactions ?? []) { const item: Interaction = { id: claim.id, eventId: file.id, type: claim.type, sourceEntityId: claim.source, targetEntityId: claim.target, directed: claim.directed ?? false, description: claim.description }; interactions.push(item); record("interaction", item.id, item, claim.review, `${where} interaction ${claim.id}`); }
    }
    if (issues.length) throw new RecordError(issues);

    const manifest: Manifest = {
        schemaVersion: "1.0.0", snapshotDate: bundle.selection.snapshotDate ?? now.slice(0, 10), builtAt: now, coveragePeriod: bundle.selection.coveragePeriod,
        selectionMethod: bundle.selection.selectionMethod, rosterSourceIds: bundle.selection.rosterSourceIds, rankingSourceIds: bundle.selection.rankingSourceIds,
        approvedRecordCounts: {}, knownGaps: bundle.selection.knownGaps, ...(options.includeDrafts ? { preview: true } : {}), ...(autoApproved && !options.includeDrafts ? { autoApproved: true } : {})
    };
    return {
        manifest, entities, people, organizations, categories: bundle.categories, entityCategories, facts, relationshipTypes: bundle.relationshipTypes, relationships,
        events, eventParticipants, interactions, relationshipEvents: [], statements, topics: bundle.topics, topicJunctions, sources, revisions, evidence
    };
}

/** Drops undefined fields so exported JSON stays tidy. */
function clean<T extends object>(value: T): T {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}
