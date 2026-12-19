// HostRockAssociationProvider (Category B/knowledge, priority 38) — reads the
// commodity↔host-rock association table (geo.mineral_association, shipped in the
// offline pack as associations.json) and turns it into weak association evidence.
//
// KEYS: the host rocks of mapped occurrences within the search radius, plus any
// host rocks the geologist typed on the sample. Codes are matched EXACTLY after
// lower-casing (MRDS writes "Schist"; the table's codes are "schist"), the same
// exact match as geo.associations_for_host_rocks and the pack gateway.
//
// WHAT IT IS NOT: the rows are generic priors (0162 — derived from
// commodity_profile.typical_host_rocks, uniform weight 0.2, no citations). They
// say "this rock commonly hosts X", never "X is here". prospectivityEvidence caps
// each association at 0.35 and folds them all into the single "lithology" group,
// so however many rows match, they count once, and below any occurrence.
import type { GeoContextProvider, GeoQuery, ProviderContribution } from "../types.ts";
import type { AssociationRow, GeoDataGateway } from "./gateway.ts";

const TIER = "knowledge_kb";
const NAME = "host_rock_association";
const PRIORITY = 38;

function empty(): ProviderContribution {
  return { provider: NAME, category: "knowledge", priority: PRIORITY, data: {}, evidence: [], confidence: 0, datasets: [] };
}

function lowerUniq(values: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const v of values) {
    const s = (v ?? "").trim().toLowerCase();
    if (s) out.add(s);
  }
  return [...out];
}

export function makeHostRockAssociationProvider(gw: GeoDataGateway): GeoContextProvider {
  return {
    name: NAME,
    category: "knowledge",
    priority: PRIORITY,
    async fetch(q: GeoQuery): Promise<ProviderContribution> {
      const occ = await gw.occurrencesNear(q.lat, q.lng, q.radiusM).catch(() => []);
      const sampleRocks = new Set(lowerUniq(q.sample?.hostRocks ?? []));
      // Where each key came from. An association keyed off an occurrence IS
      // occurrence-derived evidence: validation that holds an occurrence out must
      // be able to hold out the associations it produced too (see
      // prospectivityEvidence, excludeOccurrencesWithinM).
      const distancesByRock = new Map<string, number[]>();
      for (const o of occ) {
        for (const h of lowerUniq(o.host_rocks ?? [])) {
          const list = distancesByRock.get(h) ?? [];
          list.push(Math.round(Number(o.distance_m)));
          distancesByRock.set(h, list);
        }
      }
      const codes = lowerUniq([...sampleRocks, ...distancesByRock.keys()]);
      if (codes.length === 0) return empty();

      const rows: AssociationRow[] = await gw.associationsForHostRocks(codes).catch(() => []);
      if (rows.length === 0) return empty();

      // One entry per (commodity, host rock); deterministic order.
      const seen = new Set<string>();
      const uniq = rows
        .filter((r) => {
          const k = `${r.commodity_code}|${r.host_rock_code}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .sort((a, b) => (a.commodity_code + a.host_rock_code).localeCompare(b.commodity_code + b.host_rock_code));

      const evidence = uniq.map((r) => ({
        statement: `${r.host_rock_code} commonly hosts ${r.commodity_code} (generic association, not local evidence)`,
        weight: Math.max(0, Math.min(0.35, r.weight == null ? 0.2 : Number(r.weight))),
        tier: TIER,
        provenance: {
          source: "Commodity–host-rock association KB",
          reference: r.commodity_code,
          quote: JSON.stringify({ epistemic: "possible", kind: "host_rock_association", commodity: r.commodity_code, hostRock: r.host_rock_code }),
        },
      }));

      return {
        provider: NAME,
        category: "knowledge",
        priority: PRIORITY,
        data: {
          commodityAssociations: uniq.map((r) => ({
            commodity: r.commodity_code,
            hostRock: r.host_rock_code,
            weight: r.weight == null ? null : Number(r.weight),
            kind: "host_rock",
            fromSample: sampleRocks.has(r.host_rock_code),
            sourceDistancesM: (distancesByRock.get(r.host_rock_code) ?? []).sort((a, b) => a - b),
          })),
        },
        evidence,
        // Generic knowledge: never more than a weak provider-local confidence.
        confidence: Math.min(0.35, Math.max(...evidence.map((e) => e.weight))),
        datasets: [{ source: "Commodity–host-rock association KB" }],
      };
    },
  };
}
