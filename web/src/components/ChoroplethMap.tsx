"use client";

// Leaflet choropleth. Loaded through next/dynamic with ssr:false (see Atlas.tsx).
// Geometry is mounted once per level; year/indicator changes only call setStyle().
import { useEffect, useRef } from "react";
import { GeoJSON, MapContainer, TileLayer, useMap } from "react-leaflet";
import type { Feature, Geometry } from "geojson";
import L from "leaflet";
import { colorFor, NO_DATA_FILL, type Classes } from "@/lib/classify";
import { fmt, LEVEL_LABEL } from "@/lib/format";
import type { GeoLevel, Indicator, Level, UnitProperties, ValueRow } from "@/lib/types";

export interface ChoroplethMapProps {
  geo: GeoLevel | null;
  level: Level;
  indicator: Indicator | null;
  year: number | null;
  valueByPcode: Map<string, ValueRow>;
  classes: Classes | null;
  selected: string | null;
  onSelect: (pcode: string) => void;
  /** Unit hovered in the ranking (linked hover); the map outlines it. */
  hovered?: string | null;
  /** Called with the pcode under the pointer, null when it leaves. */
  onHover?: (pcode: string | null) => void;
}

// CARTO Positron now needs an API key: default to OSM tiles (desaturated in CSS),
// override with NEXT_PUBLIC_TILE_URL (+ NEXT_PUBLIC_TILE_ATTRIBUTION) for another basemap.
const TILE_URL = process.env.NEXT_PUBLIC_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION =
  process.env.NEXT_PUBLIC_TILE_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">contributeurs OpenStreetMap</a>';

const BF_BOUNDS = L.latLngBounds([9.3, -5.6], [15.2, 2.5]);

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Injects the SVG hatch pattern used for "pas de donnée" into Leaflet's overlay SVG. */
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
  bg.setAttribute("fill", "#f3f3f3");
  const line = document.createElementNS(ns, "line");
  line.setAttribute("x1", "0");
  line.setAttribute("y1", "0");
  line.setAttribute("x2", "0");
  line.setAttribute("y2", "6");
  line.setAttribute("stroke", "#9a9a9a");
  line.setAttribute("stroke-width", "1.2");
  pattern.append(bg, line);
  defs.appendChild(pattern);
}

function Layer(props: ChoroplethMapProps) {
  const map = useMap();
  const layerRef = useRef<L.GeoJSON | null>(null);
  const hoverRef = useRef<string | null>(null);
  // Latest props for Leaflet callbacks created once per geometry mount.
  const live = useRef(props);
  useEffect(() => {
    live.current = props;
  });

  const styleFor = (pcode: string): L.PathOptions => {
    const { valueByPcode, classes, selected } = live.current;
    const row = valueByPcode.get(pcode);
    const fill = colorFor(row?.value, classes);
    const isSel = pcode === selected;
    const isHover = pcode === hoverRef.current;
    return {
      fillColor: fill ?? NO_DATA_FILL,
      fillOpacity: fill ? 0.88 : 1,
      color: isSel ? "#16191d" : isHover ? "#2c5a85" : fill ? "#ffffff" : "#a7abb0",
      weight: isSel ? 2.6 : isHover ? 2 : 0.7,
      dashArray: row?.is_estimated && !isSel ? "3 3" : undefined,
      opacity: 1,
    };
  };
  // estimated units get a dark dashed outline so they stand out on any fill
  const finalStyle = (pcode: string): L.PathOptions => {
    const s = styleFor(pcode);
    const row = live.current.valueByPcode.get(pcode);
    if (row?.is_estimated && pcode !== live.current.selected && pcode !== hoverRef.current) {
      return { ...s, color: "#16191d", weight: 1.2 };
    }
    return s;
  };

  const restyle = () => {
    const layer = layerRef.current;
    if (!layer) return;
    ensureHatch(map);
    layer.eachLayer((l) => {
      const path = l as L.Path & { feature?: Feature<Geometry, UnitProperties> };
      const pcode = path.feature?.properties.pcode;
      if (!pcode) return;
      path.setStyle(finalStyle(pcode));
      if (pcode === live.current.selected && path.getElement()?.nextSibling) path.bringToFront();
    });
  };

  // Recolour on any data/selection change, without remounting geometry.
  useEffect(restyle);

  // Keep Leaflet in sync when the drawer opens/closes or the window resizes.
  // Fit the country once the container has a real size: a map mounted in a hidden
  // pane has 0×0 px, and fitting then zooms to the maximum.
  useEffect(() => {
    const el = map.getContainer();
    let fitted = false;
    const fit = () => {
      if (fitted || el.clientWidth === 0 || el.clientHeight === 0) return;
      map.invalidateSize({ pan: false });
      map.fitBounds(BF_BOUNDS, { padding: [8, 8] });
      fitted = true;
    };
    fit();
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [map]);

  // Pan to the selected unit when it is not visible (e.g. selection from URL or list).
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !props.selected) return;
    layer.eachLayer((l) => {
      const path = l as L.Polygon & { feature?: Feature<Geometry, UnitProperties> };
      if (path.feature?.properties.pcode === props.selected) {
        const b = path.getBounds();
        if (!map.getBounds().contains(b)) map.fitBounds(b, { maxZoom: 8, padding: [40, 40] });
      }
    });
  }, [map, props.selected, props.geo]);

  if (!props.geo) return null;

  const tooltip = (feature: Feature<Geometry, UnitProperties>) => {
    const { valueByPcode, indicator, year, level } = live.current;
    const p = feature.properties;
    const row = valueByPcode.get(p.pcode);
    const parent = p.adm2_name ?? p.adm1_name;
    const lines = [
      `<div class="tip-name">${esc(p.name)}</div>`,
      `<div class="tip-meta">${esc(LEVEL_LABEL[level])}${parent ? ` · ${esc(parent)}` : ""}</div>`,
    ];
    if (indicator) {
      lines.push(
        `<div>${esc(indicator.label)}${year ? ` (${year})` : ""} : <strong>${esc(fmt(row?.value, indicator.unit))}</strong></div>`,
      );
      if (row?.kind === "forecast") {
        lines.push(
          `<div class="tip-meta">Prévision${row.lo != null && row.hi != null ? ` · intervalle ${esc(fmt(row.lo))} – ${esc(fmt(row.hi))}` : ""}</div>`,
        );
      }
      if (row?.is_estimated) lines.push(`<div class="tip-meta">Valeur estimée (province créée en 2025)</div>`);
    }
    return lines.join("");
  };

  return (
    <GeoJSON
      key={`${props.level}:${props.geo.features.length}`}
      ref={layerRef}
      data={props.geo}
      style={(f) => (f ? finalStyle((f.properties as UnitProperties).pcode) : {})}
      onEachFeature={(feature, layer) => {
        const f = feature as Feature<Geometry, UnitProperties>;
        const pcode = f.properties.pcode;
        layer.bindTooltip(() => tooltip(f), { sticky: true, className: "unit-tip", direction: "top", offset: [0, -6] });
        layer.on({
          click: () => live.current.onSelect(pcode),
          mouseover: (e) => {
            hoverRef.current = pcode;
            const path = e.target as L.Path;
            // no bringToFront here: re-inserting the SVG node under the cursor swallows clicks
            path.setStyle(finalStyle(pcode));
          },
          mouseout: (e) => {
            hoverRef.current = null;
            const path = e.target as L.Path;
            path.setStyle(finalStyle(pcode));
          },
        });
      }}
      eventHandlers={{ add: () => queueMicrotask(restyle) }}
    />
  );
}

export default function ChoroplethMap(props: ChoroplethMapProps) {
  return (
    <MapContainer
      bounds={BF_BOUNDS}
      minZoom={5}
      maxZoom={11}
      zoomSnap={0.25}
      scrollWheelZoom
      style={{ height: "100%", width: "100%" }}
      attributionControl
    >
      <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} className="basemap" />
      <Layer {...props} />
    </MapContainer>
  );
}
