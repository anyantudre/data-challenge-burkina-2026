"use client";

// Leaflet choropleth without a basemap: white ground, tight fit on the country, zoom kept
// (useful for 351 communes). Loaded through next/dynamic with ssr:false (see Atlas.tsx).
// Geometry is mounted once per level; year/indicator changes only call setStyle().
// Panes, bottom to top: country outline, units (fills, thin white rules), estimated units (dashed outline),
// parent boundaries (regions over provinces, provinces over communes), highlight (assistant and tools,
// hover, selection), labels (selected unit, highlighted units, top of the ranking).
// Every unit is focusable (Tab), Enter or Space selects it, Shift adds it to the comparison basket.
// Around the map, a frame (double rule, graticule, graduations in the margin, scale bar) and three
// rounded tools (zoom in, zoom out, fit). On a year change the map « se relève »: outlines traced
// north to south, then the classes of the new year laid from the weakest to the strongest, labels
// last (reduced motion: the new year at once).
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer, Pane, useMap } from "react-leaflet";
import { CornersOut, Minus, Plus } from "@phosphor-icons/react";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import L from "leaflet";
import { api } from "@/lib/api";
import { classOf, colorFor, FLAGGED_FILL, isRiskIndicator, NO_DATA_FILL, PENDING_FILL, RISK_LABELS, riskOfRow, UNEVALUABLE_FILL, type Classes } from "@/lib/classify";
import { fmt, schoolYear } from "@/lib/format";
import { useT, type Translator } from "@/lib/i18n";
import { fitCountry, scanRasterize, shapeFrom, type FitShape, type Rasterize, type Rect as FitRect } from "@/lib/mapFit";
import { fitPadding, onSheetChange, revealAboveSheet, sheetCover } from "@/lib/sheet";
import type { GeoLevel, Indicator, Level, UnitProperties, ValueRow } from "@/lib/types";
import s from "./map.module.css";

// Phones: pixels of map to keep above the bottom sheet for a framing (chips 64 + 96 + margin 24)
// and for a selected unit (margins 40 + 96 + 40), else the page scrolls to the map.
const FOCUS_NEED = 184;
const SELECT_NEED = 176;

export interface ChoroplethMapProps {
  geo: GeoLevel | null;
  level: Level;
  indicator: Indicator | null;
  year: number | null;
  valueByPcode: Map<string, ValueRow>;
  classes: Classes | null;
  selected: string | null;
  onSelect: (pcode: string) => void;
  /** Shift + click (or Shift + Enter): add the unit to the comparison basket. */
  onAddToBasket?: (pcode: string) => void;
  /** Unit hovered in the ranking or the top-3 line (linked hover); the map outlines it. */
  hovered?: string | null;
  /** Called with the pcode under the pointer, null when it leaves. */
  onHover?: (pcode: string | null) => void;
  /** Forecast school year (2024 = 2024/25), null when the indicator is not forecast at this level. */
  forecastYear?: number | null;
  /** Forecast rows of that year, per pcode. */
  forecastRows?: Map<string, ValueRow>;
  /** Units outlined in ink (assistant, tools). */
  highlighted?: ReadonlySet<string>;
  /** Units outside the selection or the filter: warm grey dots, never a shade of the blue ramp. */
  dimmed?: ReadonlySet<string>;
  /** Units the active filter cannot evaluate (hatched « non évaluable »). */
  unevaluable?: ReadonlySet<string>;
  /** Changes when the map should fit its bounds to `fitTo`. */
  fitKey?: string | null;
  fitTo?: string[];
  /** Units labelled permanently (at most 8). */
  labels?: string[];
  /** Values with a note are hatched unless true. */
  showFlagged?: boolean;
  /** Values not arrived yet: neutral fill, no « no data » hatch. */
  pending?: boolean;
  /** Units of the comparison basket (said in the accessible name of each unit). */
  basket?: readonly string[];
  /** Zoom factor against the automatic framing (1 while the map keeps it), after each zoom. */
  onZoom?: (factor: number) => void;
  /** Sources of the drawing, set on the plate beside the scale bar. */
  attribution?: string;
}

type UnitFeature = Feature<Geometry, UnitProperties>;

// Colours are tokens of globals.css (palette P3), so the map follows the theme.
const INK = "var(--map-select)";
const INK_2 = "var(--ink-2)";
const GROUND = "var(--map-bg)";
const OUTLINE = "var(--map-stroke)";
/** Assistant and tool highlights: the interaction accent, blue and orange staying for the data. */
const ACCENT = "var(--accent)";
const SVG_NS = "http://www.w3.org/2000/svg";
const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Parent boundaries drawn over a level: regions over provinces, provinces over communes. */
const PARENT: Partial<Record<Level, { level: Level; weight: number }>> = {
  province: { level: "region", weight: 1.2 },
  commune: { level: "province", weight: 0.9 },
};
const parentGeo = new Map<Level, Promise<GeoLevel | null>>();
function loadParent(level: Level): Promise<GeoLevel | null> {
  let p = parentGeo.get(level);
  if (!p) {
    p = api
      .geo(level)
      .then((r) => r.data)
      .catch(() => {
        parentGeo.delete(level);
        return null;
      });
    parentGeo.set(level, p);
  }
  return p;
}

/** Reference zoom of the projected shape used by the fit. */
const FIT_Z0 = 8;

/** The units of a level as rings in pixels at FIT_Z0. */
function fitShapeOf(geo: GeoLevel, map: L.Map): FitShape {
  const ring = (coords: number[][]) => {
    const out = new Float64Array(coords.length * 2);
    coords.forEach((c, i) => {
      const p = map.project(L.latLng(c[1], c[0]), FIT_Z0);
      out[2 * i] = p.x;
      out[2 * i + 1] = p.y;
    });
    return out;
  };
  const polys: Float64Array[][] = [];
  for (const f of geo.features) {
    const g = f.geometry;
    if (g.type === "Polygon") polys.push(g.coordinates.map(ring));
    else if (g.type === "MultiPolygon") for (const p of g.coordinates) polys.push(p.map(ring));
  }
  return shapeFrom(polys, FIT_Z0);
}

/** Canvas fill of the shape (antialiased edges count as covered), scanline fill without a canvas. */
let fitCanvas: HTMLCanvasElement | null = null;
const canvasRasterize: Rasterize = (shape, scale, cell) => {
  const s = scale / cell;
  const cols = Math.ceil((shape.maxX - shape.minX) * s) + 1;
  const rows = Math.ceil((shape.maxY - shape.minY) * s) + 1;
  fitCanvas ??= document.createElement("canvas");
  const ctx = fitCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return scanRasterize(shape, scale, cell);
  fitCanvas.width = cols;
  fitCanvas.height = rows;
  ctx.setTransform(s, 0, 0, s, -shape.minX * s, -shape.minY * s);
  ctx.fillStyle = "#000";
  for (const rings of shape.polys) {
    ctx.beginPath();
    for (const r of rings) {
      ctx.moveTo(r[0], r[1]);
      for (let i = 2; i < r.length; i += 2) ctx.lineTo(r[i], r[i + 1]);
      ctx.closePath();
    }
    ctx.fill("evenodd");
  }
  const px = ctx.getImageData(0, 0, cols, rows).data;
  const data = new Uint8Array(cols * rows);
  for (let i = 0; i < data.length; i++) data[i] = px[4 * i + 3] > 0 ? 1 : 0;
  return { cols, rows, cell, data };
};

/** Rectangle of an element in the coordinates of the map box. */
function rectIn(el: Element, box: DOMRect): FitRect | null {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return { x0: r.left - box.left, y0: r.top - box.top, x1: r.right - box.left, y1: r.bottom - box.top };
}

/** Width of a permanent label (font of .label and .labelSel), its value included. */
let labelCtx: CanvasRenderingContext2D | null | undefined;
function labelWidth(text: string, sel: boolean): number {
  if (labelCtx === undefined) labelCtx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  if (labelCtx) {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-text") || "Arial, sans-serif";
    labelCtx.font = `${sel ? 700 : 600} ${sel ? 13 : 12}px ${family}`;
    return labelCtx.measureText(text).width + 10;
  }
  return text.length * 7 + 10;
}

function esc(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Patterns of the overlay SVG, told apart in greyscale: no data = one light diagonal hatch;
 * flagged value = dark cross-hatch. « Not evaluable » is a flat tint with a dotted outline.
 */
const DIMMED_ID = "dimmed-dots";
const DIMMED_FILL = `url(#${DIMMED_ID})`;
const PATTERNS: { id: string; stroke: string; bg: string; angle: number; cross?: boolean }[] = [
  { id: "nodata-hatch", stroke: "var(--nodata-line)", bg: "var(--nodata-bg)", angle: 45 },
  { id: "flagged-hatch", stroke: "var(--flag-line)", bg: "var(--flag-bg)", angle: 45, cross: true },
];

function ensurePatterns(map: L.Map) {
  const svg = map.getPanes().overlayPane.querySelector("svg");
  if (!svg) return;
  const ns = "http://www.w3.org/2000/svg";
  const defs = svg.querySelector("defs") ?? svg.insertBefore(document.createElementNS(ns, "defs"), svg.firstChild);
  for (const p of PATTERNS) {
    if (defs.querySelector(`#${p.id}`)) continue;
    const pattern = document.createElementNS(ns, "pattern");
    pattern.setAttribute("id", p.id);
    pattern.setAttribute("patternUnits", "userSpaceOnUse");
    pattern.setAttribute("width", "6");
    pattern.setAttribute("height", "6");
    pattern.setAttribute("patternTransform", `rotate(${p.angle})`);
    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("width", "6");
    bg.setAttribute("height", "6");
    bg.setAttribute("fill", p.bg);
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", "0");
    line.setAttribute("y1", "0");
    line.setAttribute("x2", "0");
    line.setAttribute("y2", "6");
    line.setAttribute("stroke", p.stroke);
    line.setAttribute("stroke-width", "1.4");
    pattern.append(bg, line);
    if (p.cross) {
      const across = document.createElementNS(ns, "line");
      across.setAttribute("x1", "0");
      across.setAttribute("y1", "0");
      across.setAttribute("x2", "6");
      across.setAttribute("y2", "0");
      across.setAttribute("stroke", p.stroke);
      across.setAttribute("stroke-width", "1.2");
      pattern.append(across);
    }
    defs.appendChild(pattern);
  }
  // Outside the selection or the filter: small warm grey dots on an off-white ground.
  if (!defs.querySelector(`#${DIMMED_ID}`)) {
    const pattern = document.createElementNS(ns, "pattern");
    pattern.setAttribute("id", DIMMED_ID);
    pattern.setAttribute("patternUnits", "userSpaceOnUse");
    pattern.setAttribute("width", "6");
    pattern.setAttribute("height", "6");
    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("width", "6");
    bg.setAttribute("height", "6");
    bg.setAttribute("fill", "var(--dim-bg)");
    const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", "3");
    dot.setAttribute("cy", "3");
    dot.setAttribute("r", "0.9");
    dot.setAttribute("fill", "var(--dim-dot)");
    pattern.append(bg, dot);
    defs.appendChild(pattern);
  }
  // Flagged value shown in colour at the reader's request: ink and white diagonals over the
  // colour (transparent ground), so a value clipped to 0 never reads as a plain « faible ».
  if (!defs.querySelector("#flagged-mark")) {
    const pattern = document.createElementNS(ns, "pattern");
    pattern.setAttribute("id", "flagged-mark");
    pattern.setAttribute("patternUnits", "userSpaceOnUse");
    pattern.setAttribute("width", "8");
    pattern.setAttribute("height", "8");
    pattern.setAttribute("patternTransform", "rotate(-45)");
    for (const [x, stroke, w] of [["0", INK, "1.4"], ["2", GROUND, "1"]] as const) {
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", x);
      line.setAttribute("y1", "0");
      line.setAttribute("x2", x);
      line.setAttribute("y2", "8");
      line.setAttribute("stroke", stroke);
      line.setAttribute("stroke-width", w);
      pattern.append(line);
    }
    defs.appendChild(pattern);
  }
}


function parentLine(p: UnitProperties, level: Level, t: Translator): string {
  if (level === "commune") {
    const prov = p.adm2_name ? t("infobulle.province", { nom: p.adm2_name }) : "";
    const reg = p.adm1_name ? t("infobulle.region", { nom: p.adm1_name }) : "";
    return [t("infobulle.commune"), prov, reg].filter(Boolean).join(", ");
  }
  if (level === "province") return p.adm1_name ? `${t("infobulle.province_seule")}, ${t("infobulle.region", { nom: p.adm1_name })}` : t("infobulle.province_seule");
  if (level === "region13") return t("niveau_option.region13");
  return t("niveau_option.region");
}

function tipHtml(p: UnitProperties, props: ChoroplethMapProps, t: Translator, tc: Translator): string {
  const { valueByPcode, indicator, year, level, forecastRows } = props;
  const row = valueByPcode.get(p.pcode);
  const unit = indicator?.unit;
  const fcYear = props.forecastYear ?? null;
  const h: string[] = [`<div class="${s.tipName}">${esc(p.name)}</div>`];
  h.push(`<div class="${s.tipSub}">${esc(parentLine(p, level, t))}</div>`);
  if (!indicator) return h.join("");

  const isFc = row?.kind === "forecast";
  h.push(
    `<div class="${s.tipRow}"><span>${esc(isFc ? t("infobulle.prevision", { annee: schoolYear(year) }) : schoolYear(year))}</span>` +
      `<strong class="${s.tipBig}">${esc(fmt(row?.value, unit))}</strong></div>`,
  );
  if (isFc && row?.lo != null && row?.hi != null) {
    h.push(
      `<div class="${s.tipRow} ${s.tipThin}"><span>${esc(t("unite.intervalle"))}</span><span>${esc(
        t("unite.intervalle_valeur", { lo: fmt(row.lo), hi: fmt(row.hi, unit) }),
      )}</span></div>`,
    );
  }
  const k = isFc ? riskOfRow(row) : -1;
  if (k >= 0) {
    h.push(`<div class="${s.tipRow} ${s.tipThin}"><span>${esc(tc("risque.titre"))}</span><span>${esc(RISK_LABELS[k])}</span></div>`);
  }
  if (row?.is_estimated) h.push(`<div class="${s.tipMeta}">${esc(tc(unit === "%" ? "mention.estimee_detail" : "mention.estimee_detail_compte"))}</div>`);
  if (row?.note) h.push(`<div class="${s.tipNote}">${esc(row.note)}</div>`);
  if (props.unevaluable?.has(p.pcode)) h.push(`<div class="${s.tipMeta}">${esc(tc("carte.non_evaluable"))}</div>`);

  // Observed year of a forecast indicator: the forecast of the same unit, when it exists.
  if (!isFc && fcYear != null) {
    const fc = forecastRows?.get(p.pcode);
    if (fc && fc.value != null) {
      h.push(
        `<div class="${s.tipRow}"><span>${esc(t("infobulle.prevision", { annee: schoolYear(fcYear) }))}</span><strong>${esc(fmt(fc.value, unit))}</strong></div>`,
      );
      const fk = riskOfRow(fc);
      if (fk >= 0) {
        h.push(`<div class="${s.tipRow} ${s.tipThin}"><span>${esc(tc("risque.titre"))}</span><span>${esc(RISK_LABELS[fk])}</span></div>`);
      }
    }
  }
  return h.join("");
}

/** Highlight of the assistant and the tools: accent glow, ground halo, accent line drawn in. */
const HL_GLOW: L.PathOptions = { color: ACCENT, weight: 12, opacity: 0.18, fill: false };
const HL_HALO: L.PathOptions = { color: GROUND, weight: 6, fill: false };
const HL_LINE: L.PathOptions = { color: ACCENT, weight: 2.6, fill: false, className: s.hlLine };

/** Dashed outlines, parent boundaries: non-interactive overlays above the fills. */
const Overlay = memo(function Overlay({ data, style }: { data: FeatureCollection | Feature; style: L.PathOptions }) {
  return <GeoJSON data={data} style={() => style} interactive={false} />;
});

/** Graticule steps (degrees) and scale bar lengths (km) the frame chooses from. */
const GRAT_STEPS = [0.25, 0.5, 1, 2, 5];
const SCALE_KM = [5, 10, 20, 25, 50, 100, 200, 250, 500];

/** « 2,5° O », « 0° », « 12° N ». */
function degree(v: number, pos: string, neg: string): string {
  const r = Math.round(v * 100) / 100;
  if (r === 0) return "0°";
  return `${String(Math.abs(r)).replace(".", ",")}° ${r < 0 ? neg : pos}`;
}

interface Tick {
  key: string;
  at: number;
  label: string;
  shown: boolean;
}

/**
 * Frame of the map: graticule under the units, double rule and graduations in the margin above
 * them (a graduation covered by a panel laid over the map is left out), scale bar that follows the
 * zoom, and the three rounded tools (zoom in, zoom out, fit). Redrawn on the map's own events.
 */
function Frame({ forecast, onFit, attribution }: { forecast: boolean; onFit: () => void; attribution?: string }) {
  const t = useT("atlas");
  const map = useMap();
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const [, redraw] = useState(0);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    const bump = () => redraw((n) => n + 1);
    const start = () => setMoving(true);
    const end = () => {
      setMoving(false);
      bump();
    };
    map.on("move resize viewreset", bump);
    map.on("zoomanim", start);
    map.on("zoomend", end);
    bump();
    return () => {
      map.off("move resize viewreset", bump);
      map.off("zoomanim", start);
      map.off("zoomend", end);
    };
  }, [map]);
  useEffect(() => {
    const el = toolsRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);
  useEffect(() => {
    map.getContainer().classList.toggle(s.forecast, forecast);
  }, [map, forecast]);

  const size = map.getSize();
  const W = size.x;
  const H = size.y;
  if (W < 40 || H < 40) return null;

  // Panels laid over the map (legend, tools): no graduation label under them.
  const box = map.getContainer().getBoundingClientRect();
  const panels = [...(map.getContainer().parentElement?.querySelectorAll("[data-map-avoid], [data-map-tools]") ?? [])]
    .map((el) => rectIn(el, box))
    .filter((r): r is FitRect => !!r);
  const free = (r: FitRect) => !panels.some((b) => r.x0 < b.x1 + 2 && b.x0 - 2 < r.x1 && r.y0 < b.y1 + 2 && b.y0 - 2 < r.y1);

  const nw = map.containerPointToLatLng([0, 0]);
  const se = map.containerPointToLatLng([W, H]);
  const pxPerDeg = W / Math.max(1e-6, se.lng - nw.lng);
  const step = GRAT_STEPS.find((g) => g * pxPerDeg >= 48) ?? GRAT_STEPS[GRAT_STEPS.length - 1];
  const mid = map.containerPointToLatLng([W / 2, H / 2]);
  const ew = [t("carte.est"), t("carte.ouest")];
  const ns = [t("carte.nord"), t("carte.sud")];
  const lons: Tick[] = [];
  for (let v = Math.ceil(nw.lng / step) * step; v <= se.lng; v += step) {
    const x = map.latLngToContainerPoint([mid.lat, v]).x;
    if (x < 22 || x > W - 22) continue;
    const label = degree(v, ew[0], ew[1]);
    lons.push({ key: `x${v}`, at: x, label, shown: x < W - 50 && free({ x0: x + 2, y0: 8, x1: x + 6 + label.length * 6, y1: 22 }) });
  }
  const lats: Tick[] = [];
  for (let v = Math.ceil(se.lat / step) * step; v <= nw.lat; v += step) {
    const y = map.latLngToContainerPoint([v, mid.lng]).y;
    if (y < 22 || y > H - 22) continue;
    const label = degree(v, ns[0], ns[1]);
    lats.push({ key: `y${v}`, at: y, label, shown: y > 30 && W > 520 && free({ x0: W - 12 - label.length * 6, y0: y - 14, x1: W - 8, y1: y }) });
  }

  // Scale bar: the longest round length that fits in 110 px at the centre of the map.
  const a = map.containerPointToLatLng([0, H / 2]);
  const b = map.containerPointToLatLng([100, H / 2]);
  const mPerPx = map.distance(a, b) / 100;
  const km = mPerPx > 0 ? (SCALE_KM.filter((d) => (d * 1000) / mPerPx <= 110).pop() ?? SCALE_KM[0]) : null;
  const zoom = map.getZoom();
  const animate = !reduceMotion();

  return (
    <>
      <svg className={s.grat} width={W} height={H} aria-hidden="true" focusable="false">
        {lons.map((l) => (
          <line key={l.key} x1={l.at} y1={0} x2={l.at} y2={H} />
        ))}
        {lats.map((l) => (
          <line key={l.key} x1={0} y1={l.at} x2={W} y2={l.at} />
        ))}
      </svg>
      <svg className={`${s.frame} ${moving ? s.moving : ""}`} width={W} height={H} aria-hidden="true" focusable="false">
        <rect className={s.rule2} x={6.5} y={6.5} width={W - 13} height={H - 13} />
        <g className={s.ticks}>
          {lons.map((l) => (
            <g key={l.key}>
              <line x1={l.at} y1={0} x2={l.at} y2={6} />
              <line x1={l.at} y1={H - 6} x2={l.at} y2={H} />
              {l.shown && (
                <text x={l.at + 3} y={19}>
                  {l.label}
                </text>
              )}
            </g>
          ))}
          {lats.map((l) => (
            <g key={l.key}>
              <line x1={0} y1={l.at} x2={6} y2={l.at} />
              <line x1={W - 6} y1={l.at} x2={W} y2={l.at} />
              {l.shown && (
                <text x={W - 11} y={l.at - 3} textAnchor="end">
                  {l.label}
                </text>
              )}
            </g>
          ))}
        </g>
      </svg>
      <div className={s.plateFoot}>
        {km != null && (
          <div className={s.scale} role="img" aria-label={t("carte.echelle", { km })}>
            <span className={s.scaleBar} style={{ width: Math.round((km * 1000) / mPerPx) }}>
              <i />
              <i />
              <i />
              <i />
            </span>
            <span className={s.scaleLab} aria-hidden="true">
              <span>0</span>
              <span>{`${km} km`}</span>
            </span>
          </div>
        )}
        {attribution && <p className={s.attribution}>{attribution}</p>}
      </div>
      <div className={s.tools} ref={toolsRef} data-map-tools="">
        <button
          type="button"
          className={`${s.tool} ${s.zoomOnly}`}
          aria-label={t("carte.zoom_avant")}
          title={t("carte.zoom_avant")}
          aria-keyshortcuts="+"
          disabled={zoom >= map.getMaxZoom()}
          onClick={() => map.zoomIn(undefined, { animate })}
        >
          <Plus />
        </button>
        <button
          type="button"
          className={`${s.tool} ${s.zoomOnly}`}
          aria-label={t("carte.zoom_arriere")}
          title={t("carte.zoom_arriere")}
          aria-keyshortcuts="-"
          disabled={zoom <= map.getMinZoom()}
          onClick={() => map.zoomOut(undefined, { animate })}
        >
          <Minus />
        </button>
        <button type="button" className={s.tool} aria-label={t("carte.recadrer")} title={t("carte.recadrer")} onClick={onFit}>
          <CornersOut />
        </button>
      </div>
    </>
  );
}

function Layer(props: ChoroplethMapProps) {
  const t = useT("atlas");
  const tc = useT("common");
  const map = useMap();
  const layerRef = useRef<L.GeoJSON | null>(null);
  const pathByPcode = useRef(new Map<string, L.Path>());
  const tipRef = useRef<HTMLDivElement | null>(null);
  const tipPcode = useRef<string | null>(null);
  const [localHover, setLocalHover] = useState<string | null>(null);
  const [parent, setParent] = useState<{ level: Level; geo: GeoLevel } | null>(null);
  // Latest props for Leaflet callbacks created once per geometry mount.
  const live = useRef({ props, t, tc });
  useEffect(() => {
    live.current = { props, t, tc };
  });

  const { geo, level, valueByPcode, classes, selected, highlighted, dimmed, unevaluable, showFlagged } = props;
  const hovered = props.onHover ? (props.hovered ?? null) : localHover;

  const byPcode = useMemo(() => {
    const m = new Map<string, UnitFeature>();
    for (const f of geo?.features ?? []) m.set(f.properties.pcode, f);
    return m;
  }, [geo]);

  // ---- fills ----
  const styleFor = (pcode: string): L.PathOptions => {
    const p = live.current.props;
    const row = p.valueByPcode.get(pcode);
    const thin = p.level === "commune" ? 0.4 : 0.7;
    if (p.pending) return { fillColor: PENDING_FILL, fillOpacity: 1, color: OUTLINE, weight: thin, opacity: 1, dashArray: undefined };
    const fill = colorFor(row?.value, p.classes);
    const flagged = !p.showFlagged && row?.kind === "observed" && !!row.note && fill != null;
    const uneval = !!p.unevaluable?.has(pcode);
    const dim = !uneval && !!p.dimmed?.has(pcode);
    const fillColor = uneval ? UNEVALUABLE_FILL : dim ? DIMMED_FILL : flagged ? FLAGGED_FILL : (fill ?? NO_DATA_FILL);
    return {
      fillColor,
      fillOpacity: 1,
      color: uneval ? INK : OUTLINE,
      weight: uneval ? 1.2 : thin,
      dashArray: uneval ? "1 3" : undefined,
      opacity: 1,
    };
  };
  /**
   * Short accessible name of a unit path: « Nahouri : 6,0 % en 2023/24 ; prévu 6,6 % en 2024/25,
   * risque modéré », then the marks (estimée, signalée, instable...). The indicator is said by the
   * map region and the title, not 47 times.
   */
  const labelFor = (pcode: string): string => {
    const { props: p, t: tt, tc: ttc } = live.current;
    const f = byPcodeRef.current.get(pcode);
    const row = p.valueByPcode.get(pcode);
    const name = f?.properties.name ?? pcode;
    if (!p.indicator) return name;
    const unit = p.indicator.unit;
    const risky = isRiskIndicator(p.indicator.id);
    const riskOf = (r: ValueRow | undefined) => {
      const k = risky && r && !(r.kind === "observed" && r.note) ? riskOfRow(r) : -1;
      return k >= 0 ? `, ${tt("carte.nom_risque", { classe: RISK_LABELS[k] })}` : "";
    };
    let main: string;
    if (row?.value == null) main = tt("legende.pas_de_donnee");
    else if (row.kind === "forecast") {
      main = tt("carte.nom_prevu", { v: fmt(row.value, unit), annee: schoolYear(p.year) }) + riskOf(row);
    } else {
      main = tt("carte.nom_observe", { v: fmt(row.value, unit), annee: schoolYear(p.year) });
      const fc = p.forecastYear != null ? p.forecastRows?.get(pcode) : undefined;
      if (fc?.value != null) {
        main += `\u00a0; ${tt("carte.nom_prevu", { v: fmt(fc.value, unit), annee: schoolYear(p.forecastYear) })}${riskOf(fc)}`;
      }
    }
    const marks = [
      row?.is_estimated ? ttc("mention.estimee") : null,
      row?.note ? ttc("mention.signalee") : null,
      row?.instable || (row?.kind !== "forecast" && p.forecastRows?.get(pcode)?.instable) ? ttc("mention.instable") : null,
      p.unevaluable?.has(pcode) ? ttc("carte.non_evaluable") : null,
      p.dimmed?.has(pcode) ? tt("legende.estompee") : null,
      p.basket?.includes(pcode) ? tt("carte.dans_selection") : null,
    ].filter(Boolean);
    return [`${name}\u00a0: ${main}`, ...marks].join(", ");
  };
  // Roving focus: one unit in the Tab order (the selected one, else the first by name); the
  // arrows move to the nearest unit in that direction, Home and End to the first and last.
  const active = useRef<string | null>(null);
  const tabStop = () => {
    const p = live.current.props;
    if (p.selected && byPcodeRef.current.has(p.selected)) return p.selected;
    if (active.current && byPcodeRef.current.has(active.current)) return active.current;
    let first: string | null = null;
    let firstName = "";
    for (const [pc, f] of byPcodeRef.current) {
      if (first === null || f.properties.name.localeCompare(firstName, "fr") < 0) {
        first = pc;
        firstName = f.properties.name;
      }
    }
    return first;
  };
  const restyle = () => {
    const layer = layerRef.current;
    if (!layer) return;
    ensurePatterns(map);
    const stop = tabStop();
    layer.eachLayer((l) => {
      const path = l as L.Path & { feature?: UnitFeature };
      const pcode = path.feature?.properties.pcode;
      if (!pcode) return;
      path.setStyle(styleFor(pcode));
      const el = path.getElement();
      if (el) {
        el.setAttribute("tabindex", pcode === stop ? "0" : "-1");
        el.setAttribute("role", "button");
        el.setAttribute("aria-label", labelFor(pcode));
        if (pcode === live.current.props.selected) el.setAttribute("aria-pressed", "true");
        else el.removeAttribute("aria-pressed");
      }
    });
  };
  // ---- « la carte se relève » on a year change ----
  // Declared before the restyle below: in the same commit it copies the fills still shown (old
  // year) into a layer laid over the units, traces the outlines north to south, then fades that
  // copy out class by class (weakest first) to uncover the new year; labels come last.
  const shown = useRef<{ year: number | null; ind: string | null; level: Level; geo: GeoLevel | null } | null>(null);
  useEffect(() => {
    const prev = shown.current;
    const p = live.current.props;
    shown.current = { year: p.year, ind: p.indicator?.id ?? null, level: p.level, geo: p.geo };
    if (!prev || prev.year == null || p.year == null || prev.year === p.year) return;
    if (prev.ind !== (p.indicator?.id ?? null) || prev.level !== p.level || prev.geo !== p.geo || p.pending || reduceMotion()) return;
    const layer = layerRef.current;
    if (!layer) return;
    const units: { el: SVGPathElement; pcode: string }[] = [];
    layer.eachLayer((l) => {
      const path = l as L.Path & { feature?: UnitFeature };
      const el = path.getElement() as SVGPathElement | undefined;
      const pcode = path.feature?.properties.pcode;
      if (el?.getAttribute("d") && pcode) units.push({ el, pcode });
    });
    const root = units[0]?.el.parentNode;
    if (!root || typeof units[0].el.animate !== "function") return;
    // Order of the new year: no data, flagged, then the classes from the weakest.
    const rank = (pcode: string) => {
      const row = p.valueByPcode.get(pcode);
      if (row?.value == null) return 0;
      if (!p.showFlagged && row.kind === "observed" && row.note) return 1;
      return p.classes ? 2 + classOf(row.value, p.classes) : 2;
    };
    const boxes = units.map((u) => u.el.getBBox());
    const top = Math.min(...boxes.map((b) => b.y));
    const height = Math.max(1, Math.max(...boxes.map((b) => b.y + b.height)) - top);
    const ghost = document.createElementNS(SVG_NS, "g");
    const traces = document.createElementNS(SVG_NS, "g");
    for (const g of [ghost, traces]) {
      g.setAttribute("aria-hidden", "true");
      g.style.pointerEvents = "none";
    }
    const thin = p.level === "commune" ? "0.4" : "0.7";
    let end = 0;
    units.forEach(({ el, pcode }, i) => {
      const d = el.getAttribute("d")!;
      const old = document.createElementNS(SVG_NS, "path");
      old.setAttribute("d", d);
      for (const a of ["fill", "fill-opacity", "fill-rule"]) {
        const v = el.getAttribute(a);
        if (v) old.setAttribute(a, v);
      }
      ghost.appendChild(old);
      const delay = 300 + rank(pcode) * 85;
      end = Math.max(end, delay + 240);
      old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, delay, easing: EASE, fill: "forwards" });
      const trace = document.createElementNS(SVG_NS, "path");
      trace.setAttribute("d", d);
      trace.setAttribute("fill", "none");
      trace.setAttribute("stroke", OUTLINE);
      trace.setAttribute("stroke-width", thin);
      trace.setAttribute("stroke-linejoin", "round");
      trace.setAttribute("pathLength", "1");
      traces.appendChild(trace);
      const b = boxes[i];
      trace.animate(
        [
          { strokeDasharray: "1 1", strokeDashoffset: 1 },
          { strokeDasharray: "1 1", strokeDashoffset: 0 },
        ],
        { duration: 420, delay: ((b.y + b.height / 2 - top) / height) * 260, easing: "ease-in-out", fill: "backwards" },
      );
    });
    root.append(ghost, traces);
    map.getPane("labels")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: end - 200, easing: EASE, fill: "backwards" });
    const done = () => {
      ghost.remove();
      traces.remove();
    };
    const timer = window.setTimeout(done, end + 40);
    // A zoom redraws the units: the copy would no longer match them.
    map.once("zoomstart", done);
    return () => {
      window.clearTimeout(timer);
      map.off("zoomstart", done);
      done();
    };
  }, [props.year]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recolour on any data change, without remounting geometry.
  useEffect(restyle, [valueByPcode, classes, level, map, dimmed, unevaluable, showFlagged, selected, props.indicator, props.year, props.pending, props.basket, t]);

  const byPcodeRef = useRef(byPcode);
  useEffect(() => {
    byPcodeRef.current = byPcode;
  }, [byPcode]);

  // ---- tooltip (own element: flips at the edges instead of being clipped by the map box) ----
  useEffect(() => {
    const el = L.DomUtil.create("div", s.tip, map.getContainer());
    el.hidden = true;
    // Visual aid only: each unit carries the same values in its accessible name.
    el.setAttribute("aria-hidden", "true");
    tipRef.current = el;
    return () => {
      el.remove();
      tipRef.current = null;
    };
  }, [map]);
  const placeTip = (pcode: string, cp: L.Point) => {
    const el = tipRef.current;
    const f = byPcodeRef.current.get(pcode);
    if (!el || !f) return;
    if (tipPcode.current !== pcode || el.hidden) {
      el.innerHTML = tipHtml(f.properties, live.current.props, live.current.t, live.current.tc);
      tipPcode.current = pcode;
    }
    el.hidden = false;
    const size = map.getSize();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let x = cp.x + 16;
    let y = cp.y + 16;
    if (x + w > size.x - 6) x = cp.x - w - 16;
    if (y + h > size.y - 6) y = cp.y - h - 16;
    el.style.transform = `translate(${Math.max(6, Math.round(x))}px, ${Math.max(6, Math.round(y))}px)`;
  };
  const hideTip = () => {
    if (tipRef.current) tipRef.current.hidden = true;
    tipPcode.current = null;
  };
  // Year or indicator changed under the pointer (playback): refresh the open tooltip.
  useEffect(() => {
    const el = tipRef.current;
    const pcode = tipPcode.current;
    const f = pcode ? byPcode.get(pcode) : undefined;
    if (el && !el.hidden && f) el.innerHTML = tipHtml(f.properties, live.current.props, live.current.t, live.current.tc);
  }, [byPcode, valueByPcode, props.indicator, props.year, props.forecastRows]);

  // ---- fit: the country, or the highlighted units after a highlight action; follows the
  // column size (side columns fold) and the controls laid over the map until the user zooms or pans ----
  const bounds = useMemo(() => (geo && geo.features.length ? L.geoJSON(geo).getBounds() : null), [geo]);
  const shape = useMemo(() => (geo && geo.features.length ? fitShapeOf(geo, map) : null), [geo, map]);
  // Controls laid over the map at the last fit (box pixels): the labels keep clear of them too.
  const covered = useRef<FitRect[]>([]);
  const fitKey = props.fitKey ?? null;
  const focus = useMemo(() => {
    if (!fitKey) return null;
    const feats = (props.fitTo ?? []).map((p) => byPcode.get(p)).filter((f): f is UnitFeature => !!f);
    if (!feats.length) return null;
    const b = L.geoJSON({ type: "FeatureCollection", features: feats } as FeatureCollection).getBounds();
    return b.isValid() ? b : null;
  }, [fitKey, byPcode]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoFit = useRef(true);
  const fitting = useRef(false);
  /** Fit button: back to the automatic framing (the country, or the highlighted units). */
  const refit = useRef<() => void>(() => {});
  useEffect(() => {
    const el = map.getContainer();
    // Elements laid over the map that the country must not pass under: the legend (marked
    // data-map-avoid by the page, never covers a unit) and the zoom buttons (avoided when it costs
    // little zoom). Outside the box (legend under the map on narrow screens), they are ignored.
    const avoidEls = () => [...(el.parentElement?.querySelectorAll("[data-map-avoid]") ?? [])];
    const fit = (reveal = false) => {
      // Phones: before framing units, the page scrolls so enough of the map is seen above the
      // bottom sheet (new framing or sheet moved; never on a mere resize, not to fight the reader).
      if (reveal && focus && autoFit.current) revealAboveSheet(el, FOCUS_NEED);
      // The bounds held on the map are released during a fit: on a size change, Leaflet would pan
      // back inside them with an animation that outlives the new view and shifts the country
      // sideways (47 px at 1024 px with the panel folded). They are set again at the end.
      if (autoFit.current && bounds && shape && el.clientWidth > 0 && el.clientHeight > 0) {
        map.stop();
        map.setMaxBounds(L.latLngBounds([]));
      }
      map.invalidateSize({ pan: false });
      const W = el.clientWidth;
      const H = el.clientHeight;
      const box = el.getBoundingClientRect();
      const hard = avoidEls()
        .map((a) => {
          const r = rectIn(a, box);
          // An open note (details) lies over the map for a moment: the map keeps its scale and the
          // folded size counts.
          const open = a.querySelector("details[open]");
          const summary = open?.querySelector("summary");
          if (r && open && summary) {
            const extra = Math.max(0, open.getBoundingClientRect().height - summary.getBoundingClientRect().height);
            if (r.y0 < H - r.y1) r.y1 -= extra;
            else r.y0 += extra;
          }
          return r;
        })
        .filter((r): r is FitRect => !!r && r.x1 > 0 && r.x0 < W && r.y1 > 0 && r.y0 < H);
      const zoomEl = el.querySelector("[data-map-tools]");
      const soft = zoomEl ? [rectIn(zoomEl, box)].filter((r): r is FitRect => !!r) : [];
      // Labels keep clear of the legend and of the zoom buttons (a name under the buttons is cut).
      covered.current = [...hard, ...soft];
      if (!autoFit.current || !bounds || !shape || W === 0 || H === 0) return;
      fitting.current = true;
      if (focus) {
        // Room for the chips (top) and the zoom buttons (right); the legend's column is kept free
        // only when the map stays wide enough beside it.
        const legendRight = Math.max(0, ...hard.filter((r) => r.x0 < W / 2).map((r) => r.x1));
        const left = legendRight > 0 && W - legendRight > 420 ? legendRight + 16 : 24;
        // Phones: the part of the map under the bottom sheet does not count.
        const pad = fitPadding(H, 64, 24, sheetCover(box), 48);
        map.fitBounds(focus, { maxZoom: 7.5, paddingTopLeft: [left, pad.top], paddingBottomRight: [64, pad.bottom], animate: false });
      } else {
        const res = fitCountry({
          shape,
          width: W,
          height: H,
          margin: 6,
          gap: 10,
          hard,
          soft,
          // Narrow maps (phones): the buttons sit over the east of the country (Yagha, Gnagna);
          // clearing them is worth more zoom there than on a wide map.
          softLoss: W < 600 ? 0.6 : 0.2,
          // Never against one edge with the legend on the other side: up to 0.3 of zoom for 24 px.
          side: 24,
          sideLoss: 0.3,
          minZoom: map.getMinZoom(),
          maxZoom: map.getMaxZoom(),
          step: map.options.zoomSnap || 0.1,
          rasterize: canvasRasterize,
        });
        const k = 2 ** (res.zoom - shape.z0);
        const centre = L.point(shape.minX * k + W / 2 - res.x, shape.minY * k + H / 2 - res.y);
        map.setView(map.unproject(centre, res.zoom), res.zoom, { animate: false });
      }
      map.setMaxBounds(bounds.pad(0.6));
      fitting.current = false;
    };
    // One fit per frame while a column folds or the legend changes size.
    let frame = 0;
    let reveal = false;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        fit(reveal);
        reveal = false;
      });
    };
    autoFit.current = true;
    fit(true);
    refit.current = () => {
      autoFit.current = true;
      fit();
    };
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    for (const a of avoidEls()) ro.observe(a);
    // Phones: a framing follows the height of the bottom sheet (it is lowered to mid height
    // after a highlight, raised or lowered by hand).
    const offSheet = onSheetChange(() => {
      if (!focus) return;
      reveal = true;
      schedule();
    });
    // After a zoom or pan by the user, keep their view on resize (no refit).
    const onUser = () => {
      if (!fitting.current) autoFit.current = false;
    };
    map.on("zoomstart dragstart", onUser);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      offSheet();
      map.off("zoomstart dragstart", onUser);
    };
  }, [map, bounds, shape, focus]);

  // Zoom factor for the status bar: the automatic framing is the reference (1), a zoom by the
  // reader is read against it until the map is framed again.
  const baseZoom = useRef<number | null>(null);
  useEffect(() => {
    const report = () => {
      const z = map.getZoom();
      if (autoFit.current || baseZoom.current == null) baseZoom.current = z;
      live.current.props.onZoom?.(2 ** (z - baseZoom.current));
    };
    map.on("zoomend", report);
    return () => {
      map.off("zoomend", report);
    };
  }, [map]);

  // Pan to the selected unit when it is not visible (zoomed in, selection from the list).
  useEffect(() => {
    const f = selected ? byPcode.get(selected) : undefined;
    if (!f) return;
    const b = L.geoJSON(f).getBounds();
    if (!b.isValid()) return;
    const show = (canScroll: boolean) => {
      const el = map.getContainer();
      // Phones: the part of the map under the bottom sheet does not count as visible; when too
      // little of the map is left above it, the page scrolls first.
      const size = map.getSize();
      const pad = fitPadding(size.y, 40, 40, sheetCover(el.getBoundingClientRect()), 48);
      const seen = L.latLngBounds(
        map.containerPointToLatLng([0, 0]),
        map.containerPointToLatLng([size.x, size.y - (pad.bottom - 40)]),
      );
      if (seen.contains(b)) return;
      if (canScroll && revealAboveSheet(el, SELECT_NEED)) {
        show(false);
        return;
      }
      autoFit.current = false;
      map.fitBounds(b, { maxZoom: 9, paddingTopLeft: [40, pad.top], paddingBottomRight: [40, pad.bottom], animate: !reduceMotion() });
    };
    show(true);
    // Phones: choosing a unit raises the sheet (RightTabs) after this check; check again when it
    // moves shortly after, not later (the reader may have moved the map since).
    const off = onSheetChange(() => show(true));
    const stop = window.setTimeout(off, 2000);
    return () => {
      window.clearTimeout(stop);
      off();
    };
  }, [map, selected, byPcode]);

  // Accessible name of the map region: a short title; the keyboard help is its description.
  useEffect(() => {
    const el = map.getContainer();
    const ind = props.indicator?.label ?? t("carte.titre_vide");
    el.setAttribute("role", "region");
    // One stop less for keyboard users: the skip link lands on #atlas-carte, the next Tab on a unit.
    el.setAttribute("tabindex", "-1");
    el.setAttribute("aria-roledescription", t("carte.role"));
    el.setAttribute("aria-label", t("carte.aria_court", { indicateur: ind, niveau: t(`niveaux.${level}`).toLowerCase(), annee: schoolYear(props.year) }));
    let help = el.querySelector<HTMLElement>("[data-map-help]");
    if (!help) {
      help = document.createElement("p");
      help.className = "visually-hidden";
      help.setAttribute("data-map-help", "");
      // Stable id: the skip-link target around the map (#atlas-carte) is described by it too.
      help.id = "atlas-carte-aide";
      el.appendChild(help);
    }
    help.textContent = t("carte.consignes");
    el.setAttribute("aria-describedby", help.id);
  }, [map, level, props.indicator, props.year, t]);

  // ---- parent boundaries (regions over provinces, provinces over communes) ----
  useEffect(() => {
    const spec = PARENT[level];
    if (!spec) return;
    let alive = true;
    loadParent(spec.level).then((g) => {
      if (alive && g) setParent({ level: spec.level, geo: g });
    });
    return () => {
      alive = false;
    };
  }, [level]);
  const parentSpec = PARENT[level];
  const parentData = parentSpec && parent?.level === parentSpec.level ? parent.geo : null;

  // ---- estimated units (dashed ink outline) ----
  const estimated = useMemo(() => {
    const feats: UnitFeature[] = [];
    for (const [pcode, row] of valueByPcode) {
      const f = row.is_estimated ? byPcode.get(pcode) : undefined;
      if (f) feats.push(f);
    }
    return feats;
  }, [valueByPcode, byPcode]);
  const estKey = estimated.map((f) => f.properties.pcode).join(",");

  // ---- flagged values shown in colour (diagonal mark over the colour) ----
  const flaggedShown = useMemo(() => {
    const feats: UnitFeature[] = [];
    if (!showFlagged) return feats;
    for (const [pcode, row] of valueByPcode) {
      const f = row.kind === "observed" && row.note && row.value != null ? byPcode.get(pcode) : undefined;
      if (f) feats.push(f);
    }
    return feats;
  }, [valueByPcode, byPcode, showFlagged]);
  const flagKey = flaggedShown.map((f) => f.properties.pcode).join(",");
  const flagData = useMemo<FeatureCollection>(() => ({ type: "FeatureCollection", features: flaggedShown }), [flagKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const estData = useMemo<FeatureCollection>(() => ({ type: "FeatureCollection", features: estimated }), [estKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- highlighted units (ink outline) ----
  const hlKey = [...(highlighted ?? [])].filter((p) => byPcode.has(p)).join(",");
  const hlData = useMemo<FeatureCollection | null>(() => {
    const feats = hlKey ? hlKey.split(",").map((p) => byPcode.get(p)!) : [];
    return feats.length ? { type: "FeatureCollection", features: feats } : null;
  }, [hlKey, byPcode]);

  // The highlight line is drawn in, unit after unit (reduced motion: shown at once).
  useEffect(() => {
    if (!hlKey || reduceMotion()) return;
    const lines = map.getPane("highlight")?.querySelectorAll<SVGPathElement>(`path.${s.hlLine}`) ?? [];
    lines.forEach((el, i) => {
      if (typeof el.animate !== "function") return;
      el.setAttribute("pathLength", "1");
      const a = el.animate(
        [
          { strokeDasharray: "1 1", strokeDashoffset: 1 },
          { strokeDasharray: "1 1", strokeDashoffset: 0 },
        ],
        { duration: 700, delay: Math.min(i, 8) * 90, easing: EASE, fill: "backwards" },
      );
      a.onfinish = () => el.removeAttribute("pathLength");
    });
  }, [hlKey, map]);

  // ---- permanent labels (selected, highlighted, top of the ranking) ----
  // Labels are placed in order of priority; one that would overlap a placed label is left out,
  // and every label stays inside the map box. Below 600 px of map only the first is drawn.
  // Estimated twins (provinces split in 2025 that carry the same value, such as Djelgodji and
  // Karo-Peli) are placed as one group: both labels or neither, never one twin alone, which would
  // read as the only unit at that rate. Groups come in rank order, so when two groups compete for
  // the same room the higher-ranked one keeps its labels. The selected unit is always its own group.
  const labelKey = (props.labels ?? []).filter((p) => byPcode.has(p)).join(",");
  useEffect(() => {
    if (!labelKey) return;
    if (!map.getPane("labels")) {
      const pane = map.createPane("labels");
      pane.style.zIndex = "430";
      pane.style.pointerEvents = "none";
      // The names are already those of the unit buttons: not read twice.
      pane.setAttribute("aria-hidden", "true");
    }
    const group = L.layerGroup([], { pane: "labels" });
    const items = labelKey.split(",").map((pcode) => {
      const f = byPcode.get(pcode)!;
      const path = pathByPcode.current.get(pcode) as (L.Path & { getCenter?: () => L.LatLng }) | undefined;
      let center: L.LatLng;
      try {
        center = path?.getCenter ? path.getCenter() : L.geoJSON(f).getBounds().getCenter();
      } catch {
        center = L.geoJSON(f).getBounds().getCenter();
      }
      // The value shown next to the name, never a flagged value the map hatches.
      const row = live.current.props.valueByPcode.get(pcode);
      const hidden = !live.current.props.showFlagged && row?.kind === "observed" && !!row.note;
      const value = row?.value != null && !hidden ? fmt(row.value, live.current.props.indicator?.unit) : "";
      const twin = row?.is_estimated && row.value != null && pcode !== selected ? `est:${row.value}` : null;
      return { pcode, name: f.properties.name, value, center, twin };
    });
    const groups: (typeof items)[] = [];
    for (const it of items) {
      const g = it.twin ? groups.find((x) => x[0].twin === it.twin) : undefined;
      if (g) g.push(it);
      else groups.push([it]);
    }
    const draw = () => {
      group.clearLayers();
      const size = map.getSize();
      const max = size.x < 600 ? 1 : items.length;
      const placed: FitRect[] = [];
      const overlaps = (box: FitRect, b: FitRect) => box.x0 < b.x1 && b.x0 < box.x1 && box.y0 < b.y1 && b.y0 < box.y1;
      let shown = 0;
      for (const grp of groups) {
        if (shown >= max && grp[0].pcode !== selected) continue;
        const boxes = grp.map((it) => {
          const sel = it.pcode === selected;
          const w = labelWidth(it.value ? `${it.name} ${it.value}` : it.name, sel);
          const h = sel ? 22 : 20;
          const pt = map.latLngToContainerPoint(it.center);
          // Inside the box with a margin: shift the label back from the edges.
          const cx = Math.min(Math.max(pt.x, w / 2 + 8), size.x - w / 2 - 8);
          const cy = Math.min(Math.max(pt.y, h / 2 + 8), size.y - h / 2 - 8);
          return { it, sel, cx, cy, box: { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 } };
        });
        // Never under the legend, never over another label, twins not over each other.
        const blocked = boxes.some(
          (b, i) =>
            covered.current.some((c) => overlaps(b.box, c)) ||
            placed.some((c) => overlaps(b.box, c)) ||
            boxes.some((o, j) => j < i && overlaps(b.box, o.box)),
        );
        if (blocked) continue;
        shown++;
        for (const { it, sel, cx, cy, box } of boxes) {
          placed.push(box);
          const at = map.containerPointToLatLng(L.point(cx, cy));
          L.marker(at, {
            pane: "labels",
            interactive: false,
            keyboard: false,
            icon: L.divIcon({
              className: s.labelIcon,
              html: `<span class="${s.label} ${sel ? s.labelSel : ""}">${esc(it.name)}${it.value ? ` <span class="${s.labelValue}">${esc(it.value)}</span>` : ""}</span>`,
              iconSize: [0, 0],
            }),
          }).addTo(group);
        }
      }
    };
    draw();
    group.addTo(map);
    map.on("zoomend moveend resize", draw);
    return () => {
      map.off("zoomend moveend resize", draw);
      group.remove();
    };
  }, [map, labelKey, byPcode, selected, geo, valueByPcode, showFlagged]);

  if (!geo) return null;
  const selFeature = selected ? byPcode.get(selected) : undefined;
  const hovFeature = hovered && hovered !== selected ? byPcode.get(hovered) : undefined;

  const centreOf = (pcode: string): L.Point | null => {
    const path = pathByPcode.current.get(pcode) as L.Polygon | undefined;
    const c = path?.getBounds?.().getCenter();
    return c ? map.latLngToLayerPoint(c) : null;
  };
  /** Nearest unit in the direction of the arrow (centroids), or the first / last by name. */
  const neighbour = (from: string, key: string): string | null => {
    const names = [...byPcodeRef.current.values()].sort((a, b) => a.properties.name.localeCompare(b.properties.name, "fr"));
    if (key === "Home") return names[0]?.properties.pcode ?? null;
    if (key === "End") return names[names.length - 1]?.properties.pcode ?? null;
    const o = centreOf(from);
    if (!o) return null;
    let best: string | null = null;
    let bestScore = Infinity;
    for (const pc of byPcodeRef.current.keys()) {
      if (pc === from) continue;
      const c = centreOf(pc);
      if (!c) continue;
      const dx = c.x - o.x;
      const dy = c.y - o.y;
      const along = key === "ArrowRight" ? dx : key === "ArrowLeft" ? -dx : key === "ArrowDown" ? dy : -dy;
      const across = key === "ArrowRight" || key === "ArrowLeft" ? Math.abs(dy) : Math.abs(dx);
      if (along <= 0) continue;
      const score = along + 2 * across;
      if (score < bestScore) {
        bestScore = score;
        best = pc;
      }
    }
    return best;
  };
  const moveFocus = (from: string, to: string) => {
    const a = (pathByPcode.current.get(from) as L.Path | undefined)?.getElement() as HTMLElement | SVGElement | undefined;
    const b = (pathByPcode.current.get(to) as L.Path | undefined)?.getElement() as HTMLElement | SVGElement | undefined;
    if (!b) return;
    a?.setAttribute("tabindex", "-1");
    b.setAttribute("tabindex", "0");
    active.current = to;
    (b as HTMLElement).focus({ preventScroll: true });
  };

  const activate = (pcode: string, add: boolean) => {
    const p = live.current.props;
    if (add && p.onAddToBasket) p.onAddToBasket(pcode);
    else p.onSelect(pcode);
  };

  return (
    <>
      {/* Country outline: the same geometry stroked under the opaque fills, so only the outer half shows. */}
      <Pane name="frame" style={{ zIndex: 395, pointerEvents: "none" }}>
        <Overlay key={`frame:${level}:${geo.features.length}`} data={geo} style={{ color: INK_2, weight: 2, fill: false }} />
      </Pane>
      <GeoJSON
        key={`${level}:${geo.features.length}`}
        ref={layerRef}
        data={geo}
        style={(f) => (f ? styleFor((f as UnitFeature).properties.pcode) : {})}
        onEachFeature={(feature, layer) => {
          const pcode = (feature as UnitFeature).properties.pcode;
          pathByPcode.current.set(pcode, layer as L.Path);
          const centerPoint = () => {
            const c = (layer as L.Polygon).getBounds?.().getCenter();
            return c ? map.latLngToContainerPoint(c) : L.point(12, 12);
          };
          layer.on({
            click: (e: L.LeafletMouseEvent) => activate(pcode, !!e.originalEvent?.shiftKey),
            mouseover: (e: L.LeafletMouseEvent) => {
              setLocalHover(pcode);
              live.current.props.onHover?.(pcode);
              placeTip(pcode, e.containerPoint);
            },
            mousemove: (e: L.LeafletMouseEvent) => placeTip(pcode, e.containerPoint),
            mouseout: () => {
              setLocalHover(null);
              live.current.props.onHover?.(null);
              hideTip();
            },
            add: () => {
              const el = (layer as L.Path).getElement();
              if (!el || (el as Element & { _kb?: boolean })._kb) return;
              (el as Element & { _kb?: boolean })._kb = true;
              el.addEventListener("keydown", (ev) => {
                const k = ev as KeyboardEvent;
                if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(k.key)) {
                  const next = neighbour(pcode, k.key);
                  if (!next) return;
                  k.preventDefault();
                  k.stopPropagation();
                  moveFocus(pcode, next);
                  return;
                }
                // + and - zoom from a unit (the Leaflet box itself is out of the Tab order).
                if (k.key === "+" || k.key === "=" || k.key === "-" || k.key === "_") {
                  k.preventDefault();
                  k.stopPropagation();
                  if (k.key === "+" || k.key === "=") map.zoomIn();
                  else map.zoomOut();
                  return;
                }
                if (k.key !== "Enter" && k.key !== " ") return;
                k.preventDefault();
                k.stopPropagation();
                activate(pcode, k.shiftKey);
              });
              el.addEventListener("focus", () => {
                active.current = pcode;
                setLocalHover(pcode);
                live.current.props.onHover?.(pcode);
                placeTip(pcode, centerPoint());
              });
              el.addEventListener("blur", () => {
                setLocalHover(null);
                live.current.props.onHover?.(null);
                hideTip();
              });
            },
          });
        }}
        eventHandlers={{ add: () => queueMicrotask(restyle) }}
      />
      <Pane name="flaggedmark" style={{ zIndex: 404, pointerEvents: "none" }}>
        {flaggedShown.length > 0 && (
          <Overlay key={`flag:${level}:${flagKey}`} data={flagData} style={{ stroke: false, fill: true, fillColor: "url(#flagged-mark)", fillOpacity: 1 }} />
        )}
      </Pane>
      <Pane name="estimated" style={{ zIndex: 405, pointerEvents: "none" }}>
        {estimated.length > 0 && (
          <Overlay key={`est:${level}:${estKey}`} data={estData} style={{ color: INK, weight: 1.2, dashArray: "3 3", fill: false }} />
        )}
      </Pane>
      <Pane name="parents" style={{ zIndex: 410, pointerEvents: "none" }}>
        {parentData && parentSpec && (
          <Overlay
            key={`parent:${parentSpec.level}`}
            data={parentData}
            style={{ color: INK_2, weight: parentSpec.weight, opacity: 0.9, fill: false }}
          />
        )}
      </Pane>
      <Pane name="highlight" style={{ zIndex: 420, pointerEvents: "none" }}>
        {hlData && (
          <>
            <Overlay key={`hl-glow:${hlKey}`} data={hlData} style={HL_GLOW} />
            <Overlay key={`hl-halo:${hlKey}`} data={hlData} style={HL_HALO} />
            <Overlay key={`hl:${hlKey}`} data={hlData} style={HL_LINE} />
          </>
        )}
        {selFeature && (
          <>
            <Overlay key={`sel-halo:${selected}`} data={selFeature} style={{ color: GROUND, weight: 5, fill: false }} />
            <Overlay key={`sel:${selected}`} data={selFeature} style={{ color: INK, weight: 2.4, fill: false }} />
          </>
        )}
        {hovFeature && <Overlay key={`hov:${hovered}`} data={hovFeature} style={{ color: INK, weight: 2.6, fill: false }} />}
      </Pane>
      <Frame
        forecast={props.forecastYear != null && props.year === props.forecastYear}
        onFit={() => refit.current()}
        attribution={props.attribution}
      />
    </>
  );
}

export default function ChoroplethMap(props: ChoroplethMapProps) {
  return (
    <MapContainer
      className={s.map}
      center={[12.3, -1.6]}
      zoom={6}
      minZoom={4}
      maxZoom={11}
      zoomSnap={0.1}
      zoomDelta={0.5}
      wheelPxPerZoomLevel={120}
      maxBoundsViscosity={0.8}
      scrollWheelZoom
      zoomControl={false}
      attributionControl={false}
      style={{ height: "100%", width: "100%" }}
    >
      <Layer {...props} />
    </MapContainer>
  );
}
