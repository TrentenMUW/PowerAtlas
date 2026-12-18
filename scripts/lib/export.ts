import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { collectionFiles, manifestFile } from "../../src/data/collections";
import { compileRecords, RecordError } from "../../src/data/records";
import { approvedRecordCounts, publishedSnapshot } from "../../src/domain/publication";
import { validateSnapshot, ValidationError } from "../../src/domain/validation";
import { loadRecords } from "./load-records";

export interface ExportResult { counts: Record<string, number>; preview: boolean }

/** Compiles a data checkout, applies the publication rules, validates, and writes the JSON collections. */
export async function exportData(dataDirectory: string, outDirectory: string, includeDrafts: boolean): Promise<ExportResult> {
    const bundle = await loadRecords(dataDirectory);
    let snapshot;
    try {
        const raw = compileRecords(bundle, { includeDrafts });
        validateSnapshot(raw);
        snapshot = publishedSnapshot(raw);
        validateSnapshot(snapshot);
    } catch (error) {
        if (error instanceof RecordError || error instanceof ValidationError) {
            console.error(`✗ ${error.issues.length} problem(s) in ${dataDirectory}:`);
            for (const issue of error.issues) console.error(`  - ${issue}`);
            process.exit(1);
        }
        throw error;
    }
    snapshot.manifest = { ...snapshot.manifest, approvedRecordCounts: approvedRecordCounts(snapshot) };
    await mkdir(outDirectory, { recursive: true });
    const json = (value: unknown) => `${JSON.stringify(value, null, 4)}\n`;
    for (const [key, file] of Object.entries(collectionFiles)) await writeFile(join(outDirectory, file), json(snapshot[key as keyof typeof collectionFiles]), "utf8");
    await writeFile(join(outDirectory, manifestFile), json(snapshot.manifest), "utf8");
    return { counts: snapshot.manifest.approvedRecordCounts, preview: includeDrafts };
}
