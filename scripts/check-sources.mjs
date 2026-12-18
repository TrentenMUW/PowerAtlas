// Fails when compiled .js/.d.ts copies sit next to TypeScript sources.
// Vite and tsx resolve extensionless imports to .js before .ts, so a stale copy silently replaces the real code.
import { readdir } from "node:fs/promises";
import { join } from "node:path";

const roots = ["src", "scripts", "tests"];
const allowed = new Set(["src/vite-env.d.ts"]);
const stray = [];

async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    const names = new Set(entries.map((entry) => entry.name));
    for (const entry of entries) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) { await walk(path); continue; }
        const normalized = path.split("\\").join("/");
        if (allowed.has(normalized)) continue;
        const base = entry.name.replace(/\.d\.ts$|\.js$/, "");
        if (base !== entry.name && (names.has(`${base}.ts`) || names.has(`${base}.tsx`))) stray.push(normalized);
    }
}

for (const root of roots) await walk(root).catch((error) => { if (error.code !== "ENOENT") throw error; });

if (stray.length) {
    console.error("✗ Compiled copies found next to TypeScript sources. Delete them; they override the .ts files:");
    for (const file of stray) console.error(`  - ${file}`);
    process.exitCode = 1;
} else {
    console.log("✓ No stray compiled sources.");
}
