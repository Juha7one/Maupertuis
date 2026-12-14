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
