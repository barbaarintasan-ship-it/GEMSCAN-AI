// Offline Area Pack — deliberately pull a whole area's map backdrop onto the
// phone BEFORE leaving signal, instead of relying on the opportunistic caching
// that only fills in ground already walked over (see tileCache.ts).
//
// WHAT THIS DOES AND DOES NOT COVER
// ---------------------------------
// The geological knowledge — units, faults, occurrences, terrain — is ALREADY
// offline: it ships in the bundled geo pack and the engine runs from it with or
// without a connection (tileCache.ts header; offlineGeoContext.ts). So the one
// thing a field phone can arrive at a no-signal mountain like Cal Madow WITHOUT
// is the raster backdrop: imagery, hillshade, roads, labels. That is exactly and
// only what an area pack pre-fetches. The manifest records which geo-pack version
// was active so a reviewer can confirm the geology coverage separately.
//
// This module is a thin orchestrator over tileCache.ts's tested primitives
// (tileCountFor / downloadMissing / pruneCache). The planning half is pure and
// unit-tested; the download half drives the same per-tile worker the live map
// already uses, so it inherits the 10 s per-tile timeout and cancellation.
import {
  CACHE_BUDGET_BYTES,
  TILE_SOURCE_IDS,
  type TileSourceId,
  tileCountFor,
  maxZoomFor,
  downloadMissing,
  pruneCache,
} from "./tileCache";

export type Bbox = [number, number, number, number];

/**
 * Rough bytes per 256×256 tile, per backdrop, for sizing a pack before any
 * download. Opportunistic field measurements against the Esri services: imagery
 * jpg ~28 KB, hillshade jpg ~18 KB, the two png overlays ~8 KB each. Estimates
 * only — the manifest reports tiles actually written, not these.
 */
export const AVG_TILE_BYTES: Record<TileSourceId, number> = {
  imagery: 28 * 1024,
  hillshade: 18 * 1024,
  roads: 8 * 1024,
  labels: 8 * 1024,
};

/**
 * Default zoom span for an area pack. z8 frames a whole mountain region for
 * orientation; z14 is close enough to tell a track from a dry watercourse while
 * still within every source's published depth. Deeper than this the tile count
 * (and disk) quadruples per level for detail nobody navigates a traverse by.
 */
export const DEFAULT_MIN_ZOOM = 8;
export const DEFAULT_MAX_ZOOM = 14;

export interface AreaPackZoomPlan {
  z: number;
  tiles: number;
}

export interface AreaPackSourcePlan {
  source: TileSourceId;
  zooms: AreaPackZoomPlan[];
  tiles: number;
  estBytes: number;
}

export interface AreaPackPlan {
  bbox: Bbox;
  minZoom: number;
  maxZoom: number;
  sources: AreaPackSourcePlan[];
  totalTiles: number;
  estBytes: number;
  budgetBytes: number;
  /** True when the pack alone would not fit the cache budget — shrink area, lower maxZoom, or drop overlays. */
  exceedsBudget: boolean;
}

export interface PlanOptions {
  minZoom?: number;
  maxZoom?: number;
  /** Which backdrops to include; defaults to all four. */
  sources?: TileSourceId[];
  budgetBytes?: number;
}

/**
 * Size an area pack without touching disk or network. Pure and deterministic:
 * the same bbox + options always yield the same plan, which is what the "142 MB
 * · 38,210 tiles" pre-flight estimate and the budget warning are read from.
 *
 * Each source is clamped to the zooms it actually publishes (`maxZoomFor`), so a
 * pack asked for z16 still stops hillshade at z15 rather than planning tiles the
 * service only answers with 404s.
 */
export function planAreaPack(bbox: Bbox, opts: PlanOptions = {}): AreaPackPlan {
  const reqMax = opts.maxZoom ?? DEFAULT_MAX_ZOOM;
  const reqMin = opts.minZoom ?? DEFAULT_MIN_ZOOM;
  // Normalise a reversed or nonsensical range rather than looping backwards.
  const minZoom = Math.max(1, Math.min(reqMin, reqMax));
  const maxZoom = Math.max(minZoom, reqMax);
  const sourceIds = opts.sources?.length ? opts.sources : TILE_SOURCE_IDS;
  const budgetBytes = opts.budgetBytes ?? CACHE_BUDGET_BYTES;

  const sources: AreaPackSourcePlan[] = sourceIds.map((source) => {
    const sourceMax = Math.min(maxZoom, maxZoomFor(source));
    const zooms: AreaPackZoomPlan[] = [];
    let tiles = 0;
    for (let z = minZoom; z <= sourceMax; z++) {
      const n = tileCountFor(bbox, z);
      zooms.push({ z, tiles: n });
      tiles += n;
    }
    return { source, zooms, tiles, estBytes: tiles * AVG_TILE_BYTES[source] };
  });

  const totalTiles = sources.reduce((a, s) => a + s.tiles, 0);
  const estBytes = sources.reduce((a, s) => a + s.estBytes, 0);
  return { bbox, minZoom, maxZoom, sources, totalTiles, estBytes, budgetBytes, exceedsBudget: estBytes > budgetBytes };
}

export interface AreaPackProgress {
  source: TileSourceId;
  z: number;
  /** Tiles newly written so far across the whole pack (already-cached tiles do not count). */
  tilesWritten: number;
  /** Total planned tiles — the denominator for a progress bar. */
  totalTiles: number;
  /** Estimated bytes written so far, from AVG_TILE_BYTES of each source. */
  bytesWritten: number;
}

export interface AreaPackManifest {
  bbox: Bbox;
  minZoom: number;
  maxZoom: number;
  sources: TileSourceId[];
  /** Tiles freshly downloaded this run (0 if everything was already cached). */
  tilesWritten: number;
  tilesPlanned: number;
  estBytes: number;
  /** Active geo-pack version at pack time, so geology coverage can be confirmed. */
  packVersion?: string;
  /** True if a cancel signal fired before every source/zoom finished. */
  cancelled: boolean;
  completedAt: string;
}

export interface DownloadOptions {
  /** Flip `cancelled` to true to stop between tiles; the manifest reports it. */
  signal?: { cancelled: boolean };
  onProgress?: (p: AreaPackProgress) => void;
  budgetBytes?: number;
  packVersion?: string;
  /** Injectable clock so a test need not depend on the wall clock. */
  now?: () => string;
}

/**
 * Pull the planned pack onto disk. Drives tileCache's own concurrent worker once
 * per (source, zoom), so a stalled tile cannot wedge the pack and a dropped
 * signal simply ends the run with a partial — honest — manifest. Already-cached
 * tiles are skipped by the worker, so re-running tops a pack up rather than
 * refetching it.
 *
 * Budget: tiles written here are the newest on disk, so a final `pruneCache`
 * evicts OLDER areas first and keeps this pack — unless the pack alone exceeds
 * the budget, which `planAreaPack().exceedsBudget` warns about up front.
 */
export async function downloadAreaPack(plan: AreaPackPlan, opts: DownloadOptions = {}): Promise<AreaPackManifest> {
  let tilesWritten = 0;
  let bytesWritten = 0;
  let cancelled = false;

  for (const s of plan.sources) {
    for (const zp of s.zooms) {
      if (opts.signal?.cancelled) { cancelled = true; break; }
      if (zp.tiles === 0) continue;
      await downloadMissing(plan.bbox, zp.z, s.source, {
        signal: opts.signal,
        max: zp.tiles,
        onProgress: () => {
          tilesWritten++;
          bytesWritten += AVG_TILE_BYTES[s.source];
          opts.onProgress?.({
            source: s.source,
            z: zp.z,
            tilesWritten,
            totalTiles: plan.totalTiles,
            bytesWritten,
          });
        },
      });
    }
    if (cancelled) break;
  }

  await pruneCache(opts.budgetBytes ?? plan.budgetBytes);

  return {
    bbox: plan.bbox,
    minZoom: plan.minZoom,
    maxZoom: plan.maxZoom,
    sources: plan.sources.map((s) => s.source),
    tilesWritten,
    tilesPlanned: plan.totalTiles,
    estBytes: plan.estBytes,
    packVersion: opts.packVersion,
    cancelled,
    completedAt: (opts.now ?? (() => new Date().toISOString()))(),
  };
}

/** Human-readable size for the pre-flight estimate and the "Ready offline" badge. */
export function formatPackBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${(bytes / 1024).toFixed(0)} KB`;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}
