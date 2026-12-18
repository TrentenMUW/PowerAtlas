import type { Snapshot } from "../domain/types";
import { publishedSnapshot } from "../domain/publication";
import { validateSnapshot } from "../domain/validation";
import { readSnapshot } from "./collections";
import { demoSnapshot } from "./demo";
import { syntheticSnapshot } from "./synthetic";

export type SnapshotMode = "published" | "preview" | "demo";
export interface LoadedSnapshot { snapshot: Snapshot; mode: SnapshotMode; notice?: string }
export interface SnapshotRepository { load(): Promise<LoadedSnapshot> }

/** Loads the published JSON collections from `<base>/data/`. */
export class JsonSnapshotRepository implements SnapshotRepository {
    constructor(private readonly baseUrl = `${import.meta.env.BASE_URL}data/`) {}
    async load(): Promise<LoadedSnapshot> {
        const snapshot = await readSnapshot(async (file) => {
            const response = await fetch(`${this.baseUrl}${file}`, { cache: "no-cache" });
            if (!response.ok) throw new Error(`Could not load ${file} (${response.status}).`);
            return response.json();
        });
        const published = publishedSnapshot(snapshot);
        validateSnapshot(published);
        return { snapshot: published, mode: snapshot.manifest.preview ? "preview" : "published" };
    }
}

/** The isolated fictional fixture, passed through the same publication rules as real data. */
export class DemoSnapshotRepository implements SnapshotRepository {
    async load(): Promise<LoadedSnapshot> {
        const snapshot = publishedSnapshot(structuredClone(demoSnapshot));
        validateSnapshot(snapshot);
        return { snapshot, mode: "demo" };
    }
}

/**
 * Uses the published dataset when it has approved records; otherwise (or with `?demo` in the address)
 * falls back to the clearly labelled fictional fixture.
 */
export class DefaultSnapshotRepository implements SnapshotRepository {
    private readonly params = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
    async load(): Promise<LoadedSnapshot> {
        const synthetic = Number(this.params.get("synthetic"));
        if (synthetic > 0) {
            // Scale testing: a generated fictional network (?synthetic=500).
            const snapshot = publishedSnapshot(syntheticSnapshot({ people: Math.min(5000, Math.floor(synthetic)) }));
            return { snapshot, mode: "demo", notice: `Generated test network with ${snapshot.entities.filter((item) => item.kind === "person").length} fictional people.` };
        }
        if (this.params.has("demo")) return new DemoSnapshotRepository().load();
        try {
            const published = await new JsonSnapshotRepository().load();
            if (published.snapshot.entities.length) return published;
            return { ...(await new DemoSnapshotRepository().load()), notice: "The published dataset has no approved records yet." };
        } catch (error) {
            console.error("Published dataset could not be loaded; showing the demo fixture.", error);
            return { ...(await new DemoSnapshotRepository().load()), notice: "The published dataset could not be loaded." };
        }
    }
}
