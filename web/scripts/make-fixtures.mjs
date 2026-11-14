// Generates the demo fixtures in public/fixtures/.
// Everything here is SYNTHETIC: a rectangular grid of fake units ("Région démo 01", ...)
// with made-up values. Nothing is derived from official statistics or real boundaries.
// Usage: node scripts/make-fixtures.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "fixtures");

// Deterministic PRNG so fixtures are reproducible.
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(2026);
const r2 = (x) => Math.round(x * 100) / 100;
const r4 = (x) => Math.round(x * 10000) / 10000;

// Grid over an approximate bounding box (lon/lat). Purely illustrative.
const BBOX = { w: -5.4, e: 2.3, s: 9.5, n: 15.0 };
const COLS = 4;
const ROWS = 3;

function rect(w, s, e, n) {
  return {
    type: "Polygon",
    coordinates: [[[r4(w), r4(s)], [r4(e), r4(s)], [r4(e), r4(n)], [r4(w), r4(n)], [r4(w), r4(s)]]],
  };
}
const pad = (n) => String(n).padStart(2, "0");

const regions = [];
const provinces = [];
const communes = [];
const dx = (BBOX.e - BBOX.w) / COLS;
const dy = (BBOX.n - BBOX.s) / ROWS;
let ri = 0;
for (let row = 0; row < ROWS; row++) {
  for (let col = 0; col < COLS; col++) {
    ri++;
    const rw = BBOX.w + col * dx;
    const rn = BBOX.n - row * dy;
    const rcode = `BFZ${pad(ri)}`;
    const rname = `Région démo ${pad(ri)}`;
    const region = { pcode: rcode, name: rname, geom: rect(rw, rn - dy, rw + dx, rn), cx: rw + dx / 2, cy: rn - dy / 2 };
    regions.push(region);
    let pi = 0;
    for (let pr = 0; pr < 2; pr++) {
      for (let pc = 0; pc < 2; pc++) {
        pi++;
        const pw = rw + (pc * dx) / 2;
        const pn = rn - (pr * dy) / 2;
        const pcode = `${rcode}${pad(pi)}`;
        const pname = `Province démo ${pad(ri)}-${pi}`;
        provinces.push({ pcode, name: pname, region, geom: rect(pw, pn - dy / 2, pw + dx / 2, pn) });
        let ci = 0;
        for (let cr = 0; cr < 2; cr++) {
          for (let cc = 0; cc < 2; cc++) {
            ci++;
            const cw = pw + (cc * dx) / 4;
            const cn = pn - (cr * dy) / 4;
            communes.push({
              pcode: `${pcode}${pad(ci)}`,
              name: `Commune démo ${pad(ri)}-${pi}-${ci}`,
              region,
              province: { pcode, name: pname },
              geom: rect(cw, cn - dy / 4, cw + dx / 4, cn),
              cx: cw + dx / 8,
              cy: cn - dy / 8,
            });
          }
        }
      }
    }
  }
}

// Flag a few provinces as "estimated" (mimics the provinces split in 2025, whose values
// are moved from the former division by surface share).
for (const i of [3, 17, 30]) provinces[i].estimated = true;

function fc(features) {
  return { type: "FeatureCollection", features };
}
const geo = {
  region: fc(regions.map((r) => ({ type: "Feature", properties: { pcode: r.pcode, name: r.name }, geometry: r.geom }))),
  province: fc(
    provinces.map((p) => ({
      type: "Feature",
      properties: { pcode: p.pcode, name: p.name, adm1_pcode: p.region.pcode, adm1_name: p.region.name },
      geometry: p.geom,
    })),
  ),
  commune: fc(
    communes.map((c) => ({
      type: "Feature",
      properties: {
        pcode: c.pcode,
        name: c.name,
        adm1_pcode: c.region.pcode,
        adm1_name: c.region.name,
        adm2_pcode: c.province.pcode,
        adm2_name: c.province.name,
      },
      geometry: c.geom,
    })),
  ),
};

const indicators = [
  {
    id: "taux_abandon_demo",
    label: "Taux d'abandon scolaire (démo)",
    unit: "%",
    levels: ["region", "province", "commune"],
    observed: [2018, 2019, 2020, 2021, 2022, 2023],
    forecast: [2024, 2025, 2026],
    higher_is_worse: true,
    // smooth synthetic surface: higher in the north-east of the grid, slowly decreasing
    f: (c, t) => 6 + 9 * ((c.cy - BBOX.s) / (BBOX.n - BBOX.s)) + 3 * ((c.cx - BBOX.w) / (BBOX.e - BBOX.w)) - 0.35 * t,
    noise: 1.6,
  },
  {
    id: "taux_achevement_demo",
    label: "Taux d'achèvement du primaire (démo)",
    unit: "%",
    levels: ["region", "province", "commune"],
    observed: [2018, 2019, 2020, 2021, 2022, 2023],
    forecast: [2024, 2025, 2026],
    higher_is_worse: false,
    f: (c, t) => 70 - 25 * ((c.cy - BBOX.s) / (BBOX.n - BBOX.s)) + 0.8 * t,
    noise: 4,
  },
  {
    id: "ecoles_fermees_demo",
    label: "Part d'écoles fermées (démo)",
    unit: "%",
    levels: ["region", "province"],
    observed: [2020, 2021, 2022, 2023],
    forecast: [2024, 2025],
    higher_is_worse: true,
    f: (c, t) => Math.max(0, 25 * ((c.cy - BBOX.s) / (BBOX.n - BBOX.s)) ** 2 + 1.5 * (t - 2)),
    noise: 2,
  },
];

const clamp = (x) => Math.min(100, Math.max(0, x));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Commune-level synthetic values, then aggregated upwards so the levels stay coherent.
const values = {}; // values[ind][level] = rows
for (const ind of indicators) {
  const years = [...ind.observed, ...ind.forecast];
  const communeVals = new Map(); // pcode -> year -> value
  for (const c of communes) {
    const offset = (rand() - 0.5) * ind.noise * 2;
    const byYear = new Map();
    years.forEach((y, t) => byYear.set(y, clamp(ind.f(c, t) + offset + (rand() - 0.5) * ind.noise)));
    communeVals.set(c.pcode, byYear);
  }
  const lastObs = ind.observed[ind.observed.length - 1];
  const makeRows = (units, valueOf) => {
    const rows = [];
    for (const u of units) {
      // a few gaps so the "pas de donnée" class is exercised
      const missingAll = rand() < 0.03;
      for (const y of years) {
        if (missingAll || rand() < 0.02) continue;
        const v = valueOf(u, y);
        const isF = y > lastObs;
        const h = isF ? (y - lastObs) * 0.12 * Math.max(v, 3) : 0;
        rows.push({
          pcode: u.pcode,
          year: y,
          value: r2(v),
          lo: isF ? r2(clamp(v - h)) : null,
          hi: isF ? r2(clamp(v + h)) : null,
          kind: isF ? "forecast" : "observed",
          is_estimated: u.estimated === true,
        });
      }
    }
    return rows;
  };
  values[ind.id] = {};
  if (ind.levels.includes("commune")) {
    values[ind.id].commune = makeRows(communes, (c, y) => communeVals.get(c.pcode).get(y));
  }
  values[ind.id].province = makeRows(provinces, (p, y) =>
    mean(communes.filter((c) => c.province.pcode === p.pcode).map((c) => communeVals.get(c.pcode).get(y))),
  );
  values[ind.id].region = makeRows(regions, (r, y) =>
    mean(communes.filter((c) => c.region.pcode === r.pcode).map((c) => communeVals.get(c.pcode).get(y))),
  );
}

// Unit cards keyed by pcode (the client serves /units/{pcode} from this map in demo mode).
const units = {};
const seriesFor = (level, pcode) => {
  const s = {};
  for (const ind of indicators) {
    const rows = values[ind.id][level];
    if (!rows) continue;
    s[ind.id] = rows.filter((r) => r.pcode === pcode).map(({ year, value, lo, hi, kind, is_estimated }) => ({ year, value, lo, hi, kind, is_estimated }));
  }
  return s;
};
for (const r of regions) {
  units[r.pcode] = {
    pcode: r.pcode, name: r.name, level: "region", parents: [],
    former: { region: `Ancien nom démo ${r.pcode.slice(-2)}` },
    series: seriesFor("region", r.pcode),
  };
}
for (const p of provinces) {
  units[p.pcode] = {
    pcode: p.pcode, name: p.name, level: "province",
    parents: [{ level: "region", pcode: p.region.pcode, name: p.region.name }],
    former: { province: p.name, region: `Ancien nom démo ${p.region.pcode.slice(-2)}` },
    series: seriesFor("province", p.pcode),
  };
}
for (const c of communes) {
  units[c.pcode] = {
    pcode: c.pcode, name: c.name, level: "commune",
    parents: [
      { level: "region", pcode: c.region.pcode, name: c.region.name },
      { level: "province", pcode: c.province.pcode, name: c.province.name },
    ],
    former: { province: c.province.name, region: `Ancien nom démo ${c.region.pcode.slice(-2)}` },
    series: seriesFor("commune", c.pcode),
  };
}

const write = (rel, data) => {
  const p = join(OUT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data));
};

write("health.json", { status: "ok", version: "0.1.0-demo" });
write(
  "indicators.json",
  indicators.map(({ id, label, unit, levels, observed, forecast, higher_is_worse }) => ({
    id, label, unit, levels, years: [...observed, ...forecast],
    source: "Données synthétiques de démonstration", higher_is_worse,
  })),
);
for (const level of ["region", "province", "commune"]) write(`geo/${level}.json`, geo[level]);
for (const ind of indicators) {
  for (const [level, rows] of Object.entries(values[ind.id])) {
    write(`values/${ind.id}/${level}.json`, { indicator: ind.id, level, rows });
  }
}
write("units.json", units);
console.log(`fixtures: ${regions.length} regions, ${provinces.length} provinces, ${communes.length} communes`);
