# Mait Gold Occurrence — Georeferencing Preparation (Sanaag)

**Prepared 2026-12-20 · branch `perf/boot-freeze`. PREPARATION ONLY — no production write has been performed. This is a sourced, reviewable proposal for an owner-approved step.** It follows every guardrail in `docs/HISTORICAL_GEOREFERENCING_PLAN.md`.

## Why this record
The historical **Mait gold occurrence** is one of the 6 rows in `geo.historical_mineral_record`, currently `geom = NULL`, `location_method = 'none'`, `coordinate_confidence = 'pending_gazetteer'`, `provisional = true`. It lies in **Sanaag (Erigavo/Ceerigaabo district)** — the region of the planned Cal Madow expedition — so resolving it puts a historical gold reference on the field map.

## Guardrails honoured (binding)
- **No invented coordinate.** The position below is a *gazetteer resolution to a named town*, the weakest method the evidence supports (`placename_gazetteer`), with an honest uncertainty — not a surveyed occurrence coordinate.
- Write goes to **`geo.historical_mineral_record` only**. **Never** to `geo.mineral_occurrence`, **never** to any scoring path. `provisional` stays `true`. Read by NO scoring path (the 0160 firewall is unchanged).
- `location_method` set to a **valid 0160 value** (`placename_gazetteer`).
- The occurrence is **named after the town of Mait/Maydh**; the actual working may be in the surrounding hinterland, so uncertainty is set at town scale (see below) and must be **widened in review** if a source later pins it inland.

## Sourced gazetteer position
| Field | Value | Source |
|---|---|---|
| Place | **Maydh (Mait / Meit / Mette / Maedh)**, ancient port town, eastern Sanaag | GeoNames ID **54078**; mindat feature 54078 |
| District | Erigavo (Ceerigaabo) | GeoNames |
| Latitude | **11.0042° N** (11°00′18″N) | GeoNames / mindat / PeakVisor |
| Longitude | **47.10968° E** (47°06′36″E) | GeoNames / mindat / PeakVisor |
| `location_method` | `placename_gazetteer` | — |
| `positional_uncertainty_m` | **5000** (town-scale anchor; widen if the working is sourced to the inland range) | this proposal |
| `coordinate_confidence` | `low` | town centroid, not a surveyed point |
| `provisional` | `true` (unchanged) | guardrail |

> Sources: [GeoNames/mindat feature 54078](https://www.mindat.org/feature-54078.html) · [PeakVisor — Maydh](https://peakvisor.com/poi/maydh.html) · [Mapcarta — Maydh, Sanaag](https://mapcarta.com/12453834)

## Step 1 — Identify the exact row (READ-ONLY, run first)
```sql
select id, name, original_place_name, region, commodity,
       location_method, coordinate_confidence, provisional,
       (geom is null) as geom_is_null
from geo.historical_mineral_record
where commodity ilike '%gold%'
  and (name ilike '%mait%' or name ilike '%maydh%' or original_place_name ilike '%mait%');
```
Confirm it returns **exactly one** row, `geom_is_null = true`, `provisional = true`. Note its `id`.

## Step 2 — The georeferencing write (REVIEW → owner-approved; NOT executed here)
Replace `:rec_id` with the `id` from Step 1. PostGIS lives in the `extensions` schema on Supabase, so functions are schema-qualified. Note `ST_MakePoint(longitude, latitude)`.
```sql
update geo.historical_mineral_record
set geom = extensions.ST_SetSRID(extensions.ST_MakePoint(47.10968, 11.0042), 4326),
    location_method = 'placename_gazetteer',
    positional_uncertainty_m = 5000,
    coordinate_confidence = 'low',
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'georef', jsonb_build_object(
        'method', 'placename_gazetteer',
        'anchor', 'Maydh (Mait) town centroid',
        'geonames_id', 54078,
        'lat', 11.0042, 'lon', 47.10968,
        'uncertainty_m', 5000,
        'note', 'Town anchor; occurrence may lie in the surrounding hinterland. Widen uncertainty / refine if an inland source is recovered.',
        'resolved_on', '2026-12-20',
        'sources', jsonb_build_array('GeoNames:54078','mindat:feature-54078','PeakVisor')
      )
    )
    -- provisional deliberately NOT changed: stays true.
where id = :rec_id
  and geom is null;        -- idempotency guard: only resolve an unresolved row
```

## Step 3 — Verify (READ-ONLY, after the write)
```sql
select name, location_method, positional_uncertainty_m, coordinate_confidence, provisional,
       extensions.ST_AsText(geom) as geom_wkt
from geo.historical_mineral_record
where id = :rec_id;
-- expect: POINT(47.10968 11.0042), placename_gazetteer, 5000, low, provisional = true

-- Firewall unchanged: real occurrences untouched (expect 159)
select count(*) as real_occurrences from geo.mineral_occurrence;
```

## Scope / out of scope
- **In scope:** one row of `geo.historical_mineral_record` gains a town-anchored, provisional, gazetteer position + provenance metadata.
- **Out of scope (not done here):** the 3 `geo.map_georef_queue` plates (need the scanned map plates recovered first — a `pending → source_recovered` step); any promotion to `geo.mineral_occurrence`; any scoring activation. Those remain future, separately-approved steps.
- **Reversible:** `update geo.historical_mineral_record set geom = null, location_method = 'none', positional_uncertainty_m = null, coordinate_confidence = 'pending_gazetteer', metadata = metadata - 'georef' where id = :rec_id;`

**To execute:** run Step 1, confirm the row, then — with your go-ahead and a backup/PITR in place — run Step 2 in the Supabase SQL Editor (or via `supabase`), then Step 3. As with the migration repair, this runs from your terminal/dashboard; it is not performed from here.
