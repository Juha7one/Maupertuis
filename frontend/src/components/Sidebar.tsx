import React, { useEffect, useState } from 'react';
import {
  Compass,
  Database,
  Eye,
  EyeOff,
  FileUp,
  Layers,
  MapPin,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import { MAP_THEMES, PALETTES } from '../themes';
import type {
  BasemapId,
  MapLayer,
  MapProject,
  PaletteId,
  PresetSummary,
  PxWebItem,
  PxWebMetadata,
  ThemeId,
} from '../types';

interface SidebarProps {
  project: MapProject;
  presets: PresetSummary[];
  activePresetId: string;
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

export const Sidebar: React.FC<SidebarProps> = ({
  project,
  presets,
  activePresetId,
  onSelectPreset,
  onUpdateProject,
  onUpdateLayer,
  onAddLayer,
  onRemoveLayer,
  onNotify,
}) => {
  const [tab, setTab] = useState<'presets' | 'data' | 'style'>('presets');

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

  // Radius analysis state
  const [radiusCity, setRadiusCity] = useState('Jyväskylä');
  const [radiusLon, setRadiusLon] = useState(25.7473);
  const [radiusLat, setRadiusLat] = useState(62.2426);
  const [radiusKm, setRadiusKm] = useState(350);
  const [radiusRunning, setRadiusRunning] = useState(false);

  // Upload state
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (tab === 'data' && pxResults.length === 0) {
      handlePxSearch('');
    }
  }, [tab, provider]);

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
        onNotify('Yhtään aluetta ei voitu yhdistää valittuun karttapohjaan. Kokeile toista karttapohjaa.', true);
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
      onNotify(`Tuotu ${res.matchedCount} aluetta kartalle (${provider === 'luke' ? 'Luke' : 'StatFin'}).`);
    } catch (err: any) {
      onNotify(`Aineiston haku epäonnistui: ${err.message}`, true);
    } finally {
      setPxLoading(false);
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
        ? `${res.populationInside.toLocaleString('fi-FI')} asukasta (${res.sharePercent} % Suomesta)`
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

      // Replace previous spatial radius layers cleanly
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

  return (
    <aside className="studio-sidebar">
      <nav className="sidebar-tabs" role="tablist">
        <button
          id="tab-presets"
          role="tab"
          aria-selected={tab === 'presets'}
          className={`sidebar-tab ${tab === 'presets' ? 'is-active' : ''}`}
          onClick={() => setTab('presets')}
        >
          <Sparkles size={15} />
          <span>Esimerkit</span>
        </button>
        <button
          id="tab-data"
          role="tab"
          aria-selected={tab === 'data'}
          className={`sidebar-tab ${tab === 'data' ? 'is-active' : ''}`}
          onClick={() => setTab('data')}
        >
          <Database size={15} />
          <span>Datalähteet</span>
        </button>
        <button
          id="tab-style"
          role="tab"
          aria-selected={tab === 'style'}
          className={`sidebar-tab ${tab === 'style' ? 'is-active' : ''}`}
          onClick={() => setTab('style')}
        >
          <Layers size={15} />
          <span>Muotoilu</span>
        </button>
      </nav>

      <div className="sidebar-scroll">
        {/* TAB 1: PRESETS */}
        {tab === 'presets' && (
          <section className="panel-section">
            <div className="section-header">
              <h2>Valmiit karttapohjat</h2>
              <p>Kokeile kaikkia viittä esimerkkikarttaa ja StatFin-livehakua yhdellä klikkauksella.</p>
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

        {/* TAB 2: DATA & CONNECTORS */}
        {tab === 'data' && (
          <div className="data-stack">
            {/* StatFin & Luke PxWeb Explorer */}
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
                  {pxResults.slice(0, 12).map((item) => (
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

            {/* Spatial Radius & Population Grid Tool */}
            <section className="panel-section">
              <div className="section-header">
                <h2>
                  <Compass size={15} className="inline-icon" /> Säde- ja väestöanalyysi
                </h2>
                <p>Laske väestömäärä Tilastokeskuksen 5×5 km ruuduista valitulla säteellä.</p>
              </div>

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
                Säde: <strong className="mono">{radiusKm} km</strong>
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

            {/* File Upload (CSV / Excel / GeoJSON) */}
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
          </div>
        )}

        {/* TAB 3: STYLE & LAYERS */}
        {tab === 'style' && (
          <div className="data-stack">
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
                <h2>Visuaalinen teema</h2>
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
                      onClick={() => onUpdateProject({ theme: tid })}
                    >
                      <div className="theme-swatch" style={{ background: t.canvasBg, borderColor: t.legendBorder }}>
                        <span style={{ background: t.oceanBg }} />
                        <span style={{ background: t.landFill }} />
                        <span style={{ background: t.accent }} />
                      </div>
                      <span className="theme-name">{t.name}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="panel-section">
              <div className="section-header">
                <h2>Kerrokset ({project.layers.length})</h2>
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
                        {layer.type === 'choropleth' ? (
                          <>
                            <select
                              value={layer.palette || 'blues'}
                              onChange={(e) => onUpdateLayer(layer.id, { palette: e.target.value as PaletteId })}
                            >
                              {(Object.keys(PALETTES) as PaletteId[]).map((pid) => (
                                <option key={pid} value={pid}>
                                  {PALETTES[pid].name}
                                </option>
                              ))}
                            </select>
                            {project.basemap === 'finland_maakunnat' && (
                              <label className="checkbox-row small">
                                <input
                                  type="checkbox"
                                  checked={Boolean(layer.showValues)}
                                  onChange={(e) => onUpdateLayer(layer.id, { showValues: e.target.checked })}
                                />
                                <span>Arvot kartalle</span>
                              </label>
                            )}
                          </>
                        ) : (
                          <div className="layer-inline-row">
                            <label className="color-pick">
                              <span>Väri</span>
                              <input
                                type="color"
                                value={layer.color || '#1E6F8C'}
                                onChange={(e) => onUpdateLayer(layer.id, { color: e.target.value })}
                              />
                            </label>
                            {layer.type === 'points' && layer.sizeMode !== 'density' && (
                              <label className="checkbox-row small">
                                <input
                                  type="checkbox"
                                  checked={Boolean(layer.showLabels)}
                                  onChange={(e) => onUpdateLayer(layer.id, { showLabels: e.target.checked })}
                                />
                                <span>Nimet</span>
                              </label>
                            )}
                          </div>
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
