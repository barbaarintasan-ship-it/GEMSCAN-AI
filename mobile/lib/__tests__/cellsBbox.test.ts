// cellsBbox — the H3-cells → map-box conversion that an offline area pack is
// sized from. Uses real h3-js (as the app does), so these assert genuine cell
// geometry, not a stub.
import { cellFor, cellCentre, cellsBbox } from "../geo/h3";

// A point in the Cal Madow / Erigavo area, Sanaag.
const LAT = 10.62;
const LNG = 47.37;

describe("cellsBbox", () => {
  test("a single cell yields an ordered box that contains the cell centre", () => {
    const cell = cellFor(LAT, LNG);
    const box = cellsBbox([cell]);
    expect(box).not.toBeNull();
    const [w, s, e, n] = box!;
    expect(e).toBeGreaterThan(w); // west < east
    expect(n).toBeGreaterThan(s); // south < north
    const { lat, lng } = cellCentre(cell);
    expect(lng).toBeGreaterThanOrEqual(w);
    expect(lng).toBeLessThanOrEqual(e);
    expect(lat).toBeGreaterThanOrEqual(s);
    expect(lat).toBeLessThanOrEqual(n);
  });

  test("more cells never shrink the box, and it encloses every centre", () => {
    const centre = cellFor(LAT, LNG);
    const spread = [centre, cellFor(LAT + 0.1, LNG + 0.1), cellFor(LAT - 0.1, LNG - 0.1)];
    const one = cellsBbox([centre])!;
    const many = cellsBbox(spread)!;
    expect(many[0]).toBeLessThanOrEqual(one[0]); // west no further east
    expect(many[1]).toBeLessThanOrEqual(one[1]); // south no further north
    expect(many[2]).toBeGreaterThanOrEqual(one[2]); // east no further west
    expect(many[3]).toBeGreaterThanOrEqual(one[3]); // north no further south
    for (const c of spread) {
      const { lat, lng } = cellCentre(c);
      expect(lng).toBeGreaterThanOrEqual(many[0]);
      expect(lng).toBeLessThanOrEqual(many[2]);
      expect(lat).toBeGreaterThanOrEqual(many[1]);
      expect(lat).toBeLessThanOrEqual(many[3]);
    }
  });

  test("unparseable cell ids are skipped rather than fatal", () => {
    const cell = cellFor(LAT, LNG);
    expect(cellsBbox(["not-a-cell", cell])).not.toBeNull();
    expect(cellsBbox(["not-a-cell"])).toBeNull();
    expect(cellsBbox([])).toBeNull();
  });
});
