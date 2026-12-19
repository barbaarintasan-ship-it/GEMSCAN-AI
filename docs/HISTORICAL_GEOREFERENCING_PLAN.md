# Historical Georeferencing & Gazetteer Preparation Plan

**PREPARATION ONLY — 2026-09-29. No coordinates were written, no geometry inserted, no scoring enabled, no production writes performed.** This plan identifies source material and control points; actual georeferencing is a separate, reviewed, owner-approved step.

## Guardrails (binding on every future step)
- **Never invent a coordinate.** If a locality cannot be resolved to a defensible position, leave `geom = NULL` and record why in `positional_uncertainty_m` / `metadata`. `location_method = 'none'` stays.
- Writes go **only** to `geo.historical_mineral_record` and `geo.map_georef_queue`. **Never** to `geo.mineral_occurrence` and **never** to any scoring path. `provisional = true` remains.
- Valid `location_method` (0160 CHECK): `numeric_coord`, `map_derived`, `placename_gazetteer`, `inferred`, `none`. Use the **weakest** method the evidence supports; `inferred` requires an explicit, recorded rationale and a large uncertainty.
- Queue status ladder (0160): `pending → source_recovered → georeferenced → digitized → reviewed → production_ready`. Only `production_ready` geometry may ever, in a later approved step, become a real feature.
- The two **geochemical anomalies** (Abdul Qadr, Arabsiyo) are **not** occurrences and must **never** be inserted as point occurrences. If ever located, they get an anomaly footprint on the historical table only.

## Priority 1 — Dalan Cassiterite Prospect (highest georef value)
`map_georef_queue`: "Plan of Dalan Cassiterite Prospect" (1960), trench-level detail, target uncertainty ~tens of metres.
- **Anchor available:** the occurrence already exists in MRDS as "Dalan Prospect" (1 row in `geo.mineral_occurrence`, confirmed Phase 2). That MRDS point is the **control anchor** — the plate is georeferenced *relative to it*, so the pit/trench diagram never needs an independently invented origin.
- **Source material to recover:** Greenwood 1960, *Las Khoreh–Elayu report*, Appendix 1 (the pit-and-trench plate). Advance queue status `pending → source_recovered` once the scanned plate is in hand.
- **Control points needed:** ≥3–4 identifiable features shared between the plate and a modern reference (the MRDS anchor + any named landmark/trend on the plate + scale bar for metre calibration). Record `positional_uncertainty_m` from the residual after affine/polynomial fit.
- **Output:** `georef_geometry` on the queue row at status `georeferenced → digitized → reviewed`. It does **not** modify the existing Dalan MRDS occurrence.

## Priority 2 — Named localities (gazetteer resolution)
Each is a `historical_mineral_record` currently at `location_method = 'none'`, `geom = NULL`. Resolution target and expected method:

| Record | Region (per source) | Suggested method | Authoritative sources to consult | Expected uncertainty |
|--------|--------------------|------------------|----------------------------------|----------------------|
| **Mait gold occurrence** | Sanaag (Erigavo area) | `placename_gazetteer` | GeoNames / NGA GNS for the coastal town **Mait/Maydh (Mayd)**, Sanaag. Cross-check the source (Somaliland Standard). | Town-level (~1–5 km) |
| **Batalaleh heavy-mineral beach sands** | Berbera coast, N Somalia | `placename_gazetteer` + `map_derived` | GeoNames for **Batalale** beach; the **Berbera Sheet 1:125,000 (1955)** map plate (already in queue) constrains the coastal strip. Jobstraibizer 1993 for sample context. | Beach segment (~1–3 km) |
| **Irshida (Cirshida) gold occurrence** | Sanaag | `placename_gazetteer` if found, else `none` | GeoNames/GNS for "Cirshida/Irshida"; if absent, do **not** guess — leave NULL. Source: Somaliland Standard. | Unknown until source-confirmed |
| **Milxo gold workings** | NE Somalia (SSC-Khatumo / Sanaag–Sool) | `map_derived`/`placename_gazetteer` from the field study | **GI-TOC Milxo gold-rush field study** — read for any stated coordinates, sketch map, or described distance/bearing from a named town. Prefer the study's own figure over a bare placename. | Depends on what the study states |

**Verification protocol per locality:**
1. Recover the cited source; extract any coordinate, sketch map, or relative description.
2. Resolve the placename against **two independent** authoritative gazetteers (GeoNames + NGA GNS) — agreement required before accepting.
3. If a source map exists, prefer `map_derived` (georeferenced against the gazetteer town as control) over a bare centroid.
4. Record `location_method`, `positional_uncertainty_m`, source provenance (`reference`, `knowledge_source`), and keep `provisional = true`.
5. **If steps 1–3 do not converge, leave `geom = NULL`, `location_method = 'none'`, and note the blocker.** Non-resolution is an acceptable, honest outcome.

> Region strings above are the sources' own descriptions used **only to scope the gazetteer search**. They are **not** coordinates and must not be treated as one. No lat/long is asserted in this document.

## Priority 3 — Regional map plates (context, not point targets)
- **Berbera Sheet 1:125,000 (1955)** and **Forman 1963 Bur photogeology**: full-map georeferencing (corner/graticule control points against a modern basemap). Value is lithology/context polygons, not a single point. Same status ladder; large map-scale uncertainty. Berbera Sheet doubles as control for Batalaleh.

## Explicitly out of scope here
- Enabling historical-occurrence **scoring** or any `TargetingEngine` change (unchanged; stays OFF).
- Inserting anything into `geo.mineral_occurrence`.
- Any production write — this document is preparation for an owner-approved, reviewed georeferencing session.
