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
}

export interface MapArc {
  from: [number, number];
  to: [number, number];
  fromName: string;
  toName: string;
  value: number;
  category?: string;
  curveSign?: number;
}

export interface MapLayer {
  id: string;
  type: 'choropleth' | 'points' | 'arcs' | 'lines' | 'buffer';
  name: string;
  visible: boolean;
  color?: string;
  secondaryColor?: string;
  palette?: PaletteId;
  customMinColor?: string;
  customMaxColor?: string;
  scaleType?: 'linear' | 'log';
  opacity?: number;
  fillOpacity?: number;
  strokeWidth?: number;
  dashArray?: string;
  sizeMode?: 'fixed' | 'proportional' | 'density';
  showLabels?: boolean;
  showValues?: boolean;
  unit?: string;
  records?: ChoroplethRecord[];
  points?: MapPoint[];
  arcs?: MapArc[];
  geojson?: GeoJSON.Feature | GeoJSON.FeatureCollection;
}

export interface AnalysisSummary {
  placeName: string;
  radiusKm: number;
  populationInside: number | null;
  finlandTotal: number | null;
  sharePercent: number | null;
  gridCellsInside: number;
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
