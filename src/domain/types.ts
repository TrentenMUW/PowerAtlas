export type EntityKind = "person" | "organization";
export type PartialDate = string;
export type ReviewStatus = "pending" | "verified" | "disputed" | "unverified" | "retracted";

export interface Entity { id: string; kind: EntityKind; displayName: string; aliases: string[]; imageUrl?: string; imageCredit?: string }
export interface Person { entityId: string; givenName?: string; middleName?: string; familyName?: string; birthDate?: PartialDate }
export interface Organization { entityId: string; organizationType: string; foundedOn?: PartialDate; dissolvedOn?: PartialDate; website?: string }
export interface Category { id: string; axis: "display" | "power"; label: string }
export interface EntityCategory { id: string; entityId: string; categoryId: string; validFrom?: PartialDate; validTo?: PartialDate; basis: string }
export interface Fact { id: string; entityId: string; field: string; value: string; unit?: string; currency?: string; asOf?: PartialDate; validFrom?: PartialDate; validTo?: PartialDate }
export interface RelationshipType { id: string; label: string; inverseLabel: string; directed: boolean; allowedEndpointKinds: [EntityKind, EntityKind][] }
export interface Relationship { id: string; typeId: string; sourceEntityId: string; targetEntityId: string; roleTitle?: string; description: string; validFrom?: PartialDate; validTo?: PartialDate; endState: "ongoing" | "ended" | "unknown" }
export interface Event { id: string; type: string; title: string; description: string; start?: PartialDate; end?: PartialDate; location?: string; amount?: string; currency?: string }
export interface EventParticipant { id: string; eventId: string; entityId: string; role: string }
export interface Interaction { id: string; eventId: string; type: string; sourceEntityId: string; targetEntityId: string; directed: boolean; description: string }
export interface RelationshipEvent { id: string; relationshipId: string; eventId: string }
export interface Statement { id: string; speakerEntityId: string; issuedOn?: PartialDate; summary: string; quote?: string; kind: "position" | "intention" | "commitment" | "endorsement" | "criticism" | "other"; eventId?: string; targetEntityId?: string; supersedesStatementId?: string }
export interface Topic { id: string; label: string; aliases: string[] }
export interface TopicJunction { id: string; topicId: string; statementId?: string; eventId?: string; relationshipId?: string }
export interface Source { id: string; title: string; publisher: string; author?: string; url: string; archiveUrl?: string; publishedAt?: string; accessedAt: string; sourceType: string }
export type RecordKind = "entity" | "person" | "organization" | "entityCategory" | "fact" | "relationship" | "event" | "eventParticipant" | "interaction" | "statement" | "topicJunction";
export interface Revision<T = unknown> { id: string; recordKind: RecordKind; recordId: string; recordedAt: string; sequence: number; status: ReviewStatus; verifiedAt?: string; lastCheckedAt?: string; changeReason?: string; payload: T }
export interface Evidence { id: string; revisionId: string; fieldPath: string; sourceId: string; supportType: "supports" | "contradicts" | "context"; locator?: string; excerpt?: string; explanation: string }
export interface Manifest { schemaVersion: string; snapshotDate: string; builtAt: string; coveragePeriod: { from: string; to: string }; selectionMethod: string; rosterSourceIds: string[]; rankingSourceIds: string[]; approvedRecordCounts: Record<string, number>; knownGaps: string[]; /** Set on private draft previews; such data must never be published. */ preview?: boolean; /** Some published records were approved automatically, without human review. */ autoApproved?: boolean }

export interface Snapshot {
    manifest: Manifest;
    entities: Entity[]; people: Person[]; organizations: Organization[]; categories: Category[]; entityCategories: EntityCategory[]; facts: Fact[];
    relationshipTypes: RelationshipType[]; relationships: Relationship[]; events: Event[]; eventParticipants: EventParticipant[]; interactions: Interaction[];
    relationshipEvents: RelationshipEvent[]; statements: Statement[]; topics: Topic[]; topicJunctions: TopicJunction[]; sources: Source[];
    revisions: Revision[]; evidence: Evidence[];
}

export interface GraphFilters {
    includeOrganizations: boolean;
    categoryIds: string[];
    contributionTypes: string[];
    topicIds: string[];
    dateFrom?: string;
    dateTo?: string;
    hideIsolated: boolean;
}
export interface EdgeContribution { id: string; kind: "relationship" | "interaction"; type: string; sourceEntityId: string; targetEntityId: string; directed: boolean; description: string; start?: string; end?: string; eventId?: string; evidence: Evidence[] }
export interface GraphNode { id: string; entity: Entity; categories: string[]; neighborCount: number; /** Current political party, shown as a dot rather than a node. */ party?: PartyAffiliation }
export interface PartyAffiliation { id: string; name: string }
export interface GraphEdge { id: string; source: string; target: string; contributions: EdgeContribution[]; relationshipCount: number; eventCount: number }
export interface ProjectedGraph { nodes: GraphNode[]; edges: GraphEdge[] }
