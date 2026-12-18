# Power Atlas Phase 1 implementation plan

## Delivery strategy

1. Establish a strict React/TypeScript/Vite/Tailwind static application configured for a GitHub Pages repository subpath.
2. Implement the compact logical model, runtime publication validation, revision/evidence resolution, partial-date handling, a replaceable snapshot repository, pure graph projection, search, and deterministic breadth-first pathfinding.
3. Keep the public snapshot empty until human review is available. Isolate a conspicuously labeled fictional fixture for application demonstration and automated acceptance testing.
4. Build the full-screen graph, persistent filters, directory search, connection finder, profile/edge/path inspectors, citation links, responsive panels, keyboard equivalents, reduced-motion support, and safe preference recovery.
5. Verify acceptance behaviors for grouping, event counts, participant non-edges, organization paths, topic non-inference, revisions, date/knowledge cutoffs, filtered paths, and invalid publication records.
6. Validate the production bundle under `/power-atlas/`, then document the data-review and release workflow.

## Explicit gaps

- The requested 25–40-person real dataset cannot be called verified without human review. It is intentionally not fabricated or released.
- Browser screen-reader and device testing should be repeated by a human before a public deployment.
- Derived connections remain off and unpopulated in Phase 1 demo mode.
- Historical playback and server infrastructure remain out of scope as required.
