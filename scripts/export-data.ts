// Usage: npm run export -- [path to PowerAtlas-data] [--out public/data]
// Writes only verified, cited records. For a private look at drafts, use `npm run drafts` instead.
import { resolve } from "node:path";
import { exportData } from "./lib/export";

const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const out = resolve(outIndex >= 0 ? args[outIndex + 1] : "public/data");
const positional = args.filter((arg, index) => !arg.startsWith("--") && !(outIndex >= 0 && index === outIndex + 1));
const from = resolve(positional[0] ?? "../PowerAtlas-data");

const result = await exportData(from, out, false);
console.log(`✓ Exported published records from ${from} to ${out}:`, JSON.stringify(result.counts));
