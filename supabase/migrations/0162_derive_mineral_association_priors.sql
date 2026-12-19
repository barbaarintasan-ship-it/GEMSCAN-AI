-- Populate geo.mineral_association with GENERIC commodity–host-rock priors
-- DERIVED from geo.commodity_profile.typical_host_rocks.
--
-- WHY: the "association" evidence role has two feeds. The mineral-assemblage
-- path (geo.mineral_assemblage_rule, populated) already works off observed
-- minerals. The HOST-ROCK path — geo.mineral_association, read by the offline
-- pack builder (scripts/build-geo-pack.ts) into associations.json and matched
-- by exact host_rock_code in packGateway.associationsForHostRocks() — has been
-- empty, so a location's mapped host rock contributes no association evidence.
--
-- WHAT THIS IS (provenance — read before trusting a row):
--   * INTERNALLY DERIVED GENERIC PRIORS, not Somalia-specific field evidence
--     and not independently cited geological facts. The commodity→host-rock
--     links come verbatim from geo.commodity_profile.typical_host_rocks, whose
--     `citations` are themselves EMPTY — there is no primary reference to carry.
--     Every row's source/rationale says exactly this.
--   * WEIGHT is a single uniform low prior (0.2), NOT a per-pair estimate. The
--     scorer caps association at min(0.35, weight) (prospectivityEvidence.ts),
--     so 0.2 stays a weak, sub-cap signal.
--   * DEPOSIT MODELS ARE NOT HOST ROCKS. typical_host_rocks terms that name a
--     deposit model, mineralisation structure, secondary deposit type or an
--     over-generic class are EXCLUDED (see the `excluded` list, identical in all
--     three statements) and reported, never inserted as lithologies.
--
-- SAFETY: additive only; changes no existing row, no scoring code, no engine
-- weights. Idempotent (re-runnable; guarded by NOT EXISTS on natural keys).
-- NOT applied to production by this file. Does not touch geo.mineral_occurrence,
-- occurrences_near, or the historical tables.
--
-- NOTE: three separate statements on purpose. A single wCTE cannot both INSERT
-- the commodity/host_rock rows and JOIN them in the same statement — a
-- data-modifying CTE's rows are invisible to the rest of that statement's
-- snapshot, which silently yields zero associations. (Caught on a disposable DB.)

-- ── 1. Commodities referenced by kept (commodity, host_rock) pairs ──────────
insert into geo.commodity (id, code, name, aliases, metadata)
select gen_random_uuid(), cp.code, cp.name, '{}'::text[],
       jsonb_build_object('category', cp.category, 'derived_from', 'commodity_profile')
from geo.commodity_profile cp
where exists (
  select 1 from unnest(cp.typical_host_rocks) as hr
  where btrim(hr) <> '' and lower(btrim(hr)) not in (
    'sediment-hosted copper','sediment-hosted','vms','porphyry intrusive','placer',
    'hydrothermal vein','quartz vein','shear zone','unconformity','magmatic',
    'sedimentary','titaniferous magnetite')
)
and not exists (select 1 from geo.commodity c where c.code = cp.code);

-- ── 2. Host-rock lithologies referenced by kept pairs ───────────────────────
insert into geo.host_rock (id, code, name, aliases, metadata)
select gen_random_uuid(), lower(btrim(hr)), btrim(hr), '{}'::text[],
       jsonb_build_object('derived_from', 'commodity_profile.typical_host_rocks')
from geo.commodity_profile cp
cross join lateral unnest(cp.typical_host_rocks) as hr
where btrim(hr) <> '' and lower(btrim(hr)) not in (
  'sediment-hosted copper','sediment-hosted','vms','porphyry intrusive','placer',
  'hydrothermal vein','quartz vein','shear zone','unconformity','magmatic',
  'sedimentary','titaniferous magnetite')
and not exists (select 1 from geo.host_rock h where h.code = lower(btrim(hr)))
group by lower(btrim(hr)), btrim(hr);

-- ── 3. The associations (exactly one context FK = host_rock_id) ─────────────
insert into geo.mineral_association
  (id, commodity_id, host_rock_id, relation, weight, rationale, source, reference, metadata)
select gen_random_uuid(), c.id, h.id, 'typical_host', 0.2,
  'Internally derived generic commodity–host-rock prior; not Somalia-specific field evidence or an independently cited geological fact.',
  'derived:commodity_profile.typical_host_rocks',
  null,
  jsonb_build_object('derived', true, 'prior', 'uniform', 'weight_basis', 'uniform_low_prior_0.2')
from geo.commodity_profile cp
cross join lateral unnest(cp.typical_host_rocks) as hr
join geo.commodity c on c.code = cp.code
join geo.host_rock  h on h.code = lower(btrim(hr))
where btrim(hr) <> '' and lower(btrim(hr)) not in (
  'sediment-hosted copper','sediment-hosted','vms','porphyry intrusive','placer',
  'hydrothermal vein','quartz vein','shear zone','unconformity','magmatic',
  'sedimentary','titaniferous magnetite')
and not exists (
  select 1 from geo.mineral_association a
  where a.commodity_id = c.id and a.host_rock_id = h.id and a.relation = 'typical_host'
);
