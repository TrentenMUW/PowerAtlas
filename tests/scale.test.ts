import { describe, expect, it } from "vitest";
import { syntheticSnapshot } from "../src/data/synthetic";
import { neighborhood, projectGraph, shortestPath } from "../src/domain/graph";
import { publishedSnapshot } from "../src/domain/publication";
import { searchSnapshot } from "../src/domain/search";
import { validateSnapshot } from "../src/domain/validation";
import type { GraphFilters } from "../src/domain/types";

const filters: GraphFilters = { includeOrganizations: true, categoryIds: [], contributionTypes: [], topicIds: [], hideIsolated: false };
const timed = <T>(run: () => T): [T, number] => { const start = performance.now(); const value = run(); return [value, performance.now() - start]; };

// Budgets are deliberately generous (CI machines vary); they catch accidental quadratic slowdowns, not micro-regressions.
describe.each([100, 500, 1000])("synthetic dataset with %i people", (people) => {
    const raw = syntheticSnapshot({ people });

    it("publishes, validates, filters, and finds paths within budget", () => {
        const [published, publishMs] = timed(() => publishedSnapshot(raw));
        const [, validateMs] = timed(() => validateSnapshot(published));
        const [graph, projectMs] = timed(() => projectGraph(published, filters));
        const [, filteredMs] = timed(() => projectGraph(published, { ...filters, dateFrom: "2015-01-01", contributionTypes: ["meeting", "leads"] }));
        const [path, pathMs] = timed(() => shortestPath(graph, "p1", `p${people - 1}`));
        const [, searchMs] = timed(() => searchSnapshot(published, "Person 00"));
        const [, localMs] = timed(() => neighborhood(graph, "p0", 2));
        expect(graph.nodes.length).toBeGreaterThan(people);
        expect(path?.[0]).toBe("p1");
        for (const [label, ms] of Object.entries({ publishMs, validateMs, projectMs, filteredMs, pathMs, searchMs, localMs })) expect(ms, label).toBeLessThan(400);
    });
});
