const DATE_RE = /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/;

export function isPartialDate(value: string): boolean {
    if (!DATE_RE.test(value)) return false;
    if (value.length !== 10) return true;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function dateBounds(value: string): [string, string] {
    if (value.length === 4) return [`${value}-01-01`, `${value}-12-31`];
    if (value.length === 7) {
        const [year, month] = value.split("-").map(Number);
        const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
        return [`${value}-01`, `${value}-${String(last).padStart(2, "0")}`];
    }
    return [value, value];
}

/**
 * Inclusive overlap test between a record's interval and a filter window.
 * `openEnded` marks an interval with a known start and no end that is documented as ongoing;
 * an unknown end otherwise collapses to the start date so it is never treated as proof of continuation.
 */
export function overlaps(start: string | undefined, end: string | undefined, from?: string, to?: string, openEnded = false): boolean {
    if (!from && !to) return true;
    if (!start && !end) return false;
    const intervalStart = dateBounds(start ?? end!)[0];
    const intervalEnd = !end && openEnded ? "9999-12-31" : dateBounds(end ?? start!)[1];
    return (!from || intervalEnd >= dateBounds(from)[0]) && (!to || intervalStart <= dateBounds(to)[1]);
}

export function displayDate(value?: string): string {
    if (!value) return "Undated";
    if (value.length < 10) return value;
    return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}
