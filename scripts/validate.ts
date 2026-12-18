import { readFile } from "node:fs/promises";
import { readSnapshot } from "../src/data/collections";
import { demoSnapshot } from "../src/data/demo";
import { approvedRecordCounts, publishedSnapshot } from "../src/domain/publication";
import { validateSnapshot, ValidationError } from "../src/domain/validation";

const dataDirectory = new URL("../public/data/", import.meta.url);
let failed = false;

function report(label: string, run: () => void) {
    try { run(); }
    catch (error) {
        failed = true;
        console.error(`✗ ${label}`);
        if (error instanceof ValidationError) for (const issue of error.issues) console.error(`  - ${issue}`);
        else console.error(error);
    }
}

// 1. The fictional fixture must stay internally valid, before and after publication filtering.
report("Fictional demo fixture", () => {
    validateSnapshot(demoSnapshot);
    validateSnapshot(publishedSnapshot(demoSnapshot));
    console.log("✓ Fictional demo fixture valid:", JSON.stringify(approvedRecordCounts(publishedSnapshot(demoSnapshot))));
});

// 2. The public collections must load, contain only publishable records, and match the manifest.
const raw = await readSnapshot(async (file) => JSON.parse(await readFile(new URL(file, dataDirectory), "utf8")));
report("Public data collections", () => {
    if (raw.manifest.preview) throw new ValidationError(["public/data contains a draft preview (manifest.preview is true). Re-export with `npm run export`; previews must never be published."]);
    validateSnapshot(raw);
    const published = publishedSnapshot(raw);
    const expected = approvedRecordCounts(published);
    const rawCounts = approvedRecordCounts(raw);
    const unpublished = Object.entries(rawCounts).filter(([key, value]) => value !== expected[key]).map(([key, value]) => `${key}: ${value - expected[key]}`);
    if (unpublished.length) throw new ValidationError([`public/data contains records without an approved, supported current revision (${unpublished.join(", ")}). Export only published records.`]);
    const mismatched = Object.entries(expected).filter(([key, value]) => raw.manifest.approvedRecordCounts[key] !== value).map(([key, value]) => `${key}: manifest says ${raw.manifest.approvedRecordCounts[key] ?? "nothing"}, data has ${value}`);
    if (mismatched.length) throw new ValidationError([`manifest.json approvedRecordCounts is out of date (${mismatched.join("; ")}).`]);
    console.log("✓ Public data collections valid:", JSON.stringify(expected));
});

if (failed) process.exitCode = 1;
