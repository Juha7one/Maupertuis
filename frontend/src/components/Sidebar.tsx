import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  Compass,
  Database,
  Eye,
  EyeOff,
  FileUp,
  Globe2,
  Layers,
  MapPin,
  Mountain,
  Palette,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import { listChoroplethMetricFields, listPointMetricFields } from '../metrics';
import {
  harmonizeLayersWithTheme,
  MAP_THEMES,
  PALETTES,
  QUICK_SWATCHES,
  resolveTheme,
} from '../themes';
import type {
  BasemapId,
  CustomThemeColors,
  LabelMode,
  MapLayer,
  MapProject,
  PaletteId,
  PresetSummary,
  PxWebItem,
  PxWebMetadata,
  ThemeId,
} from '../types';
import { DataEditor } from './DataEditor';

interface SidebarProps {
  project: MapProject;
  presets: PresetSummary[];
  activePresetId: string;
  activeTab?: 'presets' | 'data' | 'editor' | 'style';
  onTabChange?: (tab: 'presets' | 'data' | 'editor' | 'style') => void;
  onSelectPreset: (presetId: string) => void;
  onUpdateProject: (patch: Partial<MapProject>) => void;
  onUpdateLayer: (layerId: string, patch: Partial<MapLayer>) => void;
  onAddLayer: (layer: MapLayer, projectPatch?: Partial<MapProject>) => void;
  onRemoveLayer: (layerId: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const FINNISH_CITIES = [
  { name: 'Jyväskylä', lon: 25.7473, lat: 62.2426 },
  { name: 'Tampere', lon: 23.761, lat: 61.4978 },
  { name: 'Helsinki', lon: 24.9384, lat: 60.1699 },
  { name: 'Oulu', lon: 25.4651, lat: 65.0121 },
  { name: 'Turku', lon: 22.2666, lat: 60.4518 },
  { name: 'Kuopio', lon: 27.677, lat: 62.8924 },
  { name: 'Rovaniemi', lon: 25.7294, lat: 66.5039 },
];

type DataSourceSubtab = 'pxweb' | 'uljas' | 'lipas' | 'prh' | 'spatial';

export const Sidebar: React.FC<SidebarProps> = ({
  project,
  presets,
  activePresetId,
  activeTab,
  onTabChange,
  onSelectPreset,
  onUpdateProject,
  onUpdateLayer,
  onAddLayer,
  onRemoveLayer,
  onNotify,
}) => {
  const [internalTab, setInternalTab] = useState<'presets' | 'data' | 'editor' | 'style'>('presets');
  const tab = activeTab ?? internalTab;
  const setTab = (next: 'presets' | 'data' | 'editor' | 'style') => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [dataSource, setDataSource] = useState<DataSourceSubtab>('pxweb');

  // PxWeb explorer state
  const [provider, setProvider] = useState<'statfin' | 'luke'>('statfin');
  const [pxQuery, setPxQuery] = useState('');
  const [pxCustomUrl, setPxCustomUrl] = useState('');
  const [pxResults, setPxResults] = useState<PxWebItem[]>([]);
  const [pxLoading, setPxLoading] = useState(false);
  const [pxMeta, setPxMeta] = useState<PxWebMetadata | null>(null);
  const [pxPath, setPxPath] = useState('');
  const [pxSelections, setPxSelections] = useState<Record<string, string>>({});
  const [pxTargetBasemap, setPxTargetBasemap] = useState<BasemapId>('finland_kunnat');

  // Tulli Uljas state
  const [uljasProducts, setUljasProducts] = useState<{ code: string; name: string }[]>([]);
  const [uljasCn, setUljasCn] = useState('0406');
  const [uljasYear, setUljasYear] = useState(2024);
  const [uljasScope, setUljasScope] = useState<'europe' | 'world'>('europe');
  const [uljasLoading, setUljasLoading] = useState(false);

  // LIPAS state
  const [lipasTypes, setLipasTypes] = useState<{ code: number; name: string; unit: string }[]>([]);
  const [lipasTypeCode, setLipasTypeCode] = useState(4110);
  const [lipasQuery, setLipasQuery] = useState('');
  const [lipasLoading, setLipasLoading] = useState(false);

  // PRH / YTJ state
  const [prhIndustries, setPrhIndustries] = useState<{ code: string; name: string }[]>([]);
  const [prhName, setPrhName] = useState('');
  const [prhTol, setPrhTol] = useState('11050');
  const [prhLocation, setPrhLocation] = useState('');
  const [prhMode, setPrhMode] = useState<'choropleth' | 'points'>('choropleth');
  const [prhLoading, setPrhLoading] = useState(false);

  // Radius + geocoder + upload state
  const [radiusCity, setRadiusCity] = useState('Jyväskylä');
  const [radiusLon, setRadiusLon] = useState(25.7473);
  const [radiusLat, setRadiusLat] = useState(62.2426);
  const [radiusKm, setRadiusKm] = useState(350);
  const [radiusRunning, setRadiusRunning] = useState(false);
  const [placeSearch, setPlaceSearch] = useState('');
  const [geocoding, setGeocoding] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Color theme harmonization toggle
  const [harmonizeOnTheme, setHarmonizeOnTheme] = useState(true);

  useEffect(() => {
    if (tab === 'data' && dataSource === 'pxweb' && pxResults.length === 0) {
      handlePxSearch('');
    }
    if (tab === 'data' && dataSource === 'uljas' && uljasProducts.length === 0) {
      api.listUljasProducts().then(setUljasProducts).catch(() => {});
    }
    if (tab === 'data' && dataSource === 'lipas' && lipasTypes.length === 0) {
      api.listLipasTypes().then(setLipasTypes).catch(() => {});
    }
    if (tab === 'data' && dataSource === 'prh' && prhIndustries.length === 0) {
      api.listPrhIndustries().then(setPrhIndustries).catch(() => {});
    }
  }, [tab, dataSource, provider]);

  const handlePxSearch = async (queryOverride?: string) => {
    setPxLoading(true);
    try {
      const items = await api.searchPxWeb(provider, queryOverride !== undefined ? queryOverride : pxQuery);
      setPxResults(items);
    } catch (err: any) {
      onNotify(`Tilastohaku epäonnistui: ${err.message}`, true);
    } finally {
      setPxLoading(false);
    }
  };

  const handlePxOpenItem = async (item: PxWebItem) => {
    setPxLoading(true);
    try {
      if (item.type === 'l') {
        const children = await api.browsePxWeb(provider, item.path);
        setPxResults(children);
      } else {
        const meta = await api.getPxWebMetadata({ provider, path: item.path });
        setPxMeta(meta);
        setPxPath(item.path);
        setPxTargetBasemap(meta.suggestedBasemap);
        const defaults: Record<string, string> = {};
        for (const v of meta.variables) {
          if (!v.isGeo && v.defaultValue) defaults[v.code] = v.defaultValue;
        }
        setPxSelections(defaults);
      }
    } catch (err: any) {
      onNotify(`Taulukon avaus epäonnistui: ${err.message}`, true);
    } finally {
      setPxLoading(false);
    }
  };

  const handlePxLoadCustomUrl = async () => {
    if (!pxCustomUrl.trim()) return;
    setPxLoading(true);
    try {
      const meta = await api.getPxWebMetadata({ provider, customUrl: pxCustomUrl.trim() });
      setPxMeta(meta);
      setPxPath('');
      setPxTargetBasemap(meta.suggestedBasemap);
      const defaults: Record<string, string> = {};
      for (const v of meta.variables) {
        if (!v.isGeo && v.defaultValue) defaults[v.code] = v.defaultValue;
      }
      setPxSelections(defaults);
    } catch (err: any) {
      onNotify(`URL:n luku epäonnistui: ${err.message}`, true);
    } finally {
      setPxLoading(false);
    }
  };

  const handlePxImport = async () => {
    if (!pxMeta) return;
    setPxLoading(true);
    try {
      const selPayload: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(pxSelections)) {
        if (v) selPayload[k] = [v];
      }
      const res = await api.queryPxWeb({
        provider,
        path: pxPath,
        customUrl: pxPath ? undefined : pxMeta.url,
        geoVar: pxMeta.geoVar,
        basemap: pxTargetBasemap,
        selections: selPayload,
      });

      if (res.matchedCount === 0) {
        onNotify('Yhtään aluetta ei voitu yhdistää valittuun karttapohjaan.', true);
        return;
      }

      const newLayer: MapLayer = {
        id: `pxweb-${Date.now()}`,
        type: 'choropleth',
        name: res.title.slice(0, 48),
        visible: true,
        palette: provider === 'luke' ? 'greens' : 'blues',
        scaleType: pxTargetBasemap === 'finland_kunnat' ? 'log' : 'linear',
        records: res.records,
      };

      onAddLayer(newLayer, {
        title: res.title.slice(0, 72),
        subtitle: `Haettu suoraan rajapinnasta (${res.matchedCount} aluetta)`,
        source: `Lähde: ${res.attribution}`,
        basemap: pxTargetBasemap,
        projection: pxTargetBasemap.startsWith('finland') ? 'finland' : 'europe',
        analysisSummary: null,
      });
      onNotify(`Tuotu ${res.matchedCount} aluetta (${provider === 'luke' ? 'Luke' : 'StatFin'}).`);
    } catch (err: any) {
      onNotify(`Aineiston haku epäonnistui: ${err.message}`, true);
    } finally {
      setPxLoading(false);
    }
  };

  const handleUljasFetch = async () => {
    setUljasLoading(true);
    try {
      const res = await api.queryUljasTrade(uljasCn, uljasYear, uljasScope);
      const expStr = String(res.totalExportMEur).replace('.', ',');
      const impStr = String(res.totalImportMEur).replace('.', ',');
      const bm: BasemapId = uljasScope === 'world' ? 'world' : 'europe';

      onUpdateProject({
        id: `uljas-${res.cnCode}-${res.year}`,
        title: `${res.productLabel} — vienti ja tuonti ${res.year}`,
        subtitle: `Vienti ${expStr} milj. € (kulta) ja tuonti ${impStr} milj. € (petroli) — Tulli Uljas`,
        source: `Lähteet: ${res.attribution}, Natural Earth`,
        basemap: bm,
        projection: uljasScope === 'world' ? 'equalEarth' : 'europe',
        analysisSummary: null,
        layers: [
          {
            id: `uljas-bal-${Date.now()}`,
            type: 'choropleth',
            name: 'Kauppatase (vienti − tuonti)',
            visible: true,
            palette: 'diverging-brown-teal',
            unit: 'milj. €',
            records: res.choroplethRecords,
          },
          {
            id: `uljas-exp-${Date.now()}`,
            type: 'arcs',
            name: 'Vienti Suomesta (milj. €)',
            visible: true,
            color: '#C47D1A',
            opacity: 0.9,
            unit: 'milj. €',
            arcs: res.exportArcs,
          },
          {
            id: `uljas-imp-${Date.now()}`,
            type: 'arcs',
            name: 'Tuonti Suomeen (milj. €)',
            visible: true,
            color: '#1E6B7B',
            opacity: 0.85,
            unit: 'milj. €',
            arcs: res.importArcs,
          },
          {
            id: `uljas-pts-${Date.now()}`,
            type: 'points',
            name: 'Keskeiset kauppakumppanit',
            visible: true,
            color: '#1F2933',
            sizeMode: 'fixed',
            showLabels: true,
            points: res.points,
          },
        ],
      });
      onNotify(`Tulli Uljas: CN ${res.cnCode} (${res.year}) ladattu (${res.partnerCount} maata).`);
    } catch (err: any) {
      onNotify(`Uljas-haku epäonnistui: ${err.message}`, true);
    } finally {
      setUljasLoading(false);
    }
  };

  const handleLipasFetch = async () => {
    setLipasLoading(true);
    try {
      const res = await api.queryLipasSites(lipasTypeCode, lipasQuery);
      if (res.count === 0) {
        onNotify('LIPAS-haulla ei löytynyt kohteita.', true);
        return;
      }
      const layer: MapLayer = {
        id: `lipas-${lipasTypeCode}-${Date.now()}`,
        type: 'points',
        name: `${res.typeName} (${res.count})`,
        visible: true,
        color: resolveTheme(project.theme, project.customColors).accent,
        sizeMode: res.sizeMode,
        showLabels: true,
        unit: res.unit,
        points: res.points,
      };
      onUpdateProject({
        id: `lipas-${lipasTypeCode}`,
        title: `${res.typeName} Suomessa`,
        subtitle: `LIPAS-tietokannasta haetut ${res.count} aktiivista kohdetta${lipasQuery ? ` (haku: "${lipasQuery}")` : ''}`,
        source: `Lähteet: ${res.attribution}, Tilastokeskus`,
        basemap: project.basemap.startsWith('finland') ? project.basemap : 'finland_maakunnat',
        projection: 'finland',
        analysisSummary: null,
        layers: [layer],
      });
      onNotify(`LIPAS: tuotu ${res.count} kohdetta kartalle.`);
    } catch (err: any) {
      onNotify(`LIPAS-haku epäonnistui: ${err.message}`, true);
    } finally {
      setLipasLoading(false);
    }
  };

  const handlePrhFetch = async () => {
    setPrhLoading(true);
    try {
      const res = await api.searchPrhCompanies({
        name: prhName,
        location: prhLocation,
        tol: prhName.trim() ? '' : prhTol,
      });
      if (res.matchedMunicipalities === 0) {
        onNotify('PRH/YTJ-haulla ei löytynyt suomalaisiin kuntiin kohdistuvia yrityksiä.', true);
        return;
      }

      const layers: MapLayer[] =
        prhMode === 'choropleth'
          ? [
              {
                id: `prh-choro-${Date.now()}`,
                type: 'choropleth',
                name: `Yritykset kunnittain (${res.queryLabel})`,
                visible: true,
                palette: 'terracotta',
                scaleType: res.matchedMunicipalities > 25 ? 'log' : 'linear',
                unit: 'yritystä',
                records: res.choroplethRecords,
              },
            ]
          : [
              {
                id: `prh-pts-${Date.now()}`,
                type: 'points',
                name: `Yrityskeskittymät (${res.queryLabel})`,
                visible: true,
                color: '#C45A32',
                sizeMode: 'proportional',
                showLabels: true,
                unit: 'yritystä',
                points: res.points,
              },
            ];

      onUpdateProject({
        id: `prh-${Date.now()}`,
        title: `Yritykset Suomessa — ${res.queryLabel}`,
        subtitle: `PRH/YTJ: yhteensä ${res.totalResults.toLocaleString('fi-FI')} yritystä (kartalla ${res.sampledCount} yrityksen otos, ${res.matchedMunicipalities} kuntaa)`,
        source: `Lähteet: ${res.attribution}, Tilastokeskus`,
        basemap: 'finland_kunnat',
        projection: 'finland',
        analysisSummary: null,
        layers,
      });
      onNotify(`PRH/YTJ: ${res.sampledCount} yritystä yhdistetty ${res.matchedMunicipalities} kuntaan.`);
    } catch (err: any) {
      onNotify(`PRH-haku epäonnistui: ${err.message}`, true);
    } finally {
      setPrhLoading(false);
    }
  };

  const handleGeocodePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeSearch.trim()) return;
    setGeocoding(true);
    try {
      const hits = await api.geocode(placeSearch, 'fi');
      if (hits.length === 0) {
        onNotify(`Paikkaa "${placeSearch}" ei löytynyt.`, true);
        return;
      }
      const first = hits[0];
      setRadiusCity(first.name);
      setRadiusLon(first.lon);
      setRadiusLat(first.lat);
      onNotify(`Valittu keskipiste: ${first.name} (${first.lat.toFixed(2)}°N, ${first.lon.toFixed(2)}°E).`);
    } catch (err: any) {
      onNotify(`Paikkahaku epäonnistui: ${err.message}`, true);
    } finally {
      setGeocoding(false);
    }
  };

  const handleRunRadius = async () => {
    setRadiusRunning(true);
    try {
      const res = await api.radiusAnalysis({
        lon: radiusLon,
        lat: radiusLat,
        radiusKm,
        placeName: radiusCity,
        includePopulation: true,
      });

      const popText = res.populationInside
        ? `${res.populationInside.toLocaleString('fi-FI')} asukasta (${String(res.sharePercent).replace('.', ',')} % Suomesta)`
        : `${radiusKm} km säteellä`;

      const bufferLayer: MapLayer = {
        id: `buffer-${Date.now()}`,
        type: 'buffer',
        name: `${radiusKm} km säde (${radiusCity})`,
        visible: true,
        color: '#C85A32',
        fillOpacity: 0.08,
        geojson: res.bufferGeojson,
      };

      const densityLayer: MapLayer = {
        id: `density-${Date.now()}`,
        type: 'points',
        name: `Väestöruudut 5×5 km (${radiusCity})`,
        visible: true,
        color: '#D97736',
        sizeMode: 'density',
        showLabels: false,
        opacity: 0.55,
        unit: 'as./ruutu',
        points: res.densityPoints,
      };

      const centerLayer: MapLayer = {
        id: `center-${Date.now()}`,
        type: 'points',
        name: radiusCity,
        visible: true,
        color: '#C85A32',
        sizeMode: 'fixed',
        showLabels: true,
        points: [{ name: radiusCity, lon: radiusLon, lat: radiusLat, value: 1, highlight: true, showLabel: true }],
      };

      const keptLayers = project.layers.filter(
        (l) => l.type !== 'buffer' && !l.id.startsWith('density-') && !l.id.startsWith('jkl-pop-') && !l.id.startsWith('center-')
      );

      onUpdateProject({
        title: `Väestö ${radiusKm} km etäisyydellä (${radiusCity})`,
        subtitle: `Säteen sisällä asuu ${popText}`,
        source: `Lähde: ${res.source}`,
        basemap: project.basemap.startsWith('finland') ? project.basemap : 'finland_maakunnat',
        projection: 'finland',
        analysisSummary: {
          placeName: radiusCity,
          radiusKm,
          populationInside: res.populationInside,
          finlandTotal: res.finlandTotal,
          sharePercent: res.sharePercent,
          gridCellsInside: res.gridCellsInside,
        },
        layers: [bufferLayer, densityLayer, ...keptLayers, centerLayer],
      });
      onNotify(`Sädeanalyysi valmis: ${popText}.`);
    } catch (err: any) {
      onNotify(`Sädeanalyysi epäonnistui: ${err.message}`, true);
    } finally {
      setRadiusRunning(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const parsed = await api.uploadFile(file);
      if (parsed.detectedType === 'points') {
        onAddLayer(
          {
            id: `upload-pts-${Date.now()}`,
            type: 'points',
            name: file.name,
            visible: true,
            color: '#1E6F8C',
            sizeMode: 'proportional',
            showLabels: true,
            points: parsed.points,
          },
          { source: `Lähde: ${file.name}` }
        );
        onNotify(`Tuotu ${parsed.points.length} pistettä tiedostosta ${file.name}.`);
      } else if (parsed.detectedType === 'arcs') {
        onAddLayer(
          {
            id: `upload-arcs-${Date.now()}`,
            type: 'arcs',
            name: file.name,
            visible: true,
            color: '#0F5C78',
            arcs: parsed.arcs,
          },
          { source: `Lähde: ${file.name}` }
        );
        onNotify(`Tuotu ${parsed.arcs.length} reittiä tiedostosta ${file.name}.`);
      } else if (parsed.detectedType === 'geojson') {
        onAddLayer(
          {
            id: `upload-geo-${Date.now()}`,
            type: 'lines',
            name: file.name,
            visible: true,
            color: '#B84A27',
            strokeWidth: 2,
            geojson: parsed.geojson,
          },
          { source: `Lähde: ${file.name}` }
        );
        onNotify(`Tuotu GeoJSON (${parsed.featureCount} kohdetta).`);
      } else {
        onAddLayer(
          {
            id: `upload-choro-${Date.now()}`,
            type: 'choropleth',
            name: `${file.name} (${parsed.valueCol || 'arvo'})`,
            visible: true,
            palette: 'terracotta',
            records: parsed.records || [],
          },
          {
            basemap: parsed.basemap,
            projection: parsed.basemap.startsWith('finland') ? 'finland' : 'europe',
            source: `Lähde: ${file.name}`,
          }
        );
        onNotify(`Yhdistetty ${parsed.matchedCount}/${parsed.rowCount} aluetta karttapohjaan.`);
      }
    } catch (err: any) {
      onNotify(`Tiedoston tuonti epäonnistui: ${err.message}`, true);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleApplyTheme = (tid: ThemeId) => {
    const patch: Partial<MapProject> = {
      theme: tid,
      customColors: undefined,
    };
    if (harmonizeOnTheme) {
      patch.layers = harmonizeLayersWithTheme(project.layers, tid);
    }
    onUpdateProject(patch);
  };

  const updateCustomColor = (key: keyof CustomThemeColors, val: string) => {
    onUpdateProject({
      customColors: {
        ...(project.customColors || {}),
        [key]: val,
      },
    });
  };

  const resolvedTheme = resolveTheme(project.theme, project.customColors);

  return (
    <aside className="studio-sidebar">
      <nav className="sidebar-tabs four-tabs" role="tablist">
        <button
          id="tab-presets"
          role="tab"
          aria-selected={tab === 'presets'}
          className={`sidebar-tab ${tab === 'presets' ? 'is-active' : ''}`}
          onClick={() => setTab('presets')}
        >
          <Sparkles size={14} />
          <span>Esimerkit</span>
        </button>
        <button
          id="tab-data"
          role="tab"
          aria-selected={tab === 'data'}
          className={`sidebar-tab ${tab === 'data' ? 'is-active' : ''}`}
          onClick={() => setTab('data')}
        >
          <Database size={14} />
          <span>Lähteet</span>
        </button>
        <button
          id="tab-editor"
          role="tab"
          aria-selected={tab === 'editor'}
          className={`sidebar-tab ${tab === 'editor' ? 'is-active' : ''}`}
          onClick={() => setTab('editor')}
        >
          <Table2 size={14} />
          <span>Data</span>
        </button>
        <button
          id="tab-style"
          role="tab"
          aria-selected={tab === 'style'}
          className={`sidebar-tab ${tab === 'style' ? 'is-active' : ''}`}
          onClick={() => setTab('style')}
        >
          <Palette size={14} />
          <span>Tyyli</span>
        </button>
      </nav>

      <div className="sidebar-scroll">
        {/* TAB 3: INLINE DATA EDITOR */}
        {tab === 'editor' && (
          <DataEditor
            project={project}
            onUpdateLayer={onUpdateLayer}
            onAddLayer={onAddLayer}
            onNotify={onNotify}
          />
        )}

        {/* TAB 1: PRESETS */}
        {tab === 'presets' && (
          <section className="panel-section">
            <div className="section-header">
              <h2>Valmiit esimerkkikartat</h2>
              <p>Avaa suoraan live-rajapinnoista (Tilastokeskus, Luke, Tulli Uljas, LIPAS).</p>
            </div>
            <div className="preset-list">
              {presets.map((p) => (
                <button
                  key={p.id}
                  id={`preset-${p.id}`}
                  type="button"
                  className={`preset-card ${activePresetId === p.id ? 'is-selected' : ''}`}
                  onClick={() => onSelectPreset(p.id)}
                >
                  <div className="preset-card-top">
                    <span className="preset-cat">{p.category}</span>
                    <span className="preset-badge">{p.badge}</span>
                  </div>
                  <div className="preset-title">{p.title}</div>
                  <div className="preset-sub">{p.subtitle}</div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* TAB 2: OPEN DATA CONNECTORS */}
        {tab === 'data' && (
          <div className="data-stack">
            <div className="source-pill-grid" role="tablist" aria-label="Datalähde">
              <button
                id="src-pxweb"
                type="button"
                className={`source-pill ${dataSource === 'pxweb' ? 'is-active' : ''}`}
                onClick={() => setDataSource('pxweb')}
              >
                <Database size={13} /> StatFin / Luke
              </button>
              <button
                id="src-uljas"
                type="button"
                className={`source-pill ${dataSource === 'uljas' ? 'is-active' : ''}`}
                onClick={() => setDataSource('uljas')}
              >
                <Globe2 size={13} /> Tulli Uljas
              </button>
              <button
                id="src-lipas"
                type="button"
                className={`source-pill ${dataSource === 'lipas' ? 'is-active' : ''}`}
                onClick={() => setDataSource('lipas')}
              >
                <Mountain size={13} /> LIPAS
              </button>
              <button
                id="src-prh"
                type="button"
                className={`source-pill ${dataSource === 'prh' ? 'is-active' : ''}`}
                onClick={() => setDataSource('prh')}
              >
                <Building2 size={13} /> PRH / YTJ
              </button>
              <button
                id="src-spatial"
                type="button"
                className={`source-pill full-span ${dataSource === 'spatial' ? 'is-active' : ''}`}
                onClick={() => setDataSource('spatial')}
              >
                <Compass size={13} /> Sädeanalyysi &amp; Omat tiedostot (CSV/XLSX/GeoJSON)
              </button>
            </div>

            {/* SUBTAB 2A: STATFIN & LUKE */}
            {dataSource === 'pxweb' && (
              <section className="panel-section">
                <div className="section-header">
                  <h2>Tilastokeskus (stat.fi) &amp; Luke</h2>
                  <p>Hae PxWeb-tilastotaulukoita tai liitä linkki suoraan StatFinistä.</p>
                </div>

                <div className="segmented-control">
                  <button
                    type="button"
                    className={provider === 'statfin' ? 'is-active' : ''}
                    onClick={() => {
                      setProvider('statfin');
                      setPxMeta(null);
                      setPxResults([]);
                    }}
                  >
                    StatFin (stat.fi)
                  </button>
                  <button
                    type="button"
                    className={provider === 'luke' ? 'is-active' : ''}
                    onClick={() => {
                      setProvider('luke');
                      setPxMeta(null);
                      setPxResults([]);
                    }}
                  >
                    Luke (Metsä/Maa)
                  </button>
                </div>

                <form
                  className="search-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handlePxSearch();
                  }}
                >
                  <input
                    id="pxweb-search-input"
                    type="text"
                    value={pxQuery}
                    onChange={(e) => setPxQuery(e.target.value)}
                    placeholder={provider === 'statfin' ? 'Hae esim. väestö, vaalit, asuminen…' : 'Hae esim. hakkuu, metsä…'}
                  />
                  <button type="submit" className="btn-secondary" disabled={pxLoading}>
                    <Search size={14} />
                  </button>
                </form>

                <div className="url-paste-row">
                  <input
                    type="text"
                    value={pxCustomUrl}
                    onChange={(e) => setPxCustomUrl(e.target.value)}
                    placeholder="Tai liitä pxdata.stat.fi / statdb.luke.fi URL"
                  />
                  <button type="button" className="btn-ghost" onClick={handlePxLoadCustomUrl} disabled={pxLoading}>
                    Avaa
                  </button>
                </div>

                {pxMeta ? (
                  <div className="pxweb-builder">
                    <div className="pxweb-builder-head">
                      <strong>{pxMeta.title}</strong>
                      <button type="button" className="link-btn" onClick={() => setPxMeta(null)}>
                        ← Takaisin listaan
                      </button>
                    </div>

                    <label className="field-label">
                      Karttapohja
                      <select
                        value={pxTargetBasemap}
                        onChange={(e) => setPxTargetBasemap(e.target.value as BasemapId)}
                      >
                        <option value="finland_kunnat">Suomi — Kunnat (308)</option>
                        <option value="finland_maakunnat">Suomi — Maakunnat (19)</option>
                        <option value="europe">Eurooppa — Valtiot</option>
                        <option value="world">Maailma — Valtiot</option>
                      </select>
                    </label>

                    {pxMeta.variables
                      .filter((v) => !v.isGeo)
                      .map((v) => (
                        <label key={v.code} className="field-label">
                          {v.text}
                          <select
                            value={pxSelections[v.code] || ''}
                            onChange={(e) =>
                              setPxSelections((prev) => ({ ...prev, [v.code]: e.target.value }))
                            }
                          >
                            {v.options.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}

                    <button
                      id="pxweb-import-btn"
                      type="button"
                      className="btn-primary full-width"
                      onClick={handlePxImport}
                      disabled={pxLoading}
                    >
                      {pxLoading ? 'Haetaan tilastoa…' : 'Tuo tilasto kartalle'}
                    </button>
                  </div>
                ) : (
                  <div className="pxweb-results">
                    {pxLoading && <div className="muted-note">Haetaan taulukoita…</div>}
                    {pxResults.slice(0, 14).map((item) => (
                      <button
                        key={item.path}
                        type="button"
                        className="pxweb-item"
                        onClick={() => handlePxOpenItem(item)}
                      >
                        <span className="pxweb-tag">{item.type === 't' ? 'TAULUKKO' : 'KANSIO'}</span>
                        <span className="pxweb-text">{item.text}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* SUBTAB 2B: TULLI ULJAS */}
            {dataSource === 'uljas' && (
              <section className="panel-section">
                <div className="section-header">
                  <h2>Tulli Uljas — Ulkomaankauppa</h2>
                  <p>Hae minkä tahansa tuotteen (CN-tullinimike) vienti ja tuonti maittain.</p>
                </div>

                <label className="field-label">
                  Valitse tuote (CN4)
                  <select value={uljasCn} onChange={(e) => setUljasCn(e.target.value)}>
                    {(uljasProducts.length
                      ? uljasProducts
                      : [
                          { code: '0406', name: 'Juusto ja juustoaine' },
                          { code: '4407', name: 'Sahatavara' },
                          { code: '0901', name: 'Kahvi' },
                          { code: '2203', name: 'Olut' },
                          { code: '8703', name: 'Henkilöautot' },
                        ]
                    ).map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="two-col-row">
                  <label className="field-label">
                    Tai oma CN-koodi
                    <input
                      id="uljas-cn-input"
                      type="text"
                      value={uljasCn}
                      onChange={(e) => setUljasCn(e.target.value)}
                      placeholder="esim. 0406"
                    />
                  </label>
                  <label className="field-label">
                    Vuosi
                    <select value={uljasYear} onChange={(e) => setUljasYear(Number(e.target.value))}>
                      {[2024, 2023, 2022, 2021, 2020, 2019].map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="field-label">
                  Karttarajaus
                  <div className="segmented-control">
                    <button
                      type="button"
                      className={uljasScope === 'europe' ? 'is-active' : ''}
                      onClick={() => setUljasScope('europe')}
                    >
                      Eurooppa
                    </button>
                    <button
                      type="button"
                      className={uljasScope === 'world' ? 'is-active' : ''}
                      onClick={() => setUljasScope('world')}
                    >
                      Koko maailma
                    </button>
                  </div>
                </label>

                <button
                  id="uljas-fetch-btn"
                  type="button"
                  className="btn-primary full-width"
                  onClick={handleUljasFetch}
                  disabled={uljasLoading}
                >
                  {uljasLoading ? 'Haetaan Tullin Uljas-dataa…' : 'Hae kauppatilasto kartalle'}
                </button>
              </section>
            )}

            {/* SUBTAB 2C: LIPAS */}
            {dataSource === 'lipas' && (
              <section className="panel-section">
                <div className="section-header">
                  <h2>LIPAS — Liikunta &amp; ulkoilu</h2>
                  <p>Jyväskylän yliopiston avoin tietokanta (hiihtokeskukset, uimahallit, laavut, jne.).</p>
                </div>

                <label className="field-label">
                  Liikuntapaikkatyyppi
                  <select
                    id="lipas-type-select"
                    value={lipasTypeCode}
                    onChange={(e) => setLipasTypeCode(Number(e.target.value))}
                  >
                    {(lipasTypes.length
                      ? lipasTypes
                      : [
                          { code: 4110, name: 'Hiihto- ja laskettelukeskukset', unit: 'rinnettä' },
                          { code: 3110, name: 'Uimahallit', unit: 'kohde' },
                          { code: 2520, name: 'Jäähallit', unit: 'kohde' },
                          { code: 1360, name: 'Golfkentät', unit: 'kohde' },
                          { code: 204, name: 'Laavut ja kodat', unit: 'kohde' },
                        ]
                    ).map((t) => (
                      <option key={t.code} value={t.code}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field-label">
                  Tarkentava hakusana (valinnainen)
                  <input
                    type="text"
                    value={lipasQuery}
                    onChange={(e) => setLipasQuery(e.target.value)}
                    placeholder="esim. Lappi, Koli, Keski-Suomi…"
                  />
                </label>

                <button
                  id="lipas-fetch-btn"
                  type="button"
                  className="btn-primary full-width"
                  onClick={handleLipasFetch}
                  disabled={lipasLoading}
                >
                  {lipasLoading ? 'Haetaan LIPAS-kohteita…' : 'Hae kohteet kartalle'}
                </button>
              </section>
            )}

            {/* SUBTAB 2D: PRH / YTJ */}
            {dataSource === 'prh' && (
              <section className="panel-section">
                <div className="section-header">
                  <h2>PRH / YTJ — Yritykset Suomessa</h2>
                  <p>Hae suomalaisia yrityksiä toimialan (TOL), nimen tai kunnan mukaan.</p>
                </div>

                <label className="field-label">
                  Toimiala (TOL 2008)
                  <select
                    id="prh-tol-select"
                    value={prhTol}
                    onChange={(e) => setPrhTol(e.target.value)}
                  >
                    {(prhIndustries.length
                      ? prhIndustries
                      : [
                          { code: '11050', name: 'Oluen valmistus (panimot)' },
                          { code: '62010', name: 'Ohjelmistojen suunnittelu ja valmistus' },
                          { code: '10510', name: 'Meijerituotteiden ja juuston valmistus' },
                          { code: '56101', name: 'Ravintolat' },
                          { code: '16100', name: 'Puun sahaus, höyläys ja kyllästys' },
                        ]
                    ).map((ind) => (
                      <option key={ind.code} value={ind.code}>
                        {ind.code} — {ind.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field-label">
                  Tai hae yrityksen nimellä (ohittaa toimialan)
                  <input
                    id="prh-name-input"
                    type="text"
                    value={prhName}
                    onChange={(e) => setPrhName(e.target.value)}
                    placeholder="esim. Fazer, Valio, Panimo…"
                  />
                </label>

                <label className="field-label">
                  Kotipaikka (valinnainen)
                  <input
                    type="text"
                    value={prhLocation}
                    onChange={(e) => setPrhLocation(e.target.value)}
                    placeholder="esim. Jyväskylä, Tampere…"
                  />
                </label>

                <label className="field-label">
                  Esitystapa
                  <div className="segmented-control">
                    <button
                      type="button"
                      className={prhMode === 'choropleth' ? 'is-active' : ''}
                      onClick={() => setPrhMode('choropleth')}
                    >
                      Kuntaväritys
                    </button>
                    <button
                      type="button"
                      className={prhMode === 'points' ? 'is-active' : ''}
                      onClick={() => setPrhMode('points')}
                    >
                      Kuplakartta
                    </button>
                  </div>
                </label>

                <button
                  id="prh-fetch-btn"
                  type="button"
                  className="btn-primary full-width"
                  onClick={handlePrhFetch}
                  disabled={prhLoading}
                >
                  {prhLoading ? 'Haetaan PRH/YTJ-rekisteristä…' : 'Hae yritykset kartalle'}
                </button>
              </section>
            )}

            {/* SUBTAB 2E: SPATIAL RADIUS + FILE UPLOAD */}
            {dataSource === 'spatial' && (
              <>
                <section className="panel-section">
                  <div className="section-header">
                    <h2>
                      <Compass size={15} className="inline-icon" /> Säde- ja väestöanalyysi
                    </h2>
                    <p>Hae mikä tahansa suomalainen paikkakunta ja laske väestö 5×5 km ruuduista.</p>
                  </div>

                  <form className="search-row" onSubmit={handleGeocodePlace}>
                    <input
                      id="geocode-place-input"
                      type="text"
                      value={placeSearch}
                      onChange={(e) => setPlaceSearch(e.target.value)}
                      placeholder="Hae paikkakunta (OSM Nominatim)…"
                    />
                    <button type="submit" className="btn-secondary" disabled={geocoding}>
                      <Search size={14} />
                    </button>
                  </form>

                  <div className="chip-row">
                    {FINNISH_CITIES.map((c) => (
                      <button
                        key={c.name}
                        type="button"
                        className={`city-chip ${radiusCity === c.name ? 'is-active' : ''}`}
                        onClick={() => {
                          setRadiusCity(c.name);
                          setRadiusLon(c.lon);
                          setRadiusLat(c.lat);
                        }}
                      >
                        <MapPin size={11} /> {c.name}
                      </button>
                    ))}
                  </div>

                  <label className="field-label">
                    Säde ({radiusCity}): <strong className="mono">{radiusKm} km</strong>
                    <input
                      id="radius-km-slider"
                      type="range"
                      min={50}
                      max={600}
                      step={25}
                      value={radiusKm}
                      onChange={(e) => setRadiusKm(Number(e.target.value))}
                    />
                  </label>

                  <button
                    id="run-radius-btn"
                    type="button"
                    className="btn-primary full-width"
                    onClick={handleRunRadius}
                    disabled={radiusRunning}
                  >
                    {radiusRunning ? 'Lasketaan 5×5 km väestöruutuja…' : `Laske väestö ${radiusKm} km (${radiusCity})`}
                  </button>
                </section>

                <section className="panel-section">
                  <div className="section-header">
                    <h2>
                      <FileUp size={15} className="inline-icon" /> Tuo oma tiedosto
                    </h2>
                    <p>CSV, Excel (.xlsx) tai GeoJSON. Tunnistaa automaattisesti kunnat, maakunnat, maat ja koordinaatit.</p>
                  </div>
                  <label className="upload-dropzone" htmlFor="file-upload-input">
                    <FileUp size={20} />
                    <span>{uploading ? 'Käsitellään tiedostoa…' : 'Valitse CSV-, XLSX- tai GeoJSON-tiedosto'}</span>
                    <small>Esim. kunta;arvo tai nimi,lat,lon,arvo</small>
                    <input
                      id="file-upload-input"
                      type="file"
                      accept=".csv,.tsv,.xlsx,.xls,.geojson,.json"
                      onChange={handleFileChange}
                      disabled={uploading}
                    />
                  </label>
                </section>
              </>
            )}
          </div>
        )}

        {/* TAB 3: COLOR THEMES, CUSTOM COLORS & LAYERS */}
        {tab === 'style' && (
          <div className="data-stack">
            <section className="panel-section">
              <div className="section-header">
                <h2>Esivalitut väriteemat</h2>
                <p>Yhdellä napsautuksella yhtenäinen paperi-, kartta- ja datavärimaailma.</p>
              </div>
              <div className="theme-grid">
                {(Object.keys(MAP_THEMES) as ThemeId[]).map((tid) => {
                  const t = MAP_THEMES[tid];
                  return (
                    <button
                      key={tid}
                      id={`theme-${tid}`}
                      type="button"
                      className={`theme-card ${project.theme === tid ? 'is-selected' : ''}`}
                      onClick={() => handleApplyTheme(tid)}
                    >
                      <div className="theme-swatch" style={{ background: t.canvasBg, borderColor: t.legendBorder }}>
                        <span style={{ background: t.oceanBg }} />
                        <span style={{ background: t.landFill }} />
                        <span style={{ background: t.accent }} />
                        <span style={{ background: t.layerSeries[1] }} />
                      </div>
                      <span className="theme-name">{t.name}</span>
                    </button>
                  );
                })}
              </div>
              <label className="checkbox-row small">
                <input
                  type="checkbox"
                  checked={harmonizeOnTheme}
                  onChange={(e) => setHarmonizeOnTheme(e.target.checked)}
                />
                <span>Sovella teeman värit myös datakerroksiin</span>
              </label>
            </section>

            {/* Custom Canvas & Basemap Color Overrides */}
            <section className="panel-section">
              <div className="section-header-row">
                <div>
                  <h2>Omat pohjavärit</h2>
                  <p>Hienosäädä taustan, meren, maan ja rajojen sävyjä.</p>
                </div>
                {project.customColors && (
                  <button
                    type="button"
                    className="btn-ghost compact"
                    title="Palauta teeman oletusvärit"
                    onClick={() => onUpdateProject({ customColors: undefined })}
                  >
                    <RotateCcw size={12} /> Palauta
                  </button>
                )}
              </div>

              <div className="custom-color-grid">
                <label className="color-tile">
                  <input
                    id="color-canvas-bg"
                    type="color"
                    value={resolvedTheme.canvasBg}
                    onChange={(e) => updateCustomColor('canvasBg', e.target.value)}
                  />
                  <span>Tausta</span>
                </label>
                <label className="color-tile">
                  <input
                    id="color-ocean-bg"
                    type="color"
                    value={resolvedTheme.oceanBg}
                    onChange={(e) => updateCustomColor('oceanBg', e.target.value)}
                  />
                  <span>Meri / kehys</span>
                </label>
                <label className="color-tile">
                  <input
                    id="color-land-fill"
                    type="color"
                    value={resolvedTheme.landFill}
                    onChange={(e) => updateCustomColor('landFill', e.target.value)}
                  />
                  <span>Maa-alue</span>
                </label>
                <label className="color-tile">
                  <input
                    id="color-land-stroke"
                    type="color"
                    value={resolvedTheme.landStroke}
                    onChange={(e) => updateCustomColor('landStroke', e.target.value)}
                  />
                  <span>Rajat</span>
                </label>
                <label className="color-tile">
                  <input
                    id="color-title-ink"
                    type="color"
                    value={resolvedTheme.titleColor}
                    onChange={(e) => updateCustomColor('titleColor', e.target.value)}
                  />
                  <span>Teksti</span>
                </label>
                <label className="color-tile">
                  <input
                    id="color-accent"
                    type="color"
                    value={resolvedTheme.accent}
                    onChange={(e) => updateCustomColor('accent', e.target.value)}
                  />
                  <span>Korostus</span>
                </label>
              </div>
            </section>

            <section className="panel-section">
              <div className="section-header">
                <h2>Tekstit ja viitteet</h2>
              </div>
              <label className="field-label">
                Otsikko
                <input
                  id="map-title-input"
                  type="text"
                  value={project.title}
                  onChange={(e) => onUpdateProject({ title: e.target.value })}
                />
              </label>
              <label className="field-label">
                Alaotsikko
                <input
                  id="map-subtitle-input"
                  type="text"
                  value={project.subtitle}
                  onChange={(e) => onUpdateProject({ subtitle: e.target.value })}
                />
              </label>
              <label className="field-label">
                Lähdeviite
                <input
                  id="map-source-input"
                  type="text"
                  value={project.source}
                  onChange={(e) => onUpdateProject({ source: e.target.value })}
                />
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(project.showGraticule)}
                  onChange={(e) => onUpdateProject({ showGraticule: e.target.checked })}
                />
                <span>Näytä leveys- ja pituuspiiriruudukko</span>
              </label>
            </section>

            <section className="panel-section">
              <div className="section-header">
                <h2>
                  <Layers size={14} className="inline-icon" /> Kerrokset ({project.layers.length})
                </h2>
              </div>
              <div className="layer-list">
                {project.layers.map((layer) => (
                  <div key={layer.id} className={`layer-card ${!layer.visible ? 'is-muted' : ''}`}>
                    <div className="layer-card-head">
                      <button
                        type="button"
                        className="icon-btn"
                        title={layer.visible ? 'Piilota kerros' : 'Näytä kerros'}
                        onClick={() => onUpdateLayer(layer.id, { visible: !layer.visible })}
                      >
                        {layer.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>
                      <div className="layer-name-col">
                        <span className="layer-name">{layer.name}</span>
                        <span className="layer-type">{layer.type}</span>
                      </div>
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="Poista kerros"
                        onClick={() => onRemoveLayer(layer.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    {layer.visible && (
                      <div className="layer-controls">
                        {layer.type === 'choropleth' && (
                          <>
                            {listChoroplethMetricFields(layer).length > 1 && (
                              <label className="field-label">
                                Väriä ohjaava sarake
                                <select
                                  value={layer.valueField || 'value'}
                                  onChange={(e) => onUpdateLayer(layer.id, { valueField: e.target.value })}
                                >
                                  {listChoroplethMetricFields(layer).map((f) => (
                                    <option key={f.key} value={f.key}>
                                      {f.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}

                            <select
                              value={layer.palette || 'blues'}
                              onChange={(e) => onUpdateLayer(layer.id, { palette: e.target.value as PaletteId })}
                            >
                              {(Object.keys(PALETTES) as Exclude<PaletteId, 'custom'>[]).map((pid) => (
                                <option key={pid} value={pid}>
                                  {PALETTES[pid].name}
                                </option>
                              ))}
                              <option value="custom">Oma 2-värinen liukuväri…</option>
                            </select>

                            {layer.palette === 'custom' && (
                              <div className="two-col-row">
                                <label className="color-tile">
                                  <input
                                    type="color"
                                    value={layer.customMinColor || '#E7EFF4'}
                                    onChange={(e) => onUpdateLayer(layer.id, { customMinColor: e.target.value })}
                                  />
                                  <span>Pieni arvo</span>
                                </label>
                                <label className="color-tile">
                                  <input
                                    type="color"
                                    value={layer.customMaxColor || '#185A70'}
                                    onChange={(e) => onUpdateLayer(layer.id, { customMaxColor: e.target.value })}
                                  />
                                  <span>Suuri arvo</span>
                                </label>
                              </div>
                            )}

                            <div className="layer-inline-row">
                              <select
                                className="compact-select"
                                value={layer.scaleType || 'linear'}
                                onChange={(e) =>
                                  onUpdateLayer(layer.id, { scaleType: e.target.value as 'linear' | 'log' })
                                }
                              >
                                <option value="linear">Lineaarinen</option>
                                <option value="log">Logaritminen</option>
                              </select>
                              {project.basemap === 'finland_maakunnat' && (
                                <label className="checkbox-row small">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(layer.showValues)}
                                    onChange={(e) => onUpdateLayer(layer.id, { showValues: e.target.checked })}
                                  />
                                  <span>Arvot</span>
                                </label>
                              )}
                            </div>

                            <label className="opacity-slider-wrap">
                              <span>Peittävyys</span>
                              <input
                                type="range"
                                min={0.2}
                                max={1}
                                step={0.05}
                                value={layer.opacity ?? 1}
                                onChange={(e) => onUpdateLayer(layer.id, { opacity: Number(e.target.value) })}
                              />
                            </label>
                          </>
                        )}

                        {layer.type !== 'choropleth' && (
                          <>
                            <div className="layer-inline-row">
                              <label className="color-pick">
                                <span>Väri</span>
                                <input
                                  type="color"
                                  value={layer.color || '#1E6F8C'}
                                  onChange={(e) => onUpdateLayer(layer.id, { color: e.target.value })}
                                />
                              </label>
                              <div className="swatch-dots">
                                {QUICK_SWATCHES.slice(0, 6).map((hex) => (
                                  <button
                                    key={hex}
                                    type="button"
                                    className="swatch-dot"
                                    style={{ background: hex }}
                                    title={hex}
                                    onClick={() => onUpdateLayer(layer.id, { color: hex })}
                                  />
                                ))}
                              </div>
                            </div>

                            {/* POINTS / BUBBLES GRAPHIC CONTROLS */}
                            {layer.type === 'points' && (
                              <>
                                {layer.sizeMode !== 'density' && (
                                  <div className="two-col-row">
                                    <label className="field-label">
                                      Koon muuttuja
                                      <select
                                        id={`size-field-${layer.id}`}
                                        className="compact-select"
                                        value={layer.sizeField || 'value'}
                                        onChange={(e) =>
                                          onUpdateLayer(layer.id, {
                                            sizeField: e.target.value,
                                            sizeMode: 'proportional',
                                          })
                                        }
                                      >
                                        {listPointMetricFields(layer).map((f) => (
                                          <option key={f.key} value={f.key}>
                                            {f.label}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                    <label className="field-label">
                                      Koon tila
                                      <select
                                        className="compact-select"
                                        value={layer.sizeMode || 'proportional'}
                                        onChange={(e) =>
                                          onUpdateLayer(layer.id, {
                                            sizeMode: e.target.value as 'fixed' | 'proportional',
                                          })
                                        }
                                      >
                                        <option value="proportional">Arvon mukaan</option>
                                        <option value="fixed">Tasakokoinen</option>
                                      </select>
                                    </label>
                                  </div>
                                )}

                                <label className="opacity-slider-wrap">
                                  <span>Pallon koko ({Math.round((layer.pointScale ?? 1) * 100)} %)</span>
                                  <input
                                    id={`point-scale-${layer.id}`}
                                    type="range"
                                    min={0.4}
                                    max={2.4}
                                    step={0.1}
                                    value={layer.pointScale ?? 1}
                                    onChange={(e) => onUpdateLayer(layer.id, { pointScale: Number(e.target.value) })}
                                  />
                                </label>

                                {layer.sizeMode !== 'density' && (
                                  <div className="layer-inline-row">
                                    <label className="checkbox-row small">
                                      <input
                                        id={`neg-color-toggle-${layer.id}`}
                                        type="checkbox"
                                        checked={Boolean(layer.negativeColor)}
                                        onChange={(e) =>
                                          onUpdateLayer(layer.id, {
                                            negativeColor: e.target.checked ? '#C0392B' : undefined,
                                          })
                                        }
                                      />
                                      <span>Negatiivinen (&lt; 0) väri</span>
                                    </label>
                                    {layer.negativeColor && (
                                      <label className="color-pick">
                                        <input
                                          id={`neg-color-picker-${layer.id}`}
                                          type="color"
                                          value={layer.negativeColor}
                                          onChange={(e) =>
                                            onUpdateLayer(layer.id, { negativeColor: e.target.value })
                                          }
                                        />
                                      </label>
                                    )}
                                  </div>
                                )}

                                {layer.sizeMode !== 'density' && (
                                  <>
                                    <div className="two-col-row">
                                      <label className="field-label">
                                        Nimien näyttö
                                        <select
                                          id={`label-mode-${layer.id}`}
                                          className="compact-select"
                                          value={layer.labelMode || (layer.showLabels ? 'auto' : 'none')}
                                          onChange={(e) => {
                                            const mode = e.target.value as LabelMode;
                                            onUpdateLayer(layer.id, {
                                              labelMode: mode,
                                              showLabels: mode !== 'none',
                                            });
                                          }}
                                        >
                                          <option value="none">Piilota nimet</option>
                                          <option value="auto">Siisti (automaattinen)</option>
                                          <option value="all">Näytä kaikki nimet</option>
                                        </select>
                                      </label>
                                      <label className="field-label">
                                        Teksti ({layer.labelFontSize ?? 10.5} px)
                                        <input
                                          type="range"
                                          min={8}
                                          max={18}
                                          step={0.5}
                                          value={layer.labelFontSize ?? 10.5}
                                          onChange={(e) =>
                                            onUpdateLayer(layer.id, { labelFontSize: Number(e.target.value) })
                                          }
                                        />
                                      </label>
                                    </div>

                                    {(layer.points ?? []).some((p) => p.labelOffset) && (
                                      <button
                                        type="button"
                                        className="btn-ghost compact full-width"
                                        onClick={() =>
                                          onUpdateLayer(layer.id, {
                                            points: (layer.points ?? []).map((p) => ({
                                              ...p,
                                              labelOffset: undefined,
                                            })),
                                          })
                                        }
                                      >
                                        <RotateCcw size={12} /> Palauta siirretyt nimet
                                      </button>
                                    )}
                                  </>
                                )}
                              </>
                            )}

                            {/* ARCS / ROUTES GRAPHIC CONTROLS */}
                            {layer.type === 'arcs' && (
                              <>
                                <div className="layer-inline-row">
                                  <label className="opacity-slider-wrap">
                                    <span>
                                      Kaarevuus ({Math.round((layer.arcCurvature ?? 0.35) * 100)} %)
                                    </span>
                                    <input
                                      id={`arc-curve-${layer.id}`}
                                      type="range"
                                      min={-1}
                                      max={1}
                                      step={0.05}
                                      value={layer.arcCurvature ?? 0.35}
                                      onChange={(e) =>
                                        onUpdateLayer(layer.id, { arcCurvature: Number(e.target.value) })
                                      }
                                    />
                                  </label>
                                  <button
                                    id={`arc-flip-${layer.id}`}
                                    type="button"
                                    className="btn-ghost compact"
                                    title="Käännä kaaren suunta (ylös ↔ alas)"
                                    onClick={() => {
                                      const curr = layer.arcCurvature ?? 0.35;
                                      onUpdateLayer(layer.id, { arcCurvature: curr === 0 ? -0.35 : -curr });
                                    }}
                                  >
                                    <ArrowLeftRight size={12} /> Käännä
                                  </button>
                                </div>

                                <div className="two-col-row">
                                  <label className="field-label">
                                    Viivan paksuus
                                    <select
                                      id={`arc-width-mode-${layer.id}`}
                                      className="compact-select"
                                      value={layer.arcWidthMode || 'proportional'}
                                      onChange={(e) =>
                                        onUpdateLayer(layer.id, {
                                          arcWidthMode: e.target.value as 'proportional' | 'fixed',
                                        })
                                      }
                                    >
                                      <option value="proportional">Määrän mukaan</option>
                                      <option value="fixed">Tasapaksu</option>
                                    </select>
                                  </label>
                                  <label className="field-label">
                                    Paksuus ({(layer.arcMaxWidth ?? 5.2).toFixed(1)} px)
                                    <input
                                      id={`arc-max-width-${layer.id}`}
                                      type="range"
                                      min={1.5}
                                      max={14}
                                      step={0.5}
                                      value={layer.arcMaxWidth ?? 5.2}
                                      onChange={(e) =>
                                        onUpdateLayer(layer.id, { arcMaxWidth: Number(e.target.value) })
                                      }
                                    />
                                  </label>
                                </div>

                                <label className="checkbox-row small">
                                  <input
                                    id={`arc-arrows-${layer.id}`}
                                    type="checkbox"
                                    checked={Boolean(layer.showArrows)}
                                    onChange={(e) => onUpdateLayer(layer.id, { showArrows: e.target.checked })}
                                  />
                                  <span>Näytä suuntanuolet</span>
                                </label>
                              </>
                            )}

                            {/* LINES / CORRIDORS GRAPHIC CONTROLS */}
                            {layer.type === 'lines' && (
                              <div className="two-col-row">
                                <label className="field-label">
                                  Paksuus ({(layer.strokeWidth ?? 2).toFixed(1)} px)
                                  <input
                                    type="range"
                                    min={0.6}
                                    max={7}
                                    step={0.2}
                                    value={layer.strokeWidth ?? 2}
                                    onChange={(e) =>
                                      onUpdateLayer(layer.id, { strokeWidth: Number(e.target.value) })
                                    }
                                  />
                                </label>
                                <label className="field-label">
                                  Viivatyyli
                                  <select
                                    className="compact-select"
                                    value={layer.dashArray || 'none'}
                                    onChange={(e) => onUpdateLayer(layer.id, { dashArray: e.target.value })}
                                  >
                                    <option value="none">Yhtenäinen</option>
                                    <option value="6,3">Katkoviiva</option>
                                    <option value="3,3">Tiheä katko</option>
                                    <option value="1.5,4">Pisteviiva</option>
                                  </select>
                                </label>
                              </div>
                            )}

                            <label className="opacity-slider-wrap">
                              <span>Peittävyys</span>
                              <input
                                type="range"
                                min={0.2}
                                max={1}
                                step={0.05}
                                value={layer.opacity ?? 0.9}
                                onChange={(e) => onUpdateLayer(layer.id, { opacity: Number(e.target.value) })}
                              />
                            </label>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </aside>
  );
};
