import type { PartyAffiliation } from "../domain/types";
import { partyColor } from "./palette";

/** Small coloured dot after a person's name showing their current party. */
export function PartyDot({ party }: { party?: PartyAffiliation }) {
    if (!party) return null;
    return <span className="party-dot" style={{ background: partyColor(party.name) }} title={party.name} role="img" aria-label={party.name} />;
}
