// Host-rock associations (0162) reach the score as weak, capped evidence — and,
// being keyed off nearby occurrences, are held out with their source occurrence.
import { prospectivityEvidence } from "../../../shared/geo-core/gie/prospectivityEvidence.ts";
import type { GeoContext } from "../../../shared/geo-core/types.ts";

const ctx = (assoc: Record<string, unknown>[]): GeoContext =>
  ({ location: { lat: 9.5, lng: 44.0 }, knownOccurrences: [], commodityAssociations: assoc } as unknown as GeoContext);

const assocItems = (c: GeoContext, opts = {}) =>
  prospectivityEvidence(c, 5000, undefined, undefined, opts).filter((s) => s.role === "association");

const fromOcc = (d: number[]) => ({ commodity: "graphite", hostRock: "schist", weight: 0.2, kind: "host_rock", fromSample: false, sourceDistancesM: d });

describe("host-rock association evidence", () => {
  test("enters the score as a weak, capped item in the lithology group", () => {
    const items = assocItems(ctx([fromOcc([1200]), { ...fromOcc([1200]), weight: 0.9, commodity: "tin" }]));
    expect(items.map((s) => s.item.weight)).toEqual([0.2, 0.35]);
    expect(items.every((s) => s.group === "lithology")).toBe(true);
  });

  test("leave-one-out drops an association whose only source is the held-out occurrence", () => {
    expect(assocItems(ctx([fromOcc([40])]), { excludeOccurrencesWithinM: 100 })).toHaveLength(0);
  });

  test("…but keeps it when another occurrence outside the radius carries the same rock", () => {
    expect(assocItems(ctx([fromOcc([40, 3000])]), { excludeOccurrencesWithinM: 100 })).toHaveLength(1);
  });

  test("…and when the geologist's own sample supplied the rock", () => {
    expect(assocItems(ctx([{ ...fromOcc([40]), fromSample: true }]), { excludeOccurrencesWithinM: 100 })).toHaveLength(1);
  });

  test("BLIND drops every association", () => {
    expect(assocItems(ctx([fromOcc([3000])]), { blindToOccurrences: true })).toHaveLength(0);
  });

  test("associations without provenance (knowledge rules) behave exactly as before", () => {
    const rule = { commodity: "gold", setting: "greenstone", likelihood: "common" };
    expect(assocItems(ctx([rule]), { excludeOccurrencesWithinM: 100 })).toHaveLength(1);
  });
});

// Coverage: association data exists at a point only where a nearby occurrence's
// host rock is in the table — not everywhere because the table is non-empty.
import { dataRolesAt } from "../geo/evidenceCoverage.ts";
import type { PackData } from "../../../shared/geo-core/pack/types.ts";

describe("association coverage", () => {
  const pack = {
    geology: [], occurrences: [{ id: "o1", name: null, commodity_key: "gold", deposit_type: null, host_rocks: ["Schist"],
      lat: 9.5, lng: 44.0, dataset_id: "d", source: "MRDS", version: null, reference: null, cell: "c" }],
    knowledge: [], structures: [], community: [], mapFeatures: [], terrain: [], land: [],
    associations: [{ commodity_code: "graphite", host_rock_code: "schist", weight: 0.2 }],
    rules: [], commodities: [], assemblages: [],
  } as unknown as PackData;

  test("present beside an occurrence whose host rock is associated", () => {
    expect(dataRolesAt(pack, { lat: 9.501, lng: 44.0 }, 5000).has("association")).toBe(true);
  });
  test("absent far from any occurrence, even with a non-empty table", () => {
    expect(dataRolesAt(pack, { lat: 5.0, lng: 47.0 }, 5000).has("association")).toBe(false);
  });
  test("absent when the nearby occurrence's rock has no association", () => {
    const p = { ...pack, associations: [{ commodity_code: "tin", host_rock_code: "granite", weight: 0.2 }] } as PackData;
    expect(dataRolesAt(p, { lat: 9.501, lng: 44.0 }, 5000).has("association")).toBe(false);
  });
});
