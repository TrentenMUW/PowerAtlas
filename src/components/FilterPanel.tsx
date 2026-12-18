import { RotateCcw, X } from "lucide-react";
import type { GraphFilters, Snapshot } from "../domain/types";

interface Props { snapshot: Snapshot; filters: GraphFilters; update(filters: GraphFilters): void; open: boolean; close(): void; scaleByDegree: boolean; setScaleByDegree(value: boolean): void }
export function FilterPanel({ snapshot, filters, update, open, close, scaleByDegree, setScaleByDegree }: Props) {
    const contributionTypes = [...new Set([...snapshot.relationshipTypes.map((item) => item.id), ...snapshot.interactions.map((item) => item.type)])];
    const toggle = (field: "categoryIds" | "contributionTypes" | "topicIds", id: string) => update({ ...filters, [field]: filters[field].includes(id) ? filters[field].filter((item) => item !== id) : [...filters[field], id] });
    return <aside className={`left-panel ${open ? "panel-open" : ""}`} aria-label="Graph filters">
        <div className="panel-heading"><div><span className="eyebrow">Explore</span><h2>Filters</h2></div><button className="icon-button mobile-only" onClick={close} aria-label="Close filters"><X size={18} /></button></div>
        <fieldset><legend>Display groups</legend>{snapshot.categories.filter((item) => item.axis === "display").map((item) => <Check key={item.id} label={item.label} checked={filters.categoryIds.includes(item.id)} onChange={() => toggle("categoryIds", item.id)} />)}</fieldset>
        <fieldset><legend>Connection types</legend>{contributionTypes.map((id) => <Check key={id} label={snapshot.relationshipTypes.find((item) => item.id === id)?.label ?? id} checked={filters.contributionTypes.includes(id)} onChange={() => toggle("contributionTypes", id)} />)}</fieldset>
        <fieldset><legend>Topics</legend>{snapshot.topics.map((item) => <Check key={item.id} label={item.label} checked={filters.topicIds.includes(item.id)} onChange={() => toggle("topicIds", item.id)} />)}</fieldset>
        <fieldset><legend>Date range</legend><label className="date-label">From<input type="date" value={filters.dateFrom ?? ""} onChange={(event) => update({ ...filters, dateFrom: event.target.value || undefined })} /></label><label className="date-label">To<input type="date" value={filters.dateTo ?? ""} onChange={(event) => update({ ...filters, dateTo: event.target.value || undefined })} /></label></fieldset>
        <fieldset><legend>Display</legend><Check label="Show organizations" checked={filters.includeOrganizations} onChange={() => update({ ...filters, includeOrganizations: !filters.includeOrganizations })} /><Check label="Hide isolated nodes" checked={filters.hideIsolated} onChange={() => update({ ...filters, hideIsolated: !filters.hideIsolated })} /><Check label="Size by direct neighbors" checked={scaleByDegree} onChange={() => setScaleByDegree(!scaleByDegree)} /><span className="disabled-option" title="Derived connections are not populated in the Phase 1 demo.">○ Derived connections off</span></fieldset>
        <button className="secondary-button" onClick={() => update(defaultFilters)}><RotateCcw size={15} /> Reset filters</button>
    </aside>;
}
function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange(): void }) { return <label className="check"><input type="checkbox" checked={checked} onChange={onChange} /><span>{label}</span></label>; }
export const defaultFilters: GraphFilters = { includeOrganizations: false, categoryIds: [], contributionTypes: [], topicIds: [], hideIsolated: false };
