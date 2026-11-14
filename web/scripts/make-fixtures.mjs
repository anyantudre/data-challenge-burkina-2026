// Generates the demo fixtures in public/fixtures/.
// Everything here is SYNTHETIC: a rectangular grid of fake units ("Région démo 01", ...)
// with made-up values. Nothing is derived from official statistics or real boundaries.
// It also mimics the v1 additions of the API contract: the `region13` level (fake former
// regions "R13_BFY01"...), and `fiche` / `audio` in unit cards (one synthetic tone, not speech).
// Usage: node scripts/make-fixtures.mjs
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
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

// Former regions (level `region13`): pairs of adjacent demo regions, opaque prefixed codes.
const regions13 = [];
for (let row = 0; row < ROWS; row++) {
  for (let half = 0; half < COLS / 2; half++) {
    const members = [regions[row * COLS + half * 2], regions[row * COLS + half * 2 + 1]];
    const w = BBOX.w + half * 2 * dx;
    const n = BBOX.n - row * dy;
    const k = regions13.length + 1;
    regions13.push({
      pcode: `R13_BFY${pad(k)}`,
      name: `Ancienne région démo ${pad(k)}`,
      members: new Set(members.map((m) => m.pcode)),
      geom: rect(w, n - dy, w + 2 * dx, n),
    });
  }
}
const region13Of = (regionPcode) => regions13.find((r) => r.members.has(regionPcode));

// Flag a few provinces as "estimated" (mimics the provinces split in 2025, whose values
// are moved from the former division by surface share).
for (const i of [3, 17, 30]) provinces[i].estimated = true;

function fc(features) {
  return { type: "FeatureCollection", features };
}
const geo = {
  region: fc(regions.map((r) => ({ type: "Feature", properties: { pcode: r.pcode, name: r.name }, geometry: r.geom }))),
  region13: fc(regions13.map((r) => ({ type: "Feature", properties: { pcode: r.pcode, name: r.name }, geometry: r.geom }))),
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

const northness = (c) => (c.cy - BBOX.s) / (BBOX.n - BBOX.s);
const eastness = (c) => (c.cx - BBOX.w) / (BBOX.e - BBOX.w);
const OBS = [2018, 2019, 2020, 2021, 2022, 2023];
const FC = [2024, 2025, 2026];
// smooth synthetic surface: higher in the north-east of the grid, slowly decreasing
const dropout = (c, t) => 6 + 9 * northness(c) + 3 * eastness(c) - 0.35 * t;

// `levels` lists where the indicator exists; `tbs_demo` exists for the former regions only,
// like the indicators of the official file published in the 13 former regions.
const indicators = [
  {
    id: "taux_abandon_demo",
    label: "Taux d'abandon scolaire (démo)",
    unit: "%",
    levels: ["region", "region13", "province", "commune"],
    observed: OBS,
    forecast: FC,
    higher_is_worse: true,
    f: dropout,
    noise: 1.6,
  },
  {
    id: "taux_abandon_filles_demo",
    label: "Taux d'abandon scolaire, filles (démo)",
    unit: "%",
    levels: ["region", "region13", "province"],
    observed: OBS,
    forecast: FC,
    higher_is_worse: true,
    f: (c, t) => dropout(c, t) + 1.2,
    noise: 1.6,
  },
  {
    id: "taux_abandon_garcons_demo",
    label: "Taux d'abandon scolaire, garçons (démo)",
    unit: "%",
    levels: ["region", "region13", "province"],
    observed: OBS,
    forecast: FC,
    higher_is_worse: true,
    f: (c, t) => dropout(c, t) - 1.1,
    noise: 1.6,
  },
  {
    id: "taux_redoublement_demo",
    label: "Taux de redoublement (démo)",
    unit: "%",
    levels: ["region13", "province"],
    observed: OBS,
    forecast: [],
    higher_is_worse: true,
    f: (c, t) => 4 + 6 * northness(c) - 0.2 * t,
    noise: 1,
  },
  {
    id: "taux_achevement_demo",
    label: "Taux d'achèvement du primaire (démo)",
    unit: "%",
    levels: ["region", "province", "commune"],
    observed: OBS,
    forecast: FC,
    higher_is_worse: false,
    f: (c, t) => 70 - 25 * northness(c) + 0.8 * t,
    noise: 4,
  },
  {
    id: "tbs_demo",
    label: "Taux brut de scolarisation (démo, 13 régions seulement)",
    unit: "%",
    levels: ["region13"],
    observed: OBS,
    forecast: [],
    higher_is_worse: false,
    f: (c, t) => 95 - 30 * northness(c) + 0.5 * t,
    noise: 3,
    max: 140,
  },
  {
    id: "eleves_par_maitre_demo",
    label: "Élèves par enseignant (démo)",
    unit: "élèves/enseignant",
    levels: ["region", "province", "commune"],
    observed: OBS,
    forecast: [],
    higher_is_worse: true,
    f: (c, t) => 38 + 14 * northness(c) - 0.4 * t,
    noise: 3,
    max: 200,
  },
  {
    id: "ecoles_fermees_demo",
    label: "Part d'écoles fermées (démo)",
    unit: "%",
    levels: ["region", "province"],
    observed: [2020, 2021, 2022, 2023],
    forecast: [2024, 2025],
    higher_is_worse: true,
    f: (c, t) => Math.max(0, 25 * northness(c) ** 2 + 1.5 * (t - 2)),
    noise: 2,
  },
  {
    id: "pdi_demo",
    label: "Personnes déplacées internes (démo)",
    unit: "personnes",
    levels: ["region", "province"],
    observed: [2022, 2023],
    forecast: [],
    higher_is_worse: true,
    f: (c, t) => 4000 * northness(c) ** 2 + 300 * t,
    noise: 500,
    max: 1e9,
    agg: "sum",
  },
];

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// Commune-level synthetic values, then aggregated upwards so the levels stay coherent.
const values = {}; // values[ind][level] = rows
for (const ind of indicators) {
  const years = [...ind.observed, ...ind.forecast];
  const max = ind.max ?? 100;
  const clamp = (x) => Math.min(max, Math.max(0, x));
  const agg = ind.agg === "sum" ? sum : mean;
  const round = ind.agg === "sum" ? Math.round : r2;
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
          value: round(v),
          lo: isF ? r2(clamp(v - h)) : null,
          hi: isF ? r2(clamp(v + h)) : null,
          kind: isF ? "forecast" : "observed",
          is_estimated: u.estimated === true,
        });
      }
    }
    return rows;
  };
  const of = (pred, y) => agg(communes.filter(pred).map((c) => communeVals.get(c.pcode).get(y)));
  values[ind.id] = {};
  if (ind.levels.includes("commune")) {
    values[ind.id].commune = makeRows(communes, (c, y) => communeVals.get(c.pcode).get(y));
  }
  if (ind.levels.includes("province")) {
    values[ind.id].province = makeRows(provinces, (p, y) => of((c) => c.province.pcode === p.pcode, y));
  }
  if (ind.levels.includes("region")) {
    values[ind.id].region = makeRows(regions, (r, y) => of((c) => c.region.pcode === r.pcode, y));
  }
  if (ind.levels.includes("region13")) {
    values[ind.id].region13 = makeRows(regions13, (r, y) => of((c) => r.members.has(c.region.pcode), y));
  }
}

// Unit cards keyed by pcode (the client serves /units/{pcode} from this map in demo mode).
const units = {};
const seriesFor = (level, pcode) => {
  const s = {};
  for (const ind of indicators) {
    const rows = values[ind.id][level];
    if (!rows) continue;
    const mine = rows.filter((r) => r.pcode === pcode);
    if (mine.length === 0) continue;
    s[ind.id] = mine.map(({ year, value, lo, hi, kind, is_estimated }) => ({ year, value, lo, hi, kind, is_estimated }));
  }
  return s;
};
for (const r of regions) {
  units[r.pcode] = {
    pcode: r.pcode, name: r.name, level: "region", parents: [],
    former: { region: region13Of(r.pcode).name },
    series: seriesFor("region", r.pcode),
  };
}
for (const r of regions13) {
  units[r.pcode] = {
    pcode: r.pcode, name: r.name, level: "region13", parents: [], former: null,
    series: seriesFor("region13", r.pcode),
  };
}

// `fiche`: fake risk class from the rank of the last forecast dropout value.
const lastValue = (pcode) => {
  const rows = values.taux_abandon_demo.province.filter((r) => r.pcode === pcode && r.value != null);
  return rows.length ? rows[rows.length - 1].value : null;
};
const ranked = provinces
  .map((p) => ({ pcode: p.pcode, v: lastValue(p.pcode) }))
  .filter((x) => x.v != null)
  .sort((a, b) => b.v - a.v);
const RISK = ["très élevé", "élevé", "modéré", "faible"];
const ficheOf = new Map(
  ranked.map((x, i) => [
    x.pcode,
    { risk_class: RISK[Math.floor((i * RISK.length) / ranked.length)], rank: i + 1, n: ranked.length },
  ]),
);

// `audio`: one province only, pointing at a synthetic tone (not speech).
const AUDIO_PCODE = provinces[0].pcode;

for (const p of provinces) {
  units[p.pcode] = {
    pcode: p.pcode, name: p.name, level: "province",
    parents: [{ level: "region", pcode: p.region.pcode, name: p.region.name }],
    former: { province: p.name, region: region13Of(p.region.pcode).name },
    series: seriesFor("province", p.pcode),
    ...(ficheOf.has(p.pcode) ? { fiche: ficheOf.get(p.pcode) } : {}),
    ...(p.pcode === AUDIO_PCODE
      ? {
          audio: {
            lang: "mos",
            url: `/fixtures/audio/${p.pcode}.wav`,
            text_fr: `[Démo] Texte d'exemple : résumé fictif pour ${p.name}. Le son est un simple bip synthétique.`,
            text_mos: "[Démo] Texte mooré fictif : emplacement réservé au résumé traduit.",
          },
        }
      : {}),
  };
}
for (const c of communes) {
  units[c.pcode] = {
    pcode: c.pcode, name: c.name, level: "commune",
    parents: [
      { level: "region", pcode: c.region.pcode, name: c.region.name },
      { level: "province", pcode: c.province.pcode, name: c.province.name },
    ],
    former: { province: c.province.name, region: region13Of(c.region.pcode).name },
    series: seriesFor("commune", c.pcode),
  };
}

const write = (rel, data) => {
  const p = join(OUT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data));
};

rmSync(join(OUT, "values"), { recursive: true, force: true });
write("health.json", { status: "ok", version: "0.1.0-demo" });
write(
  "indicators.json",
  indicators.map(({ id, label, unit, levels, observed, forecast, higher_is_worse }) => ({
    id, label, unit, levels, years: [...observed, ...forecast],
    source: "Données synthétiques de démonstration", higher_is_worse,
  })),
);
for (const level of ["region", "region13", "province", "commune"]) write(`geo/${level}.json`, geo[level]);
for (const ind of indicators) {
  for (const [level, rows] of Object.entries(values[ind.id])) {
    write(`values/${ind.id}/${level}.json`, { indicator: ind.id, level, rows });
  }
}
write("units.json", units);

// Synthetic audio: 1.5 s, 440 Hz sine with fades, 16 kHz mono 16-bit PCM WAV.
function toneWav(seconds = 1.5, hz = 440, rate = 16000) {
  const n = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  const fade = rate * 0.1;
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / fade, (n - i) / fade);
    buf.writeInt16LE(Math.round(0.25 * env * 32767 * Math.sin((2 * Math.PI * hz * i) / rate)), 44 + i * 2);
  }
  return buf;
}
rmSync(join(OUT, "audio"), { recursive: true, force: true });
mkdirSync(join(OUT, "audio"), { recursive: true });
writeFileSync(join(OUT, "audio", `${AUDIO_PCODE}.wav`), toneWav());

console.log(
  `fixtures: ${regions.length} regions, ${regions13.length} former regions, ${provinces.length} provinces, ${communes.length} communes`,
);
