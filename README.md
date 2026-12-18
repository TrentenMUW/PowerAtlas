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

## AI assistant

The **Ask** button opens a chat tab in the side panel. Claude answers questions using only the published dataset: every person, organization, relationship, event and statement, sent as a compact text briefing (about 30,000 tokens, cached between questions). Names in answers are links that highlight the node on the graph. The assistant is told that a connection is not evidence of influence or wrongdoing, and to say when the data doesn't cover a question.

There are two modes, chosen in the assistant's settings:

- **Power Atlas assistant (hosted):** the site calls a small Cloudflare Worker (`worker/`) that holds the Anthropic API key, reads the *published* data from the live site, and limits who can call it (allowed origins, message size, about 10 questions per minute per visitor). The key never reaches the browser or this repository.
- **Your own API key:** a visitor pastes their own Anthropic key. The browser calls Anthropic directly; the key is kept for the tab only unless "Remember" is ticked, and is never sent anywhere else.

Shared code: `src/chat/context.ts` (dataset → briefing), `src/chat/prompt.ts` (instructions, models, limits), `src/chat/anthropic.ts` (API call), `src/chat/client.ts` (browser), `worker/src/index.ts` (Worker).

### Setting up the hosted assistant (no command line)

1. **Anthropic:** create an API key at console.anthropic.com. Setting a monthly spend limit there is recommended.
2. **Cloudflare:** in the dashboard, go to **Workers & Pages → Create → Create Worker**, name it `power-atlas-chat`, and deploy the starter. Choose **Edit code**, replace everything with the contents of `worker/dist/worker.js`, and **Deploy**.
3. In the Worker's **Settings → Variables and Secrets**, add a **Secret** named `ANTHROPIC_API_KEY` with your key. Optional plain-text variables: `MODEL` (default `claude-haiku-5-5`), `ALLOWED_ORIGINS`, `DATA_URL`.
4. Copy the Worker's address (`https://power-atlas-chat.<your-subdomain>.workers.dev`).
5. **GitHub:** in this repository, **Settings → Secrets and variables → Actions → Variables → New repository variable**: name `CHAT_ENDPOINT`, value the Worker address. Then re-run the **Deploy to GitHub Pages** workflow (or push any change).

With the command line instead: `cd worker`, `npx wrangler login`, `npx wrangler secret put ANTHROPIC_API_KEY`, `npx wrangler deploy`. After changing `worker/src`, run `npm run build:worker` to refresh the paste-in bundle.

For the desktop app, set `VITE_CHAT_ENDPOINT` to the Worker address before `npm run package:win` to enable hosted mode; own-key mode works either way.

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

## Data workflow

Records are written and reviewed in the private **PowerAtlas-data** repository: one YAML file per person, organization or event, each claim with its own review block (status, confidence, sources, reviewer). See that repository's README for the format and the review checklist.

- `npm run drafts -- ../PowerAtlas-data` builds a **private** preview showing every draft, guesses included, under a red "Private draft preview" banner, and serves it locally. It never touches `public/data`.
- `npm run export -- ../PowerAtlas-data` writes only verified, cited records into `public/data` and updates the manifest counts. The data repository's workflow runs this automatically and pushes the result here.
- `npm run validate` fails if `public/data` ever contains a draft preview or anything without an approved, cited current revision.

Scale testing: add `?synthetic=500` (up to 5000) to the app's address to load a generated fictional network, and `tests/scale.test.ts` checks that publishing, filtering, search and path-finding stay fast at 100, 500 and 1,000 people.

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
