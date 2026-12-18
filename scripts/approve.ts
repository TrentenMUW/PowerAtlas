// Marks draft claims as verified in a PowerAtlas-data checkout, keeping the YAML's comments and layout.
//
//   npm run approve -- ../PowerAtlas-data elon-musk ron-desantis --by "Trent"    approve those files' sourced claims
//   npm run approve -- ../PowerAtlas-data --all --by "Trent"                      approve every sourced claim
//   npm run approve -- ../PowerAtlas-data --all --auto                            testing only: approve everything, guesses included,
//                                                                                 recorded as "auto-approve (testing)" and flagged on the site
//
// Claims labelled `confidence: guess` are skipped unless --include-guesses (implied by --auto).
// Claims with no source are always skipped and listed, because a verified claim must cite something.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { isMap, parseDocument, visit } from "yaml";

export const AUTO_REVIEWER = "auto-approve (testing)";
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const positional = args.filter((arg, index) => !arg.startsWith("--") && args[index - 1] !== "--by");
const dataDirectory = resolve(positional[0] ?? "../PowerAtlas-data");
const targets = positional.slice(1);
const auto = flag("--auto");
const reviewer = auto ? AUTO_REVIEWER : option("--by");
const includeGuesses = auto || flag("--include-guesses");
if (!reviewer) { console.error("Say who is approving: --by \"Your Name\" (or --auto for test data)."); process.exit(1); }
if (!targets.length && !flag("--all")) { console.error("Name the record files to approve (e.g. elon-musk) or pass --all."); process.exit(1); }

async function yamlFiles(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true });
    return (await Promise.all(entries.map((entry) => entry.isDirectory() ? yamlFiles(join(directory, entry.name)) : /\.ya?ml$/.test(entry.name) ? [join(directory, entry.name)] : []))).flat();
}

const recordsDirectory = join(dataDirectory, "records");
const files = (await Promise.all(["entities", "events"].map((folder) => yamlFiles(join(recordsDirectory, folder))))).flat().sort()
    .filter((file) => !targets.length || targets.some((target) => basename(file).replace(/\.ya?ml$/, "") === target.replace(/^(person|org|event)-/, "")));
if (targets.length && !files.length) { console.error(`No record files match: ${targets.join(", ")}`); process.exit(1); }

const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
let approved = 0; const skippedGuesses: string[] = []; const skippedUnsourced: string[] = [];
for (const file of files) {
    const document = parseDocument(await readFile(file, "utf8"));
    const name = relative(recordsDirectory, file);
    let changed = false;
    visit(document, {
        Map(_, node) {
            const review = node.get("review", true);
            if (!isMap(review)) return;
            const status = review.get("status");
            if (!["draft", "pending", "unverified"].includes(String(status))) return;
            const label = `${name}: ${node.get("id") ?? node.get("entity") ?? node.get("category") ?? "record"}`;
            if (review.get("confidence") === "guess" && !includeGuesses) { skippedGuesses.push(label); return; }
            const sources = review.get("sources");
            if (!sources || (typeof sources === "object" && "items" in sources && !(sources as { items: unknown[] }).items.length)) { skippedUnsourced.push(label); return; }
            review.set("status", "verified");
            review.set("reviewedBy", reviewer);
            review.set("reviewedAt", now);
            approved++; changed = true;
        }
    });
    if (changed) await writeFile(file, document.toString({ lineWidth: 110 }), "utf8");
}

console.log(`✓ Approved ${approved} claim(s) as "${reviewer}" in ${files.length} file(s).`);
if (skippedGuesses.length) console.log(`  Skipped ${skippedGuesses.length} guess(es) (use --include-guesses):\n${skippedGuesses.map((item) => `   - ${item}`).join("\n")}`);
if (skippedUnsourced.length) console.log(`  Skipped ${skippedUnsourced.length} claim(s) with no source — add one first:\n${skippedUnsourced.map((item) => `   - ${item}`).join("\n")}`);
if (auto) console.log("  These are auto-approved test records: the site will show a 'not reviewed by a person' banner until they are re-reviewed.");
