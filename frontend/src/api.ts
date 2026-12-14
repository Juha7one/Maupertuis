import type {
  BasemapId,
  BasemapMeta,
  MapProject,
  PresetSummary,
  PxWebItem,
  PxWebMetadata,
} from './types';

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      if (err?.detail) detail = err.detail;
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  listBasemaps: () => jsonFetch<BasemapMeta[]>('/api/basemaps'),
  getBasemap: (id: BasemapId) => jsonFetch<any>(`/api/basemaps/${id}`),
  listPresets: () => jsonFetch<PresetSummary[]>('/api/presets'),
  loadPreset: (id: string) => jsonFetch<MapProject>(`/api/presets/${id}`),

  // StatFin & Luke PxWeb
  searchPxWeb: (provider: 'statfin' | 'luke', q: string) =>
    jsonFetch<PxWebItem[]>(`/api/pxweb/search?provider=${encodeURIComponent(provider)}&q=${encodeURIComponent(q)}`),

  browsePxWeb: (provider: 'statfin' | 'luke', path: string) =>
    jsonFetch<PxWebItem[]>(`/api/pxweb/browse?provider=${encodeURIComponent(provider)}&path=${encodeURIComponent(path)}`),

  getPxWebMetadata: (params: { provider: 'statfin' | 'luke'; path?: string; customUrl?: string }) => {
    const sp = new URLSearchParams({ provider: params.provider });
    if (params.path) sp.set('path', params.path);
    if (params.customUrl) sp.set('customUrl', params.customUrl);
    return jsonFetch<PxWebMetadata>(`/api/pxweb/metadata?${sp.toString()}`);
  },

  queryPxWeb: (payload: {
    provider: 'statfin' | 'luke';
    path?: string;
    customUrl?: string;
    geoVar?: string | null;
    basemap: BasemapId;
    selections: Record<string, string[]>;
  }) =>
    jsonFetch<{
      title: string;
      url: string;
      basemap: BasemapId;
      attribution: string;
      matchedCount: number;
      unmatchedCount: number;
      records: { code: string; name: string; value: number }[];
    }>('/api/pxweb/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // Tulli Uljas international trade
  listUljasProducts: () => jsonFetch<{ code: string; name: string }[]>('/api/uljas/products'),
  queryUljasTrade: (cn: string, year: number, scope: 'europe' | 'world') =>
    jsonFetch<{
      cnCode: string;
      productLabel: string;
      year: number;
      scope: 'europe' | 'world';
      totalExportMEur: number;
      totalImportMEur: number;
      partnerCount: number;
      choroplethRecords: { code: string; name: string; value: number }[];
      exportArcs: any[];
      importArcs: any[];
      points: any[];
      attribution: string;
    }>(`/api/uljas/trade?cn=${encodeURIComponent(cn)}&year=${year}&scope=${scope}`),

  // LIPAS v2 Finnish sports & recreation
  listLipasTypes: () => jsonFetch<{ code: number; name: string; unit: string }[]>('/api/lipas/types'),
  queryLipasSites: (typeCode: number, q = '') =>
    jsonFetch<{
      typeCode: number;
      typeName: string;
      unit: string;
      sizeMode: 'proportional' | 'fixed';
      count: number;
      points: any[];
      attribution: string;
    }>(`/api/lipas/sites?typeCode=${typeCode}&q=${encodeURIComponent(q)}`),

  // PRH / YTJ v3 Finnish companies
  listPrhIndustries: () => jsonFetch<{ code: string; name: string }[]>('/api/prh/industries'),
  searchPrhCompanies: (params: { name?: string; location?: string; tol?: string; form?: string }) => {
    const sp = new URLSearchParams();
    if (params.name) sp.set('name', params.name);
    if (params.location) sp.set('location', params.location);
    if (params.tol) sp.set('tol', params.tol);
    if (params.form) sp.set('form', params.form);
    return jsonFetch<{
      queryLabel: string;
      totalResults: number;
      sampledCount: number;
      matchedMunicipalities: number;
      choroplethRecords: { code: string; name: string; value: number }[];
      points: any[];
      sampleCompanies: { name: string; businessId: string; city: string }[];
      attribution: string;
    }>(`/api/prh/companies?${sp.toString()}`);
  },

  // OSM Nominatim geocoding
  geocode: (q: string, country = 'fi') =>
    jsonFetch<{ name: string; displayName: string; lon: number; lat: number }[]>(
      `/api/geocode?q=${encodeURIComponent(q)}&country=${encodeURIComponent(country)}`
    ),

  // Spatial radius + population grid
  radiusAnalysis: (payload: {
    lon: number;
    lat: number;
    radiusKm: number;
    placeName: string;
    includePopulation: boolean;
  }) =>
    jsonFetch<{
      placeName: string;
      center: [number, number];
      radiusKm: number;
      populationInside: number | null;
      finlandTotal: number | null;
      sharePercent: number | null;
      gridCellsInside: number;
      bufferGeojson: GeoJSON.Feature;
      densityPoints: { lon: number; lat: number; value: number; name: string }[];
      source: string;
      live: boolean;
    }>('/api/spatial/radius-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // File upload
  uploadFile: async (file: File, basemap?: BasemapId) => {
    const form = new FormData();
    form.append('file', file);
    if (basemap) form.append('basemap', basemap);
    return jsonFetch<any>('/api/upload/parse', {
      method: 'POST',
      body: form,
    });
  },
};
