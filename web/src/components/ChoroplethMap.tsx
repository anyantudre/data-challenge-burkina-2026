"use client";

// Leaflet choropleth without a basemap: white ground, tight fit on the country, zoom kept
// (useful for 351 communes). Loaded through next/dynamic with ssr:false (see Atlas.tsx).
// Geometry is mounted once per level; year/indicator changes only call setStyle().
// Panes, bottom to top: country outline, units (fills, thin white rules), estimated units (dashed outline),
// parent boundaries (regions over provinces, provinces over communes), highlight (hover, selection).
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer, Pane, useMap, ZoomControl } from "react-leaflet";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import L from "leaflet";
import { api } from "@/lib/api";
import { colorFor, NO_DATA_FILL, type Classes } from "@/lib/classify";
import { fmt, LEVEL_LABEL_PLURAL, schoolYear } from "@/lib/format";
import type { GeoLevel, Indicator, Level, UnitProperties, ValueRow } from "@/lib/types";
import s from "./map.module.css";

export interface ChoroplethMapProps {
  geo: GeoLevel | null;
  level: Level;
  indicator: Indicator | null;
  year: number | null;
  valueByPcode: Map<string, ValueRow>;
  classes: Classes | null;
  selected: string | null;
  onSelect: (pcode: string) => void;
  /** Unit hovered in the ranking or the top-3 line (linked hover); the map outlines it. */
  hovered?: string | null;
  /** Called with the pcode under the pointer, null when it leaves. */
  onHover?: (pcode: string | null) => void;
  /** Forecast school year (2024 = 2024/25). Defaults to the year after the indicator's last year. */
  forecastYear?: number | null;
  /** Forecast rows of that year, per pcode, when the model has delivered them. */
  forecastRows?: Map<string, ValueRow>;
}

type UnitFeature = Feature<Geometry, UnitProperties>;

const INK = "#16191d";
const INK_2 = "#3b4148";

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

function esc(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Injects the "pas de donnée" hatch into Leaflet's overlay SVG (same look as the legend). */
function ensureHatch(map: L.Map) {
  const svg = map.getPanes().overlayPane.querySelector("svg");
  if (!svg || svg.querySelector("#nodata-hatch")) return;
  const ns = "http://www.w3.org/2000/svg";
  const defs = svg.querySelector("defs") ?? svg.insertBefore(document.createElementNS(ns, "defs"), svg.firstChild);
  const pattern = document.createElementNS(ns, "pattern");
  pattern.setAttribute("id", "nodata-hatch");
  pattern.setAttribute("patternUnits", "userSpaceOnUse");
  pattern.setAttribute("width", "6");
  pattern.setAttribute("height", "6");
  pattern.setAttribute("patternTransform", "rotate(45)");
  const bg = document.createElementNS(ns, "rect");
  bg.setAttribute("width", "6");
  bg.setAttribute("height", "6");
  bg.setAttribute("fill", "#ffffff");
  const line = document.createElementNS(ns, "line");
  line.setAttribute("x1", "0");
  line.setAttribute("y1", "0");
  line.setAttribute("x2", "0");
  line.setAttribute("y2", "6");
  line.setAttribute("stroke", "#c3c8ce");
  line.setAttribute("stroke-width", "1.4");
  pattern.append(bg, line);
  defs.appendChild(pattern);
}

function parentLine(p: UnitProperties, level: Level): string {
  if (level === "commune") {
    const prov = p.adm2_name ? `province ${p.adm2_name}` : "";
    const reg = p.adm1_name ? `région ${p.adm1_name}` : "";
    return ["Commune", prov, reg].filter(Boolean).join(", ");
  }
  if (level === "province") return p.adm1_name ? `Province, région ${p.adm1_name}` : "Province";
  if (level === "region13") return "Région avant 2025";
  return "Région 2025";
}

function tipHtml(p: UnitProperties, props: ChoroplethMapProps): string {
  const { valueByPcode, indicator, year, level, forecastRows } = props;
  const row = valueByPcode.get(p.pcode);
  const unit = indicator?.unit;
  // null = no forecast for this view (the model covers the dropout rate per province only).
  const fcYear =
    props.forecastYear === undefined
      ? indicator?.years.length
        ? Math.max(...indicator.years) + 1
        : null
      : props.forecastYear;
  const h: string[] = [`<div class="${s.tipName}">${esc(p.name)}</div>`];
  h.push(`<div class="${s.tipSub}">${esc(parentLine(p, level))}</div>`);
  if (!indicator) return h.join("");

  const isFc = row?.kind === "forecast";
  h.push(
    `<div class="${s.tipRow}"><span>${isFc ? "Prévision " : ""}${esc(schoolYear(year))}</span>` +
      `<strong class="${s.tipBig}">${esc(fmt(row?.value, unit))}</strong></div>`,
  );
  if (isFc && row?.lo != null && row?.hi != null) {
    h.push(
      `<div class="${s.tipRow} ${s.tipThin}"><span>Intervalle</span><span>${esc(fmt(row.lo))} à ${esc(fmt(row.hi, unit))}</span></div>`,
    );
  }
  if (row?.is_estimated) {
    h.push(
      `<div class="${s.tipMeta}">Valeur estimée${level === "province" ? " (province créée en 2025, valeur de l'ancienne province)" : ""}</div>`,
    );
  }
  if (row?.note) h.push(`<div class="${s.tipNote}">${esc(row.note)}</div>`);

  if (!isFc && fcYear != null) {
    const fc = forecastRows?.get(p.pcode);
    if (fc && fc.value != null) {
      h.push(
        `<div class="${s.tipRow}"><span>Prévision ${esc(schoolYear(fcYear))}</span><strong>${esc(fmt(fc.value, unit))}</strong></div>`,
      );
      if (fc.lo != null && fc.hi != null) {
        h.push(
          `<div class="${s.tipRow} ${s.tipThin}"><span>Intervalle</span><span>${esc(fmt(fc.lo))} à ${esc(fmt(fc.hi, unit))}</span></div>`,
        );
      }
    } else {
      h.push(
        `<div class="${s.tipRow} ${s.tipWait}"><span>Prévision ${esc(schoolYear(fcYear))}</span><span>en attente du modèle</span></div>`,
      );
    }
  }
  return h.join("");
}

/** Dashed outlines, parent boundaries: non-interactive overlays above the fills. */
const Overlay = memo(function Overlay({ data, style }: { data: FeatureCollection | Feature; style: L.PathOptions }) {
  return <GeoJSON data={data} style={() => style} interactive={false} />;
});

function Layer(props: ChoroplethMapProps) {
  const map = useMap();
  const layerRef = useRef<L.GeoJSON | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const tipPcode = useRef<string | null>(null);
  const [localHover, setLocalHover] = useState<string | null>(null);
  const [parent, setParent] = useState<{ level: Level; geo: GeoLevel } | null>(null);
  // Latest props for Leaflet callbacks created once per geometry mount.
  const live = useRef(props);
  useEffect(() => {
    live.current = props;
  });

  const { geo, level, valueByPcode, classes, selected } = props;
  const hovered = props.onHover ? (props.hovered ?? null) : localHover;

  const byPcode = useMemo(() => {
    const m = new Map<string, UnitFeature>();
    for (const f of geo?.features ?? []) m.set(f.properties.pcode, f);
    return m;
  }, [geo]);

  // ---- fills ----
  const styleFor = (pcode: string): L.PathOptions => {
    const fill = colorFor(live.current.valueByPcode.get(pcode)?.value, live.current.classes);
    return {
      fillColor: fill ?? NO_DATA_FILL,
      fillOpacity: 1,
      color: fill ? "#ffffff" : "#c3c8ce",
      weight: live.current.level === "commune" ? 0.4 : 0.7,
      opacity: 1,
    };
  };
  const restyle = () => {
    const layer = layerRef.current;
    if (!layer) return;
    ensureHatch(map);
    layer.eachLayer((l) => {
      const path = l as L.Path & { feature?: UnitFeature };
      const pcode = path.feature?.properties.pcode;
      if (pcode) path.setStyle(styleFor(pcode));
    });
  };
  // Recolour on any data change, without remounting geometry.
  useEffect(restyle, [valueByPcode, classes, level, map]);

  const byPcodeRef = useRef(byPcode);
  useEffect(() => {
    byPcodeRef.current = byPcode;
  }, [byPcode]);

  // ---- tooltip (own element: flips at the edges instead of being clipped by the map box) ----
  useEffect(() => {
    const el = L.DomUtil.create("div", s.tip, map.getContainer());
    el.hidden = true;
    // Visual aid only: the ranking and the unit panel carry the same values for assistive tech.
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
      el.innerHTML = tipHtml(f.properties, live.current);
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
    if (el && !el.hidden && f) el.innerHTML = tipHtml(f.properties, live.current);
  }, [byPcode, valueByPcode, props.indicator, props.year, props.forecastRows]);

  // ---- tight fit on the country; follows the column size (side columns fold) ----
  const bounds = useMemo(() => (geo && geo.features.length ? L.geoJSON(geo).getBounds() : null), [geo]);
  const autoFit = useRef(true);
  const fitting = useRef(false);
  useEffect(() => {
    const el = map.getContainer();
    const fit = () => {
      map.invalidateSize({ pan: false });
      if (!autoFit.current || !bounds || el.clientWidth === 0 || el.clientHeight === 0) return;
      fitting.current = true;
      map.fitBounds(bounds, { padding: [6, 6], animate: false });
      map.setMaxBounds(bounds.pad(0.6));
      fitting.current = false;
    };
    autoFit.current = true;
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // After a zoom or pan by the user, keep their view on resize (no refit).
    const onUser = () => {
      if (!fitting.current) autoFit.current = false;
    };
    map.on("zoomstart dragstart", onUser);
    return () => {
      ro.disconnect();
      map.off("zoomstart dragstart", onUser);
    };
  }, [map, bounds]);

  // Pan to the selected unit when it is not visible (zoomed in, selection from the list).
  useEffect(() => {
    const f = selected ? byPcode.get(selected) : undefined;
    if (!f) return;
    const b = L.geoJSON(f).getBounds();
    if (b.isValid() && !map.getBounds().contains(b)) {
      autoFit.current = false;
      map.fitBounds(b, { maxZoom: 9, padding: [40, 40] });
    }
  }, [map, selected, byPcode]);

  // Accessible name of the map region.
  useEffect(() => {
    const ind = props.indicator?.label ?? "Carte";
    map
      .getContainer()
      .setAttribute(
        "aria-label",
        `Carte : ${ind}, ${LEVEL_LABEL_PLURAL[level].toLowerCase()}, ${schoolYear(props.year)}. Zoom au clavier avec + et -.`,
      );
  }, [map, level, props.indicator, props.year]);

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
  const estData = useMemo<FeatureCollection>(() => ({ type: "FeatureCollection", features: estimated }), [estKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!geo) return null;
  const selFeature = selected ? byPcode.get(selected) : undefined;
  const hovFeature = hovered && hovered !== selected ? byPcode.get(hovered) : undefined;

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
        style={(f) => (f ? styleFor((f.properties as UnitProperties).pcode) : {})}
        onEachFeature={(feature, layer) => {
          const pcode = (feature as UnitFeature).properties.pcode;
          layer.on({
            click: () => live.current.onSelect(pcode),
            mouseover: (e: L.LeafletMouseEvent) => {
              setLocalHover(pcode);
              live.current.onHover?.(pcode);
              placeTip(pcode, e.containerPoint);
            },
            mousemove: (e: L.LeafletMouseEvent) => placeTip(pcode, e.containerPoint),
            mouseout: () => {
              setLocalHover(null);
              live.current.onHover?.(null);
              hideTip();
            },
          });
        }}
        eventHandlers={{ add: () => queueMicrotask(restyle) }}
      />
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
        {selFeature && (
          <>
            <Overlay key={`sel-halo:${selected}`} data={selFeature} style={{ color: "#ffffff", weight: 5, fill: false }} />
            <Overlay key={`sel:${selected}`} data={selFeature} style={{ color: INK, weight: 2.4, fill: false }} />
          </>
        )}
        {hovFeature && <Overlay key={`hov:${hovered}`} data={hovFeature} style={{ color: INK, weight: 2.6, fill: false }} />}
      </Pane>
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
      <ZoomControl position="bottomright" zoomInTitle="Zoom avant" zoomOutTitle="Zoom arrière" />
      <Layer {...props} />
    </MapContainer>
  );
}
