import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import type { EntityFile, EventFile, RecordBundle } from "../../src/data/records";

async function yamlFiles(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return []; throw error; });
    const files: string[] = [];
    for (const entry of entries) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) files.push(...await yamlFiles(path));
        else if (/\.ya?ml$/i.test(entry.name)) files.push(path);
    }
    return files.sort();
}

async function readYaml<T>(path: string): Promise<T> {
    try { return parse(await readFile(path, "utf8")) as T; }
    catch (error) { throw new Error(`Could not read ${path}: ${(error as Error).message}`); }
}

const list = async <T>(path: string): Promise<T[]> => (await readYaml<T[] | null>(path)) ?? [];

/** Reads a PowerAtlas-data checkout into a record bundle. */
export async function loadRecords(dataDirectory: string): Promise<RecordBundle> {
    const records = join(dataDirectory, "records");
    return {
        selection: await readYaml(join(records, "selection.yaml")),
        categories: await list(join(records, "vocab", "categories.yaml")),
        relationshipTypes: await list(join(records, "vocab", "relationship-types.yaml")),
        topics: await list(join(records, "vocab", "topics.yaml")),
        sources: await list(join(records, "sources.yaml")),
        entities: await Promise.all((await yamlFiles(join(records, "entities"))).map((file) => readYaml<EntityFile>(file))),
        events: await Promise.all((await yamlFiles(join(records, "events"))).map((file) => readYaml<EventFile>(file)))
    };
}
