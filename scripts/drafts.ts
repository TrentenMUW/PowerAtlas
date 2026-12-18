// Usage: npm run drafts -- [path to PowerAtlas-data]
// Builds a private preview that shows every draft (including guesses) on the graph, labelled as such,
// and serves it locally. Nothing is written to public/data, and the output folder is git-ignored.
import { cp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { build, preview } from "vite";
import { exportData } from "./lib/export";

const from = resolve(process.argv[2] ?? "../PowerAtlas-data");
const site = resolve(".drafts/site");
const data = resolve(".drafts/data");

await rm(resolve(".drafts"), { recursive: true, force: true });
const result = await exportData(from, data, true);
console.log("✓ Draft records compiled:", JSON.stringify(result.counts));
await build({ mode: "drafts", logLevel: "warn", build: { outDir: site, emptyOutDir: true } });
await rm(resolve(site, "data"), { recursive: true, force: true });
await cp(data, resolve(site, "data"), { recursive: true });
if (process.argv.includes("--no-serve")) process.exit(0);
const server = await preview({ preview: { port: 4174, open: true }, build: { outDir: site } });
console.log("Draft preview (private, unreviewed):");
server.printUrls();
