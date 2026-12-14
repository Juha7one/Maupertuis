export type BasemapId = 'finland_maakunnat' | 'finland_kunnat' | 'europe' | 'world';
export type ProjectionId = 'finland' | 'europe' | 'equalEarth' | 'naturalEarth' | 'mercator';
export type ThemeId =
  | 'nordic-editorial'
  | 'scandi-minimal'
  | 'nordic-forest'
  | 'warm-terracotta'
  | 'midnight-slate'
  | 'print-mono';
export type AspectRatioId = '16:9' | '4:3' | '4:5' | '1:1';
export type PaletteId =
  | 'greens'
  | 'blues'
  | 'terracotta'
  | 'warm-amber'
  | 'diverging-brown-teal'
  | 'diverging-red-blue'
  | 'viridis'
  | 'greys'
  | 'custom';

export type LabelMode = 'none' | 'auto' | 'all';

export interface CustomThemeColors {
  canvasBg?: string;
  oceanBg?: string;
  landFill?: string;
  landStroke?: string;
  titleColor?: string;
  accent?: string;
}

export interface ChoroplethRecord {
  code: string;
  name: string;
  value: number;
  rawKey?: string;
  metrics?: Record<string, number>;
}

export interface MapPoint {
  name: string;
  lon: number;
  lat: number;
  value?: number;
  highlight?: boolean;
  showLabel?: boolean;
  vertical?: number;
  lifts?: number;
  metrics?: Record<string, number>;
  labelOffset?: [number, number];
}

export interface MapArc {
  from: [number, number];
  to: [number, number];
  fromName: string;
  toName: string;
  value: number;
  category?: string;
  curveSign?: number;
  metrics?: Record<string, number>;
}

export interface MapLayer {
  id: string;
  type: 'choropleth' | 'points' | 'arcs' | 'lines' | 'buffer';
  name: string;
  visible: boolean;
  color?: string;
  secondaryColor?: string;
  negativeColor?: string;
  palette?: PaletteId;
  customMinColor?: string;
  customMaxColor?: string;
  scaleType?: 'linear' | 'log';
  opacity?: number;
  fillOpacity?: number;
  strokeWidth?: number;
  dashArray?: string;
  // Points / bubbles graphics
  sizeMode?: 'fixed' | 'proportional' | 'density';
  sizeField?: string; // 'value' | 'vertical' | 'lifts' | custom metric key
  pointScale?: number; // multiplier 0.4 .. 2.5
  showLabels?: boolean;
  labelMode?: LabelMode;
  labelFontSize?: number;
  // Arcs graphics
  arcCurvature?: number; // -1.0 .. 1.0 (negative bends upward/north for W->E routes)
  arcWidthMode?: 'proportional' | 'fixed';
  arcMaxWidth?: number; // 1.5 .. 14 px
  showArrows?: boolean;
  // Choropleth graphics
  valueField?: string; // 'value' | custom metric key
  showValues?: boolean;
  unit?: string;
  // Data payloads
  records?: ChoroplethRecord[];
  points?: MapPoint[];
  arcs?: MapArc[];
  geojson?: GeoJSON.Feature | GeoJSON.FeatureCollection;
}

export interface AnalysisRingSummary {
  radiusKm: number;
  populationInside: number | null;
  sharePercent: number | null;
  gridCellsInside: number;
  color?: string;
}

export interface AnalysisSummary {
  placeName: string;
  radiusKm: number;
  populationInside: number | null;
  finlandTotal: number | null;
  sharePercent: number | null;
  gridCellsInside: number;
  rings?: AnalysisRingSummary[];
}

export interface MapProject {
  id: string;
  title: string;
  subtitle: string;
  source: string;
  basemap: BasemapId;
  projection: ProjectionId;
  theme: ThemeId;
  customColors?: CustomThemeColors;
  aspectRatio?: AspectRatioId;
  showGraticule?: boolean;
  liveData?: boolean;
  analysisSummary?: AnalysisSummary | null;
  layers: MapLayer[];
}

export interface PresetSummary {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  basemap: BasemapId;
  badge: string;
}

export interface BasemapMeta {
  id: BasemapId;
  name: string;
  level: string;
  defaultProjection: ProjectionId;
  source: string;
}

export interface PxWebItem {
  id: string;
  type: 'l' | 't';
  text: string;
  path: string;
  category?: string;
  curated?: boolean;
}

export interface PxWebVariable {
  code: string;
  text: string;
  time: boolean;
  isGeo: boolean;
  valueCount: number;
  options: { value: string; label: string }[];
  defaultValue: string | null;
}

export interface PxWebMetadata {
  url: string;
  title: string;
  geoVar: string | null;
  suggestedBasemap: BasemapId;
  variables: PxWebVariable[];
  attribution: string;
}
