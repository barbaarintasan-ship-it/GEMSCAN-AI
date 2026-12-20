// Offline Area Pack — the planning maths that sizes a pre-trip download, and the
// orchestration that aggregates tileCache's per-tile worker into one pack.
//
// The plan half is pure, so it is exercised directly. The download half is driven
// against a mocked tileCache (the real Web Mercator helpers kept, the filesystem
// worker stubbed) so the aggregation, cancellation and manifest can be asserted
// without a device.
import {
  planAreaPack,
  downloadAreaPack,
  formatPackBytes,
  AVG_TILE_BYTES,
  DEFAULT_MAX_ZOOM,
  type Bbox,
} from "../geo/offlineAreaPack";
import { maxZoomFor } from "../geo/tileCache";

jest.mock("../geo/tileCache", () => {
  const actual = jest.requireActual("../geo/tileCache");
  return {
    ...actual,
    // Stub only the disk-touching primitives; keep the real tile maths so the
    // plan the orchestrator consumes is computed exactly as in production.
    downloadMissing: jest.fn(
      async (_bbox: unknown, _z: unknown, _source: unknown, opts: any): Promise<number> => {
        const n = opts?.max ?? 0;
        let written = 0;
        for (let i = 0; i < n; i++) {
          if (opts?.signal?.cancelled) break;
          opts?.onProgress?.({});
          written++;
        }
        return written;
      },
    ),
    pruneCache: jest.fn(async (): Promise<number> => 0),
  };
});

// A box around the Cal Madow / Erigavo area in Sanaag: [west, south, east, north].
const CAL_MADOW: Bbox = [47.0, 10.6, 47.6, 11.1];

describe("planAreaPack", () => {
  test("a deeper zoom span plans more tiles than a shallow one", () => {
    const shallow = planAreaPack(CAL_MADOW, { minZoom: 8, maxZoom: 10 });
    const deep = planAreaPack(CAL_MADOW, { minZoom: 8, maxZoom: 13 });
    expect(deep.totalTiles).toBeGreaterThan(shallow.totalTiles);
    expect(deep.estBytes).toBeGreaterThan(shallow.estBytes);
  });

  test("within a source the deepest zoom holds at least as many tiles as the shallowest", () => {
    const plan = planAreaPack(CAL_MADOW, { minZoom: 8, maxZoom: 14, sources: ["imagery"] });
    const zooms = plan.sources[0].zooms;
    expect(zooms[zooms.length - 1].tiles).toBeGreaterThanOrEqual(zooms[0].tiles);
  });

  test("totals reconcile with the per-source and per-zoom breakdown", () => {
    const plan = planAreaPack(CAL_MADOW, { minZoom: 8, maxZoom: 12 });
    const sumSources = plan.sources.reduce((a, s) => a + s.tiles, 0);
    expect(plan.totalTiles).toBe(sumSources);
    for (const s of plan.sources) {
      expect(s.tiles).toBe(s.zooms.reduce((a, z) => a + z.tiles, 0));
      expect(s.estBytes).toBe(s.tiles * AVG_TILE_BYTES[s.source]);
    }
  });

  test("fewer sources plan fewer tiles", () => {
    const one = planAreaPack(CAL_MADOW, { sources: ["imagery"] });
    const all = planAreaPack(CAL_MADOW);
    expect(all.totalTiles).toBeGreaterThan(one.totalTiles);
  });

  test("each source is clamped to the zooms it actually publishes", () => {
    // Ask deeper than hillshade publishes (15); imagery goes to 17.
    const plan = planAreaPack(CAL_MADOW, { minZoom: 8, maxZoom: 17 });
    for (const s of plan.sources) {
      const deepest = Math.max(...s.zooms.map((z) => z.z));
      expect(deepest).toBeLessThanOrEqual(maxZoomFor(s.source));
    }
  });

  test("flags a pack that would not fit the cache budget", () => {
    const tiny = planAreaPack(CAL_MADOW, { budgetBytes: 1 });
    expect(tiny.exceedsBudget).toBe(true);
    const huge = planAreaPack(CAL_MADOW, { budgetBytes: 10 * 1024 ** 3 });
    expect(huge.exceedsBudget).toBe(false);
  });

  test("a reversed zoom range is normalised rather than looping empty", () => {
    const plan = planAreaPack(CAL_MADOW, { minZoom: 14, maxZoom: 8 });
    expect(plan.maxZoom).toBeGreaterThanOrEqual(plan.minZoom);
    expect(plan.totalTiles).toBeGreaterThan(0);
  });

  test("defaults to the field zoom span when unspecified", () => {
    const plan = planAreaPack(CAL_MADOW);
    expect(plan.maxZoom).toBe(DEFAULT_MAX_ZOOM);
  });
});

describe("downloadAreaPack", () => {
  test("aggregates every planned tile into the manifest", async () => {
    const plan = planAreaPack(CAL_MADOW, { minZoom: 8, maxZoom: 11, sources: ["imagery", "roads"] });
    const seen: number[] = [];
    const manifest = await downloadAreaPack(plan, {
      onProgress: (p) => seen.push(p.tilesWritten),
      now: () => "2026-12-20T00:00:00.000Z",
    });
    expect(manifest.tilesWritten).toBe(plan.totalTiles);
    expect(manifest.tilesPlanned).toBe(plan.totalTiles);
    expect(manifest.cancelled).toBe(false);
    expect(manifest.sources).toEqual(["imagery", "roads"]);
    expect(manifest.completedAt).toBe("2026-12-20T00:00:00.000Z");
    // Progress is monotonic and ends at the total.
    expect(seen[seen.length - 1]).toBe(plan.totalTiles);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });

  test("estimated bytes written track the per-source averages", async () => {
    const plan = planAreaPack(CAL_MADOW, { minZoom: 8, maxZoom: 10, sources: ["imagery"] });
    let last = 0;
    const manifest = await downloadAreaPack(plan, { onProgress: (p) => (last = p.bytesWritten) });
    expect(last).toBe(manifest.tilesWritten * AVG_TILE_BYTES.imagery);
  });

  test("a signal already cancelled stops before any tile and says so", async () => {
    const plan = planAreaPack(CAL_MADOW, { minZoom: 8, maxZoom: 12 });
    const manifest = await downloadAreaPack(plan, { signal: { cancelled: true } });
    expect(manifest.cancelled).toBe(true);
    expect(manifest.tilesWritten).toBe(0);
  });

  test("records the active geo-pack version for coverage review", async () => {
    const plan = planAreaPack(CAL_MADOW, { minZoom: 8, maxZoom: 9, sources: ["imagery"] });
    const manifest = await downloadAreaPack(plan, { packVersion: "1.5.3" });
    expect(manifest.packVersion).toBe("1.5.3");
  });
});

describe("formatPackBytes", () => {
  test("scales bytes to a human unit", () => {
    expect(formatPackBytes(512)).toBe("512 B");
    expect(formatPackBytes(200 * 1024)).toBe("200 KB");
    expect(formatPackBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatPackBytes(140 * 1024 * 1024)).toBe("140 MB");
    expect(formatPackBytes(2 * 1024 ** 3)).toBe("2.0 GB");
  });
});
