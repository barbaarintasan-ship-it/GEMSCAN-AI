// Host-rock association provider — unit tests with a fake gateway (no DB).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { makeHostRockAssociationProvider } from "./hostRockAssociation.ts";
import type { GeoDataGateway, OccurrenceRow } from "./gateway.ts";

const occ = (host_rocks: string[] | null): OccurrenceRow => ({
  id: "o1", name: "x", commodity_key: "gold", deposit_type: null, host_rocks,
  source: "USGS MRDS", version: "2024", reference: null, dataset_id: "d1", distance_m: 1000,
} as unknown as OccurrenceRow);

function gw(over: Partial<GeoDataGateway>): GeoDataGateway {
  return {
    geologyAt: () => Promise.resolve([]),
    occurrencesNear: () => Promise.resolve([]),
    knowledgeNear: () => Promise.resolve([]),
    communityNear: () => Promise.resolve({ verified_scans: 0, sample_count: 0, cell_count: 0 }),
    associationsForHostRocks: () => Promise.resolve([]),
    knowledgeRulesFor: () => Promise.resolve([]),
    commodityProfiles: () => Promise.resolve([]),
    assemblageRulesFor: () => Promise.resolve([]),
    structuralFeaturesNear: () => Promise.resolve([]),
    ...over,
  };
}
const q = { lat: 2, lng: 45, radiusM: 25000 };

Deno.test("host_rock_association: MRDS 'Schist' is lower-cased and matched exactly", async () => {
  let asked: string[] = [];
  const p = makeHostRockAssociationProvider(gw({
    occurrencesNear: () => Promise.resolve([occ(["Schist", "Quartzite"])]),
    associationsForHostRocks: (codes) => {
      asked = codes;
      return Promise.resolve([
        { commodity_code: "graphite", host_rock_code: "schist", weight: 0.2 },
        { commodity_code: "emerald", host_rock_code: "schist", weight: 0.2 },
      ]);
    },
  }));
  const c = await p.fetch(q);
  assertEquals(asked.sort(), ["quartzite", "schist"]);
  assertEquals(c.evidence.length, 2);
  assert(c.evidence.every((e) => e.weight <= 0.35 && e.tier === "knowledge_kb"));
  const assoc = c.data.commodityAssociations as { commodity: string; weight: number }[];
  assertEquals(assoc.map((a) => a.commodity), ["emerald", "graphite"]);
  assertEquals(assoc[0].weight, 0.2);
  assert(c.confidence <= 0.35);
});

Deno.test("host_rock_association: sample host rocks are keys too", async () => {
  let asked: string[] = [];
  const p = makeHostRockAssociationProvider(gw({
    associationsForHostRocks: (codes) => { asked = codes; return Promise.resolve([]); },
  }));
  await p.fetch({ ...q, sample: { hostRocks: [" Granite "] } } as never);
  assertEquals(asked, ["granite"]);
});

Deno.test("host_rock_association: no host rocks → no call, empty contribution", async () => {
  let called = false;
  const p = makeHostRockAssociationProvider(gw({
    occurrencesNear: () => Promise.resolve([occ(null)]),
    associationsForHostRocks: () => { called = true; return Promise.resolve([]); },
  }));
  const c = await p.fetch(q);
  assertEquals(called, false);
  assertEquals(c.evidence, []);
  assertEquals(c.confidence, 0);
});

Deno.test("host_rock_association: weight is capped at 0.35 and duplicates collapse", async () => {
  const p = makeHostRockAssociationProvider(gw({
    occurrencesNear: () => Promise.resolve([occ(["granite"]), occ(["Granite"])]),
    associationsForHostRocks: () => Promise.resolve([
      { commodity_code: "tin", host_rock_code: "granite", weight: 0.9 },
      { commodity_code: "tin", host_rock_code: "granite", weight: 0.9 },
    ]),
  }));
  const c = await p.fetch(q);
  assertEquals(c.evidence.length, 1);
  assertEquals(c.evidence[0].weight, 0.35);
});

Deno.test("host_rock_association: a gateway failure degrades to empty, never throws", async () => {
  const p = makeHostRockAssociationProvider(gw({
    occurrencesNear: () => Promise.resolve([occ(["schist"])]),
    associationsForHostRocks: () => Promise.reject(new Error("rpc down")),
  }));
  const c = await p.fetch(q);
  assertEquals(c.evidence, []);
});
