# Field-Trip Readiness Plan — Cal Madow / Sanaag Expedition

**Prepared 2026-12-20 · branch `perf/boot-freeze`.** Design/spec only — no code written yet. Grounded in the modules named per feature (verified to exist in `mobile/lib`), not invented.

## Context — what a real Cal Madow / Sanaag trip demands
- **No connectivity.** Cal Madow is a remote mountain range in Sanaag; expect zero signal for days. Anything the engine needs at the outcrop must already be on the device.
- **Multi-day, rugged, off-road.** Steep terrain, limited charging, long walking tracks between vehicle and outcrop.
- **Current baseline (verified):** tiles are cached *opportunistically* while a signal exists (`tileCache.ts`), evidence is captured offline and synced later (`lib/sync/*`), GeoContext runs offline from an activated pack (`offlineGeoContext.ts`, 10 km radius). **AI assessment is server-side** (`lib/sync/pullAnalysis.ts`) — no interpretation in the field until back on signal.

The two hard edges for this trip: (1) nothing is *deliberately* pre-downloaded for a chosen area before leaving signal; (2) no field-side interpretation offline. F1 and F2 below close exactly those.

---

## F1 — Offline Area Pack (pre-trip download) · **PRIORITY 1**
One deliberate action before leaving wifi: "Prepare **{area}** for offline" → everything the map/engine needs for that bounding box is on the phone.

**Current state (primitives already exist):**
- `tileCache.ts`: `tilesFor(bbox, z)`, `padBbox()`, `zoomForResolution()`, `downloadMissing(tiles)`, `cachedTiles()`, `cacheSize()`, `pruneCache(budget)`, `CACHE_BUDGET_BYTES`.
- `offlineGeoContext.ts`: builds the engine from the activated pack's data (no network).
- `packGateway.ts` / `packStore.ts`: bundled geo pack (currently 1.5.3).
- MRDS occurrences + terrain cells are already in the pack / queryable.

**What to build (orchestration + UI — the logic primitives exist):**
1. `lib/geo/offlineAreaPack.ts` — an orchestrator:
   - Input: `bbox` (from the mission area or a drawn box) + target detail (derive zoom range via `zoomForResolution`, e.g. z10–z15 for the area, higher around planned waypoints).
   - Compute the full tile set across zoom levels (`tilesFor` per z), dedupe, size-estimate.
   - `downloadMissing()` with a bounded concurrency worker (reuse the existing timeout/worker pattern) and a **progress callback** (tiles done / total, bytes).
   - Prefetch + persist: GeoContext cells for the bbox, MRDS occurrences in-bbox, terrain cells, ensure the active pack is resident.
   - Write an **area-pack manifest** (bbox, zooms, counts, bytes, timestamp, pack version) so the UI can show "Ready offline · 142 MB · pack 1.5.3 · 2026-12-20".
2. Storage management: respect `CACHE_BUDGET_BYTES`; warn + offer `pruneCache()` of other areas if over budget; let the user delete a pack after the trip.
3. UI: a "Prepare for offline" button on the mission/area screen → size estimate → progress → "Ready offline" badge. A **pre-flight checklist** card ("Tiles ✓ · GeoContext ✓ · Occurrences ✓ · Pack ✓").

**Effort:** M (≈2–4 days). **Risk:** low — builds on tested primitives; main care is storage budget + download resilience (the 10 s tile timeout already exists). **Tests:** pure tile-set computation, manifest math, budget/prune logic are all unit-testable without a device.

---

## F2 — Offline Field Assessment (no-server guidance) · **PRIORITY 2**
At the outcrop with no signal, give the geologist *interpretation now*, not just capture.

**Current state:** `fieldAdvice(input): Advice[]` in `lib/geo/fieldAdvice.ts` is already a **pure, synchronous** function (walkable radius, drainage-near, steep-slope, evidence-nearby thresholds). It needs no network — it already works offline. `commodityModel.ts`, `evidenceCoverage.ts`, `evidenceRoles.ts` are also local.

**What to build:**
- Feed `fieldAdvice()` the **commodity profile** (`commodityModel.ts`) for the mission's target commodity + the **evidence coverage** (`evidenceCoverage.ts`) of what's been captured so far, and emit, offline:
  - a **commodity-specific field checklist** ("for Au here, you still need: fresh-surface photo, vein-width, host-lithology") — this is the Phase 17 checklist run client-side;
  - "**what's missing**" coverage (reuse the "do not hide missing data" discipline);
  - a provisional, rule-based prospectivity hint clearly labelled **"field estimate — full AI review on sync."**
- Keep the hard rule: **confidence/scoring still come from the validated engine, never fabricated**, and the full AI Senior-Geologist assessment still runs server-side on sync (`pullAnalysis.ts`). This is guidance, not a verdict.

**Effort:** S–M (≈1–3 days). **Risk:** low — extends a pure function; no engine-core change.

---

## F3 — Terrain, Elevation & Return-to-Start Navigation · **PRIORITY 3 (safety)**
Cal Madow is steep; getting back to the vehicle matters.

**Current state:** `useWalkingTrack.ts` already records `altitudeM`, `distanceM`, `averageSpeedMps`, breadcrumb points. `terrainPrior.ts` / `terrainIndex.ts` / `roadFactor.ts` carry slope/terrain. `useAwakeWhileExploring.ts` keeps screen awake.

**What to build:**
- **Elevation profile** of the walked track + current elevation/gain (data already captured, just surface it).
- **Slope overlay** on the map from the terrain cells (flag `STEEP_SLOPE_DEG` 25°+ zones — threshold already in `fieldAdvice.ts`).
- **"Return to start / vehicle"**: a persistent bearing + straight-line distance back to the track origin (or a pinned vehicle waypoint), visible offline. Pure geometry over the breadcrumb.

**Effort:** S–M. **Risk:** low.

---

## F4 — Low-Power Multi-Day Field Mode · **PRIORITY 4**
Survive days on limited charging.

**Current state:** `useAwakeWhileExploring.ts` (keep-awake), GPS sampling in the track recorder (`lib/field/trackRecorder.ts`), tile worker.

**What to build:** a "**Field power-saver**" toggle that: lowers GPS sample cadence (coarser track; the `trackRecorder` already has a `stationary` noise-gate state to lean on), dims/low-FPS map, pauses background tile downloads (everything's already in the F1 pack anyway), and shows a battery-aware banner. All additive.

**Effort:** S. **Risk:** low.

---

## F5 — Georeference the Mait gold record (Sanaag) · **DATA, trip-relevant**
The historical **Mait gold occurrence** (Sanaag, Erigavo district) sits in your trip region but has `geom = NULL`, so it never shows on the map. Gazetteer-resolving it (town-level) puts a historical gold reference on your Cal Madow map.

This is a **data + owner-approval** step, not code — fully prepared (sourced coordinate, method, uncertainty, exact reviewable SQL) in **`docs/geo/MAIT_GOLD_GEOREFERENCING_PREP.md`**. It writes **only** to `geo.historical_mineral_record` (never to `geo.mineral_occurrence`, never to any scoring path), per the `HISTORICAL_GEOREFERENCING_PLAN.md` guardrails.

---

## Suggested build order for this trip
1. **F1 Offline Area Pack** — without it, nothing else works at the outcrop. (M)
2. **F5 Mait georeferencing** — one reviewed SQL; immediate map value in your exact region. (owner approval)
3. **F2 Offline Field Assessment** — interpretation in the field. (S–M)
4. **F3 Return-to-start + elevation** — safety. (S–M)
5. **F4 Power-saver** — multi-day endurance. (S)

All five are additive and touch no engine-core invariant (`prospectivityEvidence.ts`, the historical firewall, the scoring path). Each should be implemented **and exercised on-device** before the trip — the specs above are ready to turn into PRs.
