import React, { useMemo, useRef, useState } from 'react';
import {
  geoAzimuthalEqualArea,
  geoEqualEarth,
  geoGraticule10,
  geoMercator,
  geoNaturalEarth1,
  geoPath,
  geoTransverseMercator,
  type GeoProjection,
} from 'd3-geo';
import { scaleLinear, scaleLog, scaleSqrt } from 'd3-scale';
import { feature } from 'topojson-client';
import { Maximize2, Minus, Plus } from 'lucide-react';
import {
  getPointMetricUnit,
  getPointMetricValue,
  getRecordMetricValue,
} from '../metrics';
import {
  ASPECT_RATIOS,
  formatFinnishNumber,
  makeCustomInterpolator,
  PALETTES,
  resolveTheme,
} from '../themes';
import type { LabelMode, MapLayer, MapProject } from '../types';

interface MapCanvasProps {
  project: MapProject;
  topology: any | null;
  svgRef: React.RefObject<SVGSVGElement | null>;
  loading?: boolean;
  onMoveLabel?: (layerId: string, pointIndex: number, offset: [number, number]) => void;
}

interface TooltipState {
  x: number;
  y: number;
  title: string;
  detail: string;
}

function buildProjection(
  project: MapProject,
  features: GeoJSON.FeatureCollection,
  mapBox: { x: number; y: number; w: number; h: number }
): GeoProjection {
  const pad = 26;
  const extent: [[number, number], [number, number]] = [
    [mapBox.x + pad, mapBox.y + pad],
    [mapBox.x + mapBox.w - pad, mapBox.y + mapBox.h - pad],
  ];

  const projId = project.projection;

  if (projId === 'finland' || project.basemap === 'finland_maakunnat' || project.basemap === 'finland_kunnat') {
    const p = geoTransverseMercator().rotate([-26, 0, 0]);
    if (features.features.length > 0) {
      p.fitExtent(extent, features);
    }
    return p;
  }

  if (projId === 'europe' || project.basemap === 'europe') {
    const europeFrame: GeoJSON.Feature<GeoJSON.MultiPoint> = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiPoint',
        coordinates: [
          [-9.5, 37.5],
          [32.5, 37.5],
          [32.5, 69.5],
          [-9.5, 69.5],
          [14, 36],
          [18, 70.2],
        ],
      },
    };
    const p = geoAzimuthalEqualArea().rotate([-13, -55, 0]);
    p.fitExtent(extent, europeFrame);
    return p;
  }

  let p: GeoProjection;
  if (projId === 'naturalEarth') {
    p = geoNaturalEarth1();
  } else if (projId === 'mercator') {
    p = geoMercator();
  } else {
    p = geoEqualEarth();
  }

  if (features.features.length > 0) {
    const filtered: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: features.features.filter((f) => String((f.properties as any)?._code) !== '010'),
    };
    p.fitExtent(extent, filtered.features.length ? filtered : features);
  }
  return p;
}

function makeColorScale(layer: MapLayer) {
  const records = layer.records ?? [];
  const valueField = layer.valueField || 'value';
  const palette =
    layer.palette === 'custom'
      ? makeCustomInterpolator(layer.customMinColor || '#E7EFF4', layer.customMaxColor || '#185A70')
      : PALETTES[layer.palette && layer.palette in PALETTES ? (layer.palette as keyof typeof PALETTES) : 'blues'];

  const values = records
    .map((r) => getRecordMetricValue(r, valueField))
    .filter((v) => Number.isFinite(v));

  if (values.length === 0) {
    return {
      getColor: () => '#cccccc',
      min: 0,
      max: 1,
      palette,
    };
  }
  const min = Math.min(...values);
  const max = Math.max(...values);

  if (palette.diverging && min < 0 && max > 0) {
    const absMax = Math.max(Math.abs(min), Math.abs(max));
    const norm = scaleLinear().domain([-absMax, 0, absMax]).range([0, 0.5, 1]).clamp(true);
    return {
      getColor: (v: number) => palette.interpolator(norm(v)),
      min: -absMax,
      max: absMax,
      palette,
    };
  }

  if (layer.scaleType === 'log' && min > 0 && max > min) {
    const norm = scaleLog().domain([min, max]).range([0, 1]).clamp(true);
    return {
      getColor: (v: number) => palette.interpolator(norm(Math.max(v, min))),
      min,
      max,
      palette,
    };
  }

  const norm = scaleLinear().domain([min, max === min ? min + 1 : max]).range([0, 1]).clamp(true);
  return {
    getColor: (v: number) => palette.interpolator(norm(v)),
    min,
    max,
    palette,
  };
}

function buildCurvedArcPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  curvature: number
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1 || Math.abs(curvature) < 0.005) {
    return `M${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  // Positive curvature bends right of travel vector (south for W->E); negative bends north/upward
  const bend = Math.min(dist * 0.45, 165) * curvature;
  const cx = midX - (dy / dist) * bend;
  const cy = midY + (dx / dist) * bend;
  return `M${x1.toFixed(1)},${y1.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
}

function effectiveLabelMode(layer: MapLayer): LabelMode {
  if (layer.labelMode) return layer.labelMode;
  return layer.showLabels ? 'auto' : 'none';
}

export const MapCanvas: React.FC<MapCanvasProps> = ({
  project,
  topology,
  svgRef,
  loading,
  onMoveLabel,
}) => {
  const theme = resolveTheme(project.theme, project.customColors);
  const ratio = ASPECT_RATIOS[project.aspectRatio || '16:9'];
  const { width, height } = ratio;

  const headerH = 92;
  const footerH = 44;
  const sidePad = 28;
  const mapBox = {
    x: sidePad,
    y: headerH,
    w: width - sidePad * 2,
    h: height - headerH - footerH,
  };

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const labelDrag = useRef<{
    layerId: string;
    pointIndex: number;
    startClientX: number;
    startClientY: number;
    origDx: number;
    origDy: number;
  } | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const projectKey = `${project.id}:${project.basemap}:${project.projection}:${project.aspectRatio}`;
  const prevKey = useRef(projectKey);
  if (prevKey.current !== projectKey) {
    prevKey.current = projectKey;
    if (zoom !== 1) setZoom(1);
    if (pan.x !== 0 || pan.y !== 0) setPan({ x: 0, y: 0 });
  }

  const geoFeatures = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!topology || !topology.objects) {
      return { type: 'FeatureCollection', features: [] };
    }
    const firstKey = Object.keys(topology.objects)[0];
    if (!firstKey) return { type: 'FeatureCollection', features: [] };
    return feature(topology, topology.objects[firstKey]) as unknown as GeoJSON.FeatureCollection;
  }, [topology]);

  const projection = useMemo(
    () => buildProjection(project, geoFeatures, mapBox),
    [project.basemap, project.projection, geoFeatures, mapBox.x, mapBox.y, mapBox.w, mapBox.h]
  );

  const pathGen = useMemo(() => geoPath(projection), [projection]);

  const activeChoropleth = useMemo(
    () => project.layers.find((l) => l.visible && l.type === 'choropleth' && (l.records?.length ?? 0) > 0) || null,
    [project.layers]
  );

  const choroplethMap = useMemo(() => {
    const map = new Map<string, { value: number; name: string }>();
    if (activeChoropleth?.records) {
      const vf = activeChoropleth.valueField || 'value';
      for (const r of activeChoropleth.records) {
        map.set(String(r.code), { value: getRecordMetricValue(r, vf), name: r.name });
      }
    }
    return map;
  }, [activeChoropleth]);

  const colorInfo = useMemo(
    () => (activeChoropleth ? makeColorScale(activeChoropleth) : null),
    [activeChoropleth]
  );

  const legendEntries = useMemo(() => {
    const entries: { id: string; name: string; type: MapLayer['type']; color: string; dashArray?: string }[] = [];
    for (const l of project.layers) {
      if (!l.visible || l.type === 'choropleth') continue;
      if (l.negativeColor && l.type === 'points') {
        const rawLabel =
          l.sizeField && l.sizeField !== 'value'
            ? l.sizeField === 'vertical'
              ? 'Korkeusero (m)'
              : l.sizeField === 'lifts'
              ? 'Hissit'
              : l.sizeField
            : l.name;
        const shortBase = rawLabel.length > 24 ? rawLabel.slice(0, 23).trimEnd() + '…' : rawLabel;
        entries.push({
          id: `${l.id}-pos`,
          name: `${shortBase} ≥ 0`,
          type: l.type,
          color: l.color || theme.accent,
        });
        entries.push({
          id: `${l.id}-neg`,
          name: `${shortBase} < 0`,
          type: l.type,
          color: l.negativeColor,
        });
      } else {
        entries.push({
          id: l.id,
          name: l.name,
          type: l.type,
          color: l.color || theme.accent,
          dashArray: l.dashArray,
        });
      }
    }
    return entries;
  }, [project.layers, theme.accent]);

  // Labels with support for labelMode ('none' | 'auto' | 'all'), custom font size, and drag offsets!
  const renderedLabels = useMemo(() => {
    const accepted: {
      x: number;
      y: number;
      dx: number;
      dy: number;
      text: string;
      highlight?: boolean;
      fontSize: number;
      layerId: string;
      pointIndex: number;
      key: string;
    }[] = [];

    const pointLayers = project.layers.filter((l) => l.visible && l.type === 'points');

    for (const layer of pointLayers) {
      const mode = effectiveLabelMode(layer);
      if (mode === 'none') continue;

      const sizeField = layer.sizeField || 'value';
      const fontSize = layer.labelFontSize ?? 10.5;
      const indexed = (layer.points ?? []).map((pt, idx) => ({ pt, idx }));
      indexed.sort(
        (a, b) =>
          (b.pt.highlight ? 1e9 : Math.abs(getPointMetricValue(b.pt, sizeField))) -
          (a.pt.highlight ? 1e9 : Math.abs(getPointMetricValue(a.pt, sizeField)))
      );

      for (const { pt, idx } of indexed) {
        if (mode === 'auto' && pt.showLabel === false) continue;
        const coords = projection([pt.lon, pt.lat]);
        if (!coords) continue;
        const [x, y] = coords;
        if (x < mapBox.x - 10 || x > mapBox.x + mapBox.w + 10 || y < mapBox.y - 10 || y > mapBox.y + mapBox.h + 10) {
          continue;
        }
        const [dx, dy] = pt.labelOffset ?? [0, 0];
        const lx = x + dx;
        const ly = y + dy;

        if (mode === 'auto' && !pt.highlight && !pt.labelOffset) {
          const overlaps = accepted.some((a) => Math.abs(a.x + a.dx - lx) < 54 && Math.abs(a.y + a.dy - ly) < 14);
          if (overlaps) continue;
        }

        accepted.push({
          x,
          y,
          dx,
          dy,
          text: pt.name,
          highlight: pt.highlight,
          fontSize: pt.highlight ? fontSize + 1.5 : fontSize,
          layerId: layer.id,
          pointIndex: idx,
          key: `${layer.id}-${idx}`,
        });
      }
    }
    return accepted;
  }, [project.layers, projection, mapBox.x, mapBox.y, mapBox.w, mapBox.h]);

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0 || labelDrag.current) return;
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
  };

  const handleLabelMouseDown = (
    e: React.MouseEvent<SVGTextElement>,
    layerId: string,
    pointIndex: number,
    origDx: number,
    origDy: number
  ) => {
    if (!onMoveLabel || e.button !== 0) return;
    e.stopPropagation();
    labelDrag.current = {
      layerId,
      pointIndex,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origDx,
      origDy,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (labelDrag.current && onMoveLabel && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const scaleX = width / Math.max(rect.width, 1);
      const scaleY = height / Math.max(rect.height, 1);
      const dScreenX = (e.clientX - labelDrag.current.startClientX) * scaleX / zoom;
      const dScreenY = (e.clientY - labelDrag.current.startClientY) * scaleY / zoom;
      onMoveLabel(labelDrag.current.layerId, labelDrag.current.pointIndex, [
        Math.round((labelDrag.current.origDx + dScreenX) * 10) / 10,
        Math.round((labelDrag.current.origDy + dScreenY) * 10) / 10,
      ]);
      return;
    }

    if (!dragging || !dragStart.current) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    setPan({ x: dragStart.current.px + dx, y: dragStart.current.py + dy });
  };

  const stopDrag = () => {
    setDragging(false);
    dragStart.current = null;
    labelDrag.current = null;
  };

  const showTip = (e: React.MouseEvent, title: string, detail: string) => {
    if (labelDrag.current) return;
    const rect = e.currentTarget.closest('.canvas-stage')?.getBoundingClientRect();
    if (!rect) return;
    setTooltip({
      x: e.clientX - rect.left + 14,
      y: e.clientY - rect.top - 12,
      title,
      detail,
    });
  };

  const mapTransform = `translate(${mapBox.x + mapBox.w / 2 + pan.x}, ${mapBox.y + mapBox.h / 2 + pan.y}) scale(${zoom}) translate(${-(mapBox.x + mapBox.w / 2)}, ${-(mapBox.y + mapBox.h / 2)})`;

  const adaptColor = (hex: string | undefined, fallback: string) => {
    const c = (hex || fallback).toUpperCase();
    if (project.theme === 'midnight-slate' && ['#263238', '#1A2228', '#1F2933', '#111111'].includes(c)) {
      return '#D2DCE6';
    }
    return hex || fallback;
  };

  const truncateLabel = (text: string, maxLen: number) =>
    text.length > maxLen ? text.slice(0, maxLen - 1).trimEnd() + '…' : text;

  const hasLegend = Boolean(colorInfo || legendEntries.length > 0);
  const legendWidth = 268;
  const maxLegendRows = 10;
  const visibleLegendCount = Math.min(legendEntries.length, maxLegendRows);
  const legendRowH = visibleLegendCount > 6 ? 18 : 20;
  const legendHeight =
    (colorInfo ? 64 : 0) +
    (visibleLegendCount > 0 ? visibleLegendCount * legendRowH + 18 : 0) +
    (colorInfo && visibleLegendCount > 0 ? 10 : 0);

  // Collect arrowhead marker definitions for arc layers with showArrows enabled
  const arrowDefs = useMemo(() => {
    return project.layers
      .filter((l) => l.visible && l.type === 'arcs' && l.showArrows)
      .flatMap((l) => {
        const list = [{ id: `arrow-${l.id}`, color: adaptColor(l.color, '#0F5C78') }];
        if (l.secondaryColor) {
          list.push({ id: `arrow-${l.id}-sec`, color: adaptColor(l.secondaryColor, '#C85A32') });
        }
        return list;
      });
  }, [project.layers, project.theme]);

  return (
    <div className="canvas-stage" onMouseLeave={() => { stopDrag(); setTooltip(null); }}>
      {loading && (
        <div className="canvas-loading-pill">
          <span className="spinner-dot" />
          Haetaan kartta-aineistoa…
        </div>
      )}

      <div className="canvas-zoom-controls" aria-label="Kartan zoomaus">
        <button
          id="zoom-in-btn"
          type="button"
          className="zoom-btn"
          title="Lähennä"
          onClick={() => setZoom((z) => Math.min(z * 1.25, 6))}
        >
          <Plus size={15} />
        </button>
        <button
          id="zoom-out-btn"
          type="button"
          className="zoom-btn"
          title="Loitonna"
          onClick={() => setZoom((z) => Math.max(z / 1.25, 0.7))}
        >
          <Minus size={15} />
        </button>
        <button
          id="zoom-reset-btn"
          type="button"
          className="zoom-btn"
          title="Sovita näkymään"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
        >
          <Maximize2 size={14} />
        </button>
      </div>

      <div className="artboard-frame">
        <svg
          ref={svgRef}
          id="maupertuis-map-svg"
          viewBox={`0 0 ${width} ${height}`}
          className={`map-svg ${dragging ? 'is-dragging' : ''}`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={stopDrag}
          role="img"
          aria-label={project.title}
        >
          <defs>
            <clipPath id="map-viewport-clip">
              <rect x={mapBox.x} y={mapBox.y} width={mapBox.w} height={mapBox.h} rx={4} />
            </clipPath>
            <linearGradient id="choropleth-legend-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              {colorInfo?.palette.swatches.map((hex, i, arr) => (
                <stop key={i} offset={`${(i / (arr.length - 1)) * 100}%`} stopColor={hex} />
              ))}
            </linearGradient>
            {arrowDefs.map((ad) => (
              <marker
                key={ad.id}
                id={ad.id}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
                markerUnits="strokeWidth"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={ad.color} />
              </marker>
            ))}
          </defs>

          {/* Outer archival canvas background */}
          <rect id="layer-canvas-bg" x={0} y={0} width={width} height={height} fill={theme.canvasBg} />

          {/* Header typography (Title + Subtitle) */}
          <g id="layer-header">
            <text
              x={sidePad}
              y={42}
              fill={theme.titleColor}
              fontFamily="Newsreader, Georgia, serif"
              fontSize={27}
              fontWeight={600}
              letterSpacing="-0.015em"
            >
              {project.title}
            </text>
            <text
              x={sidePad}
              y={68}
              fill={theme.subtitleColor}
              fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
              fontSize={13.5}
              fontWeight={400}
            >
              {project.subtitle}
            </text>
            <line
              x1={sidePad}
              y1={82}
              x2={width - sidePad}
              y2={82}
              stroke={theme.legendBorder}
              strokeWidth={1}
            />
          </g>

          {/* Map viewport frame */}
          <rect
            id="layer-ocean"
            x={mapBox.x}
            y={mapBox.y}
            width={mapBox.w}
            height={mapBox.h}
            rx={4}
            fill={theme.oceanBg}
            stroke={theme.legendBorder}
            strokeWidth={0.8}
          />

          {/* Clipped geographic canvas */}
          <g clipPath="url(#map-viewport-clip)">
            <g transform={mapTransform}>
              {/* Optional subtle graticule */}
              {project.showGraticule && (
                <path
                  id="layer-graticule"
                  d={pathGen(geoGraticule10()) || ''}
                  fill="none"
                  stroke={theme.graticuleStroke}
                  strokeWidth={0.6 / zoom}
                  strokeDasharray="2,3"
                />
              )}

              {/* Basemap & Choropleth polygons */}
              <g id="layer-basemap">
                {geoFeatures.features.map((feat, idx) => {
                  const props = (feat.properties || {}) as Record<string, any>;
                  const code = String(props._code ?? feat.id ?? idx);
                  const name = String(props._name ?? props.name ?? code);
                  if (project.basemap === 'world' && code === '010') return null;

                  const rec = choroplethMap.get(code);
                  const fill = rec && colorInfo ? colorInfo.getColor(rec.value) : theme.landFill;
                  const fillOp = rec && activeChoropleth?.opacity !== undefined ? activeChoropleth.opacity : 1;
                  const d = pathGen(feat);
                  if (!d) return null;

                  return (
                    <path
                      key={code + '-' + idx}
                      d={d}
                      fill={fill}
                      fillOpacity={fillOp}
                      stroke={theme.landStroke}
                      strokeWidth={(project.basemap === 'finland_kunnat' ? 0.5 : 0.9) / zoom}
                      className="map-region-path"
                      onMouseMove={(e) =>
                        showTip(
                          e,
                          name,
                          rec
                            ? `${formatFinnishNumber(rec.value)}${activeChoropleth?.unit ? ' ' + activeChoropleth.unit : ''}`
                            : 'Ei arvoa'
                        )
                      }
                      onMouseLeave={() => setTooltip(null)}
                    />
                  );
                })}
              </g>

              {/* Buffer / spatial radius layers */}
              <g id="layer-buffers">
                {project.layers
                  .filter((l) => l.visible && l.type === 'buffer' && l.geojson)
                  .map((layer) => {
                    const d = pathGen(layer.geojson as any);
                    if (!d) return null;
                    const dash =
                      layer.dashArray === 'none' ? undefined : layer.dashArray || '7,4';
                    return (
                      <path
                        key={layer.id}
                        d={d}
                        fill={layer.color || '#C85A32'}
                        fillOpacity={layer.fillOpacity ?? 0.08}
                        stroke={layer.color || '#C85A32'}
                        strokeWidth={(layer.strokeWidth ?? 2) / zoom}
                        strokeDasharray={dash}
                      />
                    );
                  })}
              </g>

              {/* Line corridor layers (highways, railways, waterways) */}
              <g id="layer-lines">
                {project.layers
                  .filter((l) => l.visible && l.type === 'lines' && l.geojson)
                  .map((layer) => {
                    const fc = layer.geojson as GeoJSON.FeatureCollection;
                    const feats = fc.type === 'FeatureCollection' ? fc.features : [layer.geojson as GeoJSON.Feature];
                    const strokeColor = adaptColor(layer.color, '#B84A27');
                    return (
                      <g key={layer.id} opacity={layer.opacity ?? 0.9}>
                        {feats.map((f, i) => {
                          const d = pathGen(f);
                          if (!d) return null;
                          return (
                            <path
                              key={i}
                              d={d}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={(layer.strokeWidth ?? 2) / zoom}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeDasharray={layer.dashArray && layer.dashArray !== 'none' ? layer.dashArray : undefined}
                              onMouseMove={(e) =>
                                showTip(e, layer.name, String((f.properties as any)?.name || ''))
                              }
                              onMouseLeave={() => setTooltip(null)}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
              </g>

              {/* Flow / Flight Arc layers */}
              <g id="layer-arcs">
                {project.layers
                  .filter((l) => l.visible && l.type === 'arcs' && (l.arcs?.length ?? 0) > 0)
                  .map((layer) => {
                    const arcs = layer.arcs ?? [];
                    const maxVal = Math.max(...arcs.map((a) => a.value || 1), 1);
                    const maxW = layer.arcMaxWidth ?? 5.2;
                    const minW = Math.max(0.8, maxW * 0.2);
                    const widthScale = scaleSqrt().domain([0, maxVal]).range([minW, maxW]);
                    const widthMode = layer.arcWidthMode || 'proportional';

                    return (
                      <g key={layer.id} opacity={layer.opacity ?? 0.85}>
                        {arcs.map((arc, i) => {
                          const p1 = projection(arc.from);
                          const p2 = projection(arc.to);
                          if (!p1 || !p2) return null;

                          const curvature =
                            layer.arcCurvature !== undefined
                              ? layer.arcCurvature
                              : 0.42 * (arc.curveSign ?? 1);

                          const d = buildCurvedArcPath(p1[0], p1[1], p2[0], p2[1], curvature);
                          const isSec = arc.category === 'Kotimaa' && Boolean(layer.secondaryColor);
                          const strokeColor = isSec
                            ? adaptColor(layer.secondaryColor, '#C85A32')
                            : adaptColor(layer.color, '#0F5C78');
                          const sw =
                            (widthMode === 'fixed' ? maxW * 0.5 : widthScale(arc.value || 1)) / zoom;
                          const markerId = layer.showArrows
                            ? `url(#arrow-${layer.id}${isSec ? '-sec' : ''})`
                            : undefined;

                          return (
                            <path
                              key={i}
                              d={d}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={sw}
                              strokeLinecap="round"
                              markerEnd={markerId}
                              className="map-arc-path"
                              onMouseMove={(e) =>
                                showTip(
                                  e,
                                  `${arc.fromName} → ${arc.toName}`,
                                  `${formatFinnishNumber(arc.value)}${layer.unit ? ' ' + layer.unit : ''}`
                                )
                              }
                              onMouseLeave={() => setTooltip(null)}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
              </g>

              {/* Point & Proportional Bubble & Density layers */}
              <g id="layer-points">
                {project.layers
                  .filter((l) => l.visible && l.type === 'points' && (l.points?.length ?? 0) > 0)
                  .map((layer) => {
                    const pts = layer.points ?? [];
                    const sizeField = layer.sizeField || 'value';
                    const metricUnit = getPointMetricUnit(layer, sizeField);
                    const pScale = layer.pointScale ?? 1.0;
                    const maxVal = Math.max(...pts.map((p) => Math.abs(getPointMetricValue(p, sizeField))), 1);
                    const rScale =
                      layer.sizeMode === 'density'
                        ? scaleSqrt().domain([0, maxVal]).range([1.3 * pScale, 6.2 * pScale])
                        : scaleSqrt().domain([0, maxVal]).range([3.2 * pScale, 13.5 * pScale]);

                    return (
                      <g key={layer.id} opacity={layer.opacity ?? 0.92}>
                        {pts.map((pt, i) => {
                          const coords = projection([pt.lon, pt.lat]);
                          if (!coords) return null;
                          const [x, y] = coords;
                          const metricVal = getPointMetricValue(pt, sizeField);
                          const absVal = Math.abs(metricVal);
                          const r =
                            layer.sizeMode === 'fixed'
                              ? (pt.highlight ? 5.5 : 3.4) * pScale / zoom
                              : Math.max(2.0, rScale(absVal)) / zoom;
                          const isNeg = Boolean(layer.negativeColor) && metricVal < 0;
                          const fill = isNeg
                            ? layer.negativeColor!
                            : pt.highlight
                            ? '#C85A32'
                            : adaptColor(layer.color, '#1E6F8C');

                          return (
                            <circle
                              key={i}
                              cx={x}
                              cy={y}
                              r={r}
                              fill={fill}
                              stroke={layer.sizeMode === 'density' ? 'none' : theme.canvasBg}
                              strokeWidth={(pt.highlight ? 2.0 : 1.1) / zoom}
                              className="map-point-circle"
                              onMouseMove={(e) => {
                                const parts: string[] = [];
                                if (metricVal !== 0 || pt.value !== undefined) {
                                  parts.push(
                                    `${formatFinnishNumber(metricVal)}${metricUnit ? ' ' + metricUnit : ''}`
                                  );
                                }
                                if (sizeField !== 'vertical' && pt.vertical) {
                                  parts.push(`korkeusero ${pt.vertical} m`);
                                }
                                if (sizeField !== 'value' && pt.value && layer.unit) {
                                  parts.push(`${formatFinnishNumber(pt.value)} ${layer.unit}`);
                                }
                                showTip(e, pt.name, parts.join(' · '));
                              }}
                              onMouseLeave={() => setTooltip(null)}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
              </g>

              {/* Regional value labels for maakunta choropleth when enabled */}
              {activeChoropleth?.showValues && project.basemap === 'finland_maakunnat' && (
                <g id="layer-region-values">
                  {geoFeatures.features.map((feat, idx) => {
                    const props = (feat.properties || {}) as Record<string, any>;
                    const code = String(props._code ?? '');
                    const rec = choroplethMap.get(code);
                    if (!rec) return null;
                    const c = pathGen.centroid(feat);
                    if (!c || Number.isNaN(c[0]) || Number.isNaN(c[1])) return null;
                    return (
                      <text
                        key={`rv-${code}-${idx}`}
                        x={c[0]}
                        y={c[1]}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontFamily="JetBrains Mono, monospace"
                        fontSize={9.5 / zoom}
                        fontWeight={600}
                        fill={theme.labelColor}
                        stroke={theme.labelHalo}
                        strokeWidth={2.6 / zoom}
                        paintOrder="stroke"
                        pointerEvents="none"
                      >
                        {formatFinnishNumber(rec.value)}
                      </text>
                    );
                  })}
                </g>
              )}

              {/* Point & city labels — draggable directly on the canvas! */}
              <g id="layer-labels">
                {renderedLabels.map((lbl) => (
                  <text
                    key={lbl.key}
                    x={lbl.x + lbl.dx + (lbl.highlight ? 8 : 6) / zoom}
                    y={lbl.y + lbl.dy + 3.5 / zoom}
                    fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                    fontSize={lbl.fontSize / zoom}
                    fontWeight={lbl.highlight ? 700 : 500}
                    fill={theme.labelColor}
                    stroke={theme.labelHalo}
                    strokeWidth={3 / zoom}
                    paintOrder="stroke"
                    className={onMoveLabel ? 'draggable-map-label' : undefined}
                    onMouseDown={(e) =>
                      handleLabelMouseDown(e, lbl.layerId, lbl.pointIndex, lbl.dx, lbl.dy)
                    }
                  >
                    {lbl.text}
                  </text>
                ))}
              </g>

              {/* Per-ring population callout badges on concentric radius circles */}
              {(() => {
                const visibleBuffers = project.layers.filter(
                  (l) => l.visible && l.type === 'buffer' && l.geojson
                );
                if (visibleBuffers.length < 2) return null;
                return (
                  <g id="layer-buffer-labels">
                    {visibleBuffers.map((layer) => {
                      const feat = layer.geojson as GeoJSON.Feature;
                      const props = (feat.properties || {}) as Record<string, any>;
                      const callout = typeof props.callout === 'string' ? props.callout : '';
                      if (
                        !callout ||
                        typeof props.label_lon !== 'number' ||
                        typeof props.label_lat !== 'number'
                      ) {
                        return null;
                      }
                      const rimPt = projection([props.label_lon, props.label_lat]);
                      const centerPt =
                        typeof props.center_lon === 'number' && typeof props.center_lat === 'number'
                          ? projection([props.center_lon, props.center_lat])
                          : null;
                      if (!rimPt) return null;

                      const [rx, ry] = rimPt;
                      let ux = 0;
                      let uy = -1;
                      if (centerPt) {
                        const dx = rx - centerPt[0];
                        const dy = ry - centerPt[1];
                        const len = Math.hypot(dx, dy) || 1;
                        ux = dx / len;
                        uy = dy / len;
                      }

                      const tickLen = 14 / zoom;
                      const ax = rx + ux * tickLen;
                      const ay = ry + uy * tickLen;
                      const ringColor = adaptColor(layer.color, '#C85A32');
                      const fontSize = 10 / zoom;
                      const padX = 7 / zoom;
                      const boxH = 19 / zoom;
                      const boxW = Math.max(82, callout.length * 6.05 + 16) / zoom;

                      let boxX = ax - boxW / 2;
                      let boxY = ay - boxH / 2;
                      if (ux < -0.35) {
                        boxX = ax - boxW;
                      } else if (ux > 0.35) {
                        boxX = ax;
                      } else if (uy < 0) {
                        boxY = ay - boxH;
                      } else {
                        boxY = ay;
                      }

                      return (
                        <g key={`buf-lbl-${layer.id}`}>
                          <line
                            x1={rx}
                            y1={ry}
                            x2={ax}
                            y2={ay}
                            stroke={ringColor}
                            strokeWidth={1.3 / zoom}
                          />
                          <circle
                            cx={rx}
                            cy={ry}
                            r={2.8 / zoom}
                            fill={ringColor}
                            stroke={theme.legendBg}
                            strokeWidth={1 / zoom}
                          />
                          <rect
                            x={boxX}
                            y={boxY}
                            width={boxW}
                            height={boxH}
                            rx={4 / zoom}
                            fill={theme.legendBg}
                            fillOpacity={0.96}
                            stroke={ringColor}
                            strokeWidth={1.25 / zoom}
                          />
                          <circle
                            cx={boxX + padX + 2.5 / zoom}
                            cy={boxY + boxH / 2}
                            r={3 / zoom}
                            fill={ringColor}
                          />
                          <text
                            x={boxX + padX + 8.5 / zoom}
                            y={boxY + boxH / 2 + 3.4 / zoom}
                            fontFamily="JetBrains Mono, monospace"
                            fontSize={fontSize}
                            fontWeight={600}
                            fill={theme.titleColor}
                          >
                            {callout}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })()}
            </g>
          </g>

          {/* Spatial analysis KPI callout box (single or multi-ring table) */}
          {project.analysisSummary?.rings && project.analysisSummary.rings.length > 1 ? (
            <g id="layer-kpi" transform={`translate(${mapBox.x + 16}, ${mapBox.y + 16})`}>
              {(() => {
                const rings = project.analysisSummary!.rings!;
                const cardW = 304;
                const cardH = 44 + rings.length * 24 + 18;
                return (
                  <>
                    <rect
                      x={0}
                      y={0}
                      width={cardW}
                      height={cardH}
                      rx={6}
                      fill={theme.legendBg}
                      stroke={theme.legendBorder}
                      strokeWidth={1}
                    />
                    <text
                      x={14}
                      y={21}
                      fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                      fontSize={10.5}
                      fontWeight={700}
                      fill={theme.metaColor}
                      letterSpacing="0.04em"
                    >
                      {`VÄESTÖ SÄTEILLÄ · ${project.analysisSummary!.placeName.toUpperCase()}`}
                    </text>
                    <line
                      x1={14}
                      y1={30}
                      x2={cardW - 14}
                      y2={30}
                      stroke={theme.legendBorder}
                      strokeWidth={0.8}
                    />
                    {rings.map((ring, idx) => {
                      const ry = 48 + idx * 24;
                      const dotColor = adaptColor(ring.color, theme.accent);
                      return (
                        <g key={`kpi-ring-${ring.radiusKm}`}>
                          <circle cx={20} cy={ry - 4} r={4.5} fill={dotColor} />
                          <text
                            x={32}
                            y={ry}
                            fontFamily="JetBrains Mono, monospace"
                            fontSize={11.5}
                            fontWeight={600}
                            fill={theme.titleColor}
                          >
                            {`${ring.radiusKm} km`}
                          </text>
                          <text
                            x={214}
                            y={ry}
                            textAnchor="end"
                            fontFamily="Newsreader, Georgia, serif"
                            fontSize={15}
                            fontWeight={700}
                            fill={theme.titleColor}
                          >
                            {ring.populationInside !== null
                              ? `${formatFinnishNumber(ring.populationInside)} as.`
                              : '–'}
                          </text>
                          <text
                            x={cardW - 14}
                            y={ry}
                            textAnchor="end"
                            fontFamily="JetBrains Mono, monospace"
                            fontSize={10.5}
                            fontWeight={600}
                            fill={dotColor}
                          >
                            {ring.sharePercent !== null
                              ? `${formatFinnishNumber(ring.sharePercent)} %`
                              : '–'}
                          </text>
                        </g>
                      );
                    })}
                    <text
                      x={14}
                      y={cardH - 9}
                      fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                      fontSize={9.5}
                      fill={theme.metaColor}
                    >
                      Tilastokeskus 5×5 km väestöruudut (2025)
                    </text>
                  </>
                );
              })()}
            </g>
          ) : (
            project.analysisSummary?.populationInside && (
              <g id="layer-kpi" transform={`translate(${mapBox.x + 16}, ${mapBox.y + 16})`}>
                <rect
                  x={0}
                  y={0}
                  width={284}
                  height={78}
                  rx={6}
                  fill={theme.legendBg}
                  stroke={theme.legendBorder}
                  strokeWidth={1}
                />
                <text
                  x={14}
                  y={22}
                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                  fontSize={10.5}
                  fontWeight={600}
                  fill={theme.metaColor}
                  letterSpacing="0.04em"
                >
                  {`${project.analysisSummary.radiusKm} KM SÄDE · ${project.analysisSummary.placeName.toUpperCase()}`}
                </text>
                <text
                  x={14}
                  y={49}
                  fontFamily="Newsreader, Georgia, serif"
                  fontSize={24}
                  fontWeight={700}
                  fill={theme.titleColor}
                >
                  {formatFinnishNumber(project.analysisSummary.populationInside)} as.
                </text>
                <text
                  x={14}
                  y={67}
                  fontFamily="JetBrains Mono, monospace"
                  fontSize={10.5}
                  fill={theme.accent}
                  fontWeight={600}
                >
                  {formatFinnishNumber(project.analysisSummary.sharePercent ?? 0)} % väestöstä ·{' '}
                  {formatFinnishNumber(project.analysisSummary.gridCellsInside)} ruutua
                </text>
              </g>
            )
          )}

          {/* Editorial Legend box inside SVG */}
          {hasLegend && (
            <g
              id="layer-legend"
              transform={`translate(${mapBox.x + mapBox.w - legendWidth - 16}, ${mapBox.y + mapBox.h - legendHeight - 16})`}
            >
              <rect
                x={0}
                y={0}
                width={legendWidth}
                height={legendHeight}
                rx={6}
                fill={theme.legendBg}
                stroke={theme.legendBorder}
                strokeWidth={1}
              />

              {colorInfo && activeChoropleth && (
                <g transform="translate(14, 14)">
                  <text
                    x={0}
                    y={10}
                    fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                    fontSize={11}
                    fontWeight={600}
                    fill={theme.titleColor}
                  >
                    {truncateLabel(activeChoropleth.name, 36)}
                  </text>
                  <rect
                    x={0}
                    y={18}
                    width={legendWidth - 28}
                    height={10}
                    rx={2}
                    fill="url(#choropleth-legend-grad)"
                  />
                  <text
                    x={0}
                    y={41}
                    fontFamily="JetBrains Mono, monospace"
                    fontSize={10}
                    fill={theme.metaColor}
                  >
                    {formatFinnishNumber(colorInfo.min)}
                  </text>
                  <text
                    x={legendWidth - 28}
                    y={41}
                    textAnchor="end"
                    fontFamily="JetBrains Mono, monospace"
                    fontSize={10}
                    fill={theme.metaColor}
                  >
                    {formatFinnishNumber(colorInfo.max)} {activeChoropleth.unit || ''}
                  </text>
                </g>
              )}

              {legendEntries.length > 0 && (
                <g transform={`translate(14, ${colorInfo ? 72 : 14})`}>
                  {legendEntries.slice(0, maxLegendRows).map((entry, idx) => {
                    const swColor = adaptColor(entry.color, theme.accent);
                    return (
                      <g key={entry.id} transform={`translate(0, ${idx * legendRowH})`}>
                        {entry.type === 'points' ? (
                          <circle cx={8} cy={7} r={5} fill={swColor} />
                        ) : entry.type === 'buffer' ? (
                          <circle
                            cx={8}
                            cy={7}
                            r={5.5}
                            fill={swColor}
                            fillOpacity={0.18}
                            stroke={swColor}
                            strokeWidth={1.5}
                            strokeDasharray="2,1.5"
                          />
                        ) : (
                          <line
                            x1={1}
                            y1={7}
                            x2={17}
                            y2={7}
                            stroke={swColor}
                            strokeWidth={2.6}
                            strokeLinecap="round"
                            strokeDasharray={entry.dashArray && entry.dashArray !== 'none' ? '4,2' : undefined}
                          />
                        )}
                        <text
                          x={25}
                          y={11}
                          fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                          fontSize={11}
                          fill={theme.titleColor}
                        >
                          {truncateLabel(entry.name, 33)}
                        </text>
                      </g>
                    );
                  })}
                </g>
              )}
            </g>
          )}

          {/* Footer: source attribution & Maupertuis colophon */}
          <g id="layer-footer">
            <text
              x={sidePad}
              y={height - 16}
              fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
              fontSize={10.5}
              fill={theme.metaColor}
            >
              {project.source}
            </text>
            <text
              x={width - sidePad}
              y={height - 16}
              textAnchor="end"
              fontFamily="Newsreader, Georgia, serif"
              fontStyle="italic"
              fontSize={11}
              fill={theme.metaColor}
            >
              Maupertuis
            </text>
          </g>
        </svg>
      </div>

      {tooltip && (
        <div className="map-tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
          <div className="map-tooltip-title">{tooltip.title}</div>
          {tooltip.detail && <div className="map-tooltip-detail">{tooltip.detail}</div>}
        </div>
      )}
    </div>
  );
};
