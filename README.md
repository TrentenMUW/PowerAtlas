# Power Atlas

Power Atlas is a static, evidence-first research interface for exploring documented connections among public figures. It opens directly into a full-screen graph, groups independent records into inspectable connections, and supports deterministic shortest-path exploration.

## Release status

This repository is an implemented Phase 1 prototype, **not a reviewed real-data release**. The brief requires human-reviewed, verified revisions before public claims enter the snapshot. Human review was unavailable during implementation, so:

- while the published dataset is empty, the user interface falls back to an isolated and visibly labeled fictional acceptance-test fixture (add `?demo` to the address to force it);
- the publishable JSON collections in `public/data/` contain zero approved factual records;
- `public/data/review-queue.json` records the outstanding real-data collection and review work;
- nothing has been deployed.

The fictional names, sources, quotes, dates, organizations, and interactions are not real-world claims.

## Commands

```bash
npm install
npm run dev
npm run validate
npm test
npm run build
npm run preview
npm run check
```

Vite uses relative asset paths, so the production folder can be hosted at a domain root or any repository subpath. The generated site in `dist/` has no runtime backend, account, paid API, or secret.

## Desktop app (Windows)

Power Atlas also runs as a normal Windows program, with no command line needed to use it.

- **`release/Power Atlas.exe`** is a portable build: double-click it to start. Nothing is installed; it unpacks itself for a few seconds on each launch. Because the file is not code-signed, Windows SmartScreen may warn the first time — choose **More info → Run anyway**.
- Citation links open in your normal web browser. Everything else, including the data snapshot, is bundled inside the program, so it works offline.

To rebuild the desktop app after changing code or data (run on Windows, from this folder):

```bash
npm install
npm run package:win
```

That writes `release/Power Atlas.exe` (portable) and `release/Power Atlas Setup.exe` (an installer with Start-menu and desktop shortcuts). `npm run desktop` builds the app and opens it in a window without packaging. The desktop shell lives in `electron/main.cjs`; it serves the built `dist/` folder over a private `app://` address so the app behaves exactly as it does on a web host.

## Using the graph

- **Drag** a person or organization to rearrange the layout; **drag the background** to pan; **scroll** to zoom.
- **Hover** over a node to highlight its direct connections; selecting a node keeps that highlight.
- **Whole graph / 1 hop / 2 hops** switches between the full graph and the selected person's local neighbourhood.
- Changing filters keeps existing positions; the reset button starts the layout over.
- With *reduce motion* enabled in the operating system, the layout is computed in one step instead of animating.

## Installable cross-platform app

`npm run build` produces an installable Progressive Web App in `dist/`. It includes a generated service worker that precaches the complete application, data collections, icons, and hashed assets. After the first successful visit, the installed app works offline.

Serve the contents of `dist/` from any static host over HTTPS. Visitors can then use their browser's **Install app** or **Add to Home Screen** action. Desktop Chrome, Edge, and other Chromium browsers install it as a standalone window; Android and iOS browsers can add it to the home screen. Service workers intentionally do not run from `file://`, so recipients should not open `index.html` directly from the ZIP.

## Architecture

- `src/domain/types.ts`: matching TypeScript types for records, provenance, filters, and graph output.
- `src/domain/validation.ts`: runtime validation (references, endpoint kinds, partial dates, intervals, topic links) and knowledge-cutoff revision resolution.
- `src/domain/publication.ts`: builds the public view — keeps only records whose current revision is verified and cited, uses that revision's payload, and cascades removals to dependent records.
- `src/domain/dates.ts`: ISO partial-date parsing, inclusive interval bounds, and display.
- `src/domain/graph.ts`: pure filter → contribution → grouped-edge projection and deterministic BFS.
- `src/domain/search.ts`: entity search with match explanations.
- `src/data/collections.ts`: the mapping from snapshot collections to `public/data/*.json` files.
- `src/data/repository.ts`: loads the published JSON collections (falling back to the demo when they are empty or unreadable); can later be replaced by an API.
- `src/data/demo.ts`: isolated fictional fixture, never a real public snapshot.
- `public/data/`: UTF-8 JSON collections and release manifest.
- `src/components/`: canvas rendering (`GraphCanvas`, colours in `palette.ts`), filters, and evidence inspection.
- `scripts/check-sources.mjs`: fails if compiled `.js`/`.d.ts` copies sit next to `.ts` sources (they would silently override them).
- `tests/`: specification-driven graph, date, revision, and validation tests.

Simulation coordinates exist only inside `GraphCanvas`; source records are never mutated. The graph is rebuilt from independent relationship and interaction records whenever filters change. Only published records reach the graph: a pending proposal never replaces the current decision, and a later `retracted` or `disputed` decision removes the record. A relationship without an end date counts as continuing only when its `endState` is `ongoing`. Statements, topics, participants, and citations never create direct edges.

## Current dataset report

Public approved snapshot:

| Record type | Count |
| --- | ---: |
| People | 0 |
| Organizations | 0 |
| Events | 0 |
| Relationships | 0 |
| Citations | 0 |

Fictional test/demo fixture:

| Record type | Count |
| --- | ---: |
| People | 3 |
| Organizations | 2 |
| Events | 3 |
| Relationships | 4 |
| Pair interactions | 3 |
| Citations | 40 (one per fixture record) |

Snapshot date: **2026-12-18**. The demo's fictional valid-time coverage is 2024-01-01 through 2025-02-28.

## Adding and reviewing a sourced record

1. Add or reuse stable IDs for the entity and relevant controlled vocabulary. IDs must not depend on names, URLs, or array position.
2. Add the logical record to the appropriate maintainer collection. Keep relationships, events, interactions, statements, and topics separate.
3. Add immutable source metadata with publication and access timestamps. A materially changed source gets a new source ID.
4. Append a revision containing the complete payload. New proposals use `pending`; do not edit an approved payload in place.
5. Attach field-level evidence to that exact revision. Describe precisely what the source establishes and add a locator or short excerpt where practical.
6. A human reviewer checks identity, claim support, endpoint participation, dates, source quality, and privacy scope. The reviewer appends a `verified`, `disputed`, `unverified`, or `retracted` decision.
7. Run `npm run validate` and `npm test`. Only the latest supported `verified` decision may be exported to the public collections; `validate` fails if `public/data/` contains anything else.
8. Update `manifest.json` counts (`validate` reports the expected numbers) and `builtAt`, then run `npm run build` and test the configured base path.

### Corrections

Append a new revision under the same logical record ID with a complete corrected payload, `changeReason`, and new evidence. Retain every earlier revision. Equal transaction timestamps are resolved by deterministic `sequence`.

### Retractions and disputes

Append a new decision revision with status `retracted` or `disputed`. The current record then disappears from the public graph; history remains available to maintainers. Never fall back to an older verified revision simply because it was once approved.

## Scope and interpretation

This is a curated snapshot. Absence of a record means only that the dataset contains no matching evidence. A path does not establish influence, friendship, coordination, wrongdoing, or causation. Topic tags describe subject matter and never imply agreement. Hiding an organization removes it from paths; it never turns an organization-mediated path into a direct personal connection.

## Deployment (GitHub Pages)

`.github/workflows/deploy.yml` builds and publishes the site on every push to `main`: it runs `npm run check` (stray-file guard, data validation, tests, type check, build) and deploys `dist/` to GitHub Pages. A failing check blocks the deploy.

One-time setup: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. The site is then served at `https://<user>.github.io/<repository>/`. Relative asset paths mean no base-path configuration is needed.

Everything in `public/data/` is public once pushed. Only publish human-reviewed, verified records; until then the site shows the labelled fictional demo.
