import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileCode2, FileImage, FilePlus2, FileText, FolderOpen, Save, Sparkles } from 'lucide-react';
import { api } from './api';
import { AiAssistant } from './components/AiAssistant';
import { MapCanvas } from './components/MapCanvas';
import { Sidebar } from './components/Sidebar';
import { exportMapAsPdf, exportMapAsPng, exportMapAsSvg, exportProjectJson } from './exportUtils';
import { ASPECT_RATIOS } from './themes';
import { APP_VERSION } from './version';
import type {
  AspectRatioId,
  BasemapId,
  BasemapMeta,
  MapLayer,
  MapProject,
  PresetSummary,
  ProjectionId,
} from './types';

const INITIAL_PROJECT: MapProject = {
  id: 'loading',
  title: 'Maupertuis — Kartta-infograafit',
  subtitle: 'Ladataan ensimmäistä esimerkkikarttaa…',
  source: 'Tilastokeskus, Natural Earth',
  basemap: 'finland_maakunnat',
  projection: 'finland',
  theme: 'nordic-editorial',
  aspectRatio: '16:9',
  showGraticule: false,
  layers: [],
};

export function App() {
  const [project, setProject] = useState<MapProject>(INITIAL_PROJECT);
  const [presets, setPresets] = useState<PresetSummary[]>([]);
  const [basemaps, setBasemaps] = useState<BasemapMeta[]>([]);
  const [topologyCache, setTopologyCache] = useState<Record<string, any>>({});
  const [activePresetId, setActivePresetId] = useState<string>('jyvaskyla_350km');
  const [sidebarTab, setSidebarTab] = useState<'presets' | 'data' | 'editor' | 'style'>('presets');
  const [aiOpen, setAiOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [exporting, setExporting] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const projectInputRef = useRef<HTMLInputElement | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const ensureBasemapLoaded = useCallback(
    async (basemapId: BasemapId) => {
      if (topologyCache[basemapId]) return;
      const topo = await api.getBasemap(basemapId);
      setTopologyCache((prev) => ({ ...prev, [basemapId]: topo }));
    },
    [topologyCache]
  );

  const handleSelectPreset = useCallback(
    async (presetId: string) => {
      setLoading(true);
      setActivePresetId(presetId);
      try {
        const data = await api.loadPreset(presetId);
        await ensureBasemapLoaded(data.basemap);
        setProject((prev) => ({
          ...data,
          aspectRatio: prev.aspectRatio || '16:9',
          theme: prev.theme || data.theme || 'nordic-editorial',
        }));
      } catch (err: any) {
        notify(`Kartan lataus epäonnistui: ${err.message}`, true);
      } finally {
        setLoading(false);
      }
    },
    [ensureBasemapLoaded, notify]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [pList, bList] = await Promise.all([api.listPresets(), api.listBasemaps()]);
        if (!active) return;
        setPresets(pList);
        setBasemaps(bList);
        const firstPreset = await api.loadPreset('jyvaskyla_350km');
        const topo = await api.getBasemap(firstPreset.basemap);
        if (!active) return;
        setTopologyCache({ [firstPreset.basemap]: topo });
        setProject({ ...firstPreset, aspectRatio: '16:9' });
      } catch (err: any) {
        if (active) notify(`Taustapalveluun ei saatu yhteyttä: ${err.message}`, true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [notify]);

  const handleNewBlankMap = useCallback(() => {
    setActivePresetId('');
    setProject((prev) => ({
      id: `blank-${Date.now()}`,
      title: 'Uusi kartta-infograafi',
      subtitle: 'Lisää dataa Lähteet- tai Data-välilehdeltä ja muotoile Tyyli-näkymässä',
      source: 'Lähde: oma aineisto / avoin data',
      basemap: prev.basemap,
      projection: prev.projection,
      theme: prev.theme,
      customColors: prev.customColors,
      aspectRatio: prev.aspectRatio || '16:9',
      showGraticule: false,
      analysisSummary: null,
      layers: [],
    }));
    setSidebarTab('editor');
    notify('Luotu uusi tyhjä kartta. Lisää piste-, reitti- tai tilastokerros.');
  }, [notify]);

  const handleUpdateProject = useCallback(
    (patch: Partial<MapProject>) => {
      if (patch.basemap) {
        ensureBasemapLoaded(patch.basemap).catch((err) => notify(err.message, true));
      }
      setProject((prev) => ({ ...prev, ...patch }));
    },
    [ensureBasemapLoaded, notify]
  );

  const handleUpdateLayer = useCallback((layerId: string, patch: Partial<MapLayer>) => {
    setProject((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
    }));
  }, []);

  const handleMoveLabel = useCallback((layerId: string, pointIndex: number, offset: [number, number]) => {
    setProject((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => {
        if (l.id !== layerId || !l.points) return l;
        const pts = [...l.points];
        if (!pts[pointIndex]) return l;
        pts[pointIndex] = { ...pts[pointIndex], labelOffset: offset };
        return { ...l, points: pts };
      }),
    }));
  }, []);

  const handleAddLayer = useCallback(
    (layer: MapLayer, projectPatch?: Partial<MapProject>) => {
      if (projectPatch?.basemap) {
        ensureBasemapLoaded(projectPatch.basemap).catch((err) => notify(err.message, true));
      }
      setProject((prev) => {
        const baseLayers =
          layer.type === 'choropleth' ? prev.layers.filter((l) => l.type !== 'choropleth') : prev.layers;
        return {
          ...prev,
          ...projectPatch,
          layers: layer.type === 'choropleth' ? [layer, ...baseLayers] : [...baseLayers, layer],
        };
      });
    },
    [ensureBasemapLoaded, notify]
  );

  const handleRemoveLayer = useCallback((layerId: string) => {
    setProject((prev) => ({
      ...prev,
      layers: prev.layers.filter((l) => l.id !== layerId),
    }));
  }, []);

  const handleExport = async (kind: 'svg' | 'png' | 'pdf') => {
    if (!svgRef.current) return;
    setExporting(kind);
    try {
      if (kind === 'svg') {
        exportMapAsSvg(svgRef.current, project.title);
        notify('SVG-vektoritiedosto tallennettu.');
      } else if (kind === 'png') {
        await exportMapAsPng(svgRef.current, project.title, 2);
        notify('Korkean tarkkuuden PNG (2x) tallennettu.');
      } else {
        await exportMapAsPdf(svgRef.current, project.title);
        notify('Vektoripohjainen PDF tallennettu.');
      }
    } catch (err: any) {
      notify(`Vienti epäonnistui: ${err.message}`, true);
    } finally {
      setExporting(null);
    }
  };

  const handleLoadProjectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const loaded = JSON.parse(text) as MapProject;
      if (!loaded.basemap || !Array.isArray(loaded.layers)) {
        throw new Error('Virheellinen Maupertuis-projektitiedosto.');
      }
      await ensureBasemapLoaded(loaded.basemap);
      setProject(loaded);
      setActivePresetId('');
      notify(`Projekti "${loaded.title}" avattu.`);
    } catch (err: any) {
      notify(`Projektin avaus epäonnistui: ${err.message}`, true);
    } finally {
      e.target.value = '';
    }
  };

  const currentTopology = topologyCache[project.basemap] || null;

  return (
    <div className="studio-shell">
      <header className="studio-topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">M</div>
          <div>
            <div className="brand-title-row">
              <h1 className="brand-title">Maupertuis</h1>
              <span className="brand-version" id="app-version" title={`Maupertuis versio ${APP_VERSION}`}>
                v{APP_VERSION}
              </span>
            </div>
            <span className="brand-subtitle">Kartta-infograafistudio</span>
          </div>
        </div>

        <div className="topbar-controls">
          <label className="topbar-select-wrap">
            <span>Karttapohja</span>
            <select
              id="basemap-select"
              value={project.basemap}
              onChange={(e) => {
                const bm = e.target.value as BasemapId;
                const defaultProj: ProjectionId = bm.startsWith('finland')
                  ? 'finland'
                  : bm === 'europe'
                  ? 'europe'
                  : 'equalEarth';
                handleUpdateProject({ basemap: bm, projection: defaultProj });
              }}
            >
              {(basemaps.length
                ? basemaps
                : [
                    { id: 'finland_maakunnat', name: 'Suomi — Maakunnat (19)' },
                    { id: 'finland_kunnat', name: 'Suomi — Kunnat (308)' },
                    { id: 'europe', name: 'Eurooppa — Valtiot' },
                    { id: 'world', name: 'Maailma — Valtiot' },
                  ]
              ).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>

          <label className="topbar-select-wrap">
            <span>Projektio</span>
            <select
              id="projection-select"
              value={project.projection}
              onChange={(e) => handleUpdateProject({ projection: e.target.value as ProjectionId })}
            >
              <option value="finland">Suomi (TM35)</option>
              <option value="europe">Eurooppa (LAEA)</option>
              <option value="equalEarth">Equal Earth</option>
              <option value="naturalEarth">Natural Earth</option>
              <option value="mercator">Mercator</option>
            </select>
          </label>

          <label className="topbar-select-wrap">
            <span>Kuvasuhde</span>
            <select
              id="aspect-ratio-select"
              value={project.aspectRatio || '16:9'}
              onChange={(e) => handleUpdateProject({ aspectRatio: e.target.value as AspectRatioId })}
            >
              {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((ar) => (
                <option key={ar} value={ar}>
                  {ASPECT_RATIOS[ar].label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="topbar-actions">
          <button
            id="ai-toggle-btn"
            type="button"
            className={`btn-ghost ai-trigger-btn ${aiOpen ? 'is-active' : ''}`}
            title="Luo tai muokkaa karttaa tekoälyllä"
            onClick={() => setAiOpen((v) => !v)}
          >
            <Sparkles size={14} /> AI-kartturi
          </button>
          <button
            id="new-map-btn"
            type="button"
            className="btn-ghost"
            title="Aloita uusi tyhjä kartta"
            onClick={handleNewBlankMap}
          >
            <FilePlus2 size={14} /> Uusi
          </button>
          <button
            id="open-project-btn"
            type="button"
            className="btn-ghost icon-only"
            title="Avaa projektitiedosto (.json)"
            onClick={() => projectInputRef.current?.click()}
          >
            <FolderOpen size={15} />
          </button>
          <input
            ref={projectInputRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={handleLoadProjectFile}
          />
          <button
            id="save-project-btn"
            type="button"
            className="btn-ghost icon-only"
            title="Tallenna projekti (.json)"
            onClick={() => {
              exportProjectJson(project);
              notify('Projektitiedosto (.maupertuis.json) tallennettu.');
            }}
          >
            <Save size={15} />
          </button>

          <div className="export-group" role="group" aria-label="Vie kartta">
            <span className="export-prefix">
              <Download size={13} /> Vie
            </span>
            <button
              id="export-svg-btn"
              type="button"
              className="export-btn"
              disabled={exporting !== null}
              onClick={() => handleExport('svg')}
            >
              <FileCode2 size={13} /> SVG
            </button>
            <button
              id="export-png-btn"
              type="button"
              className="export-btn"
              disabled={exporting !== null}
              onClick={() => handleExport('png')}
            >
              <FileImage size={13} /> PNG
            </button>
            <button
              id="export-pdf-btn"
              type="button"
              className="export-btn primary"
              disabled={exporting !== null}
              onClick={() => handleExport('pdf')}
            >
              <FileText size={13} /> PDF
            </button>
          </div>
        </div>
      </header>

      <main className="studio-workspace">
        <Sidebar
          project={project}
          presets={presets}
          activePresetId={activePresetId}
          activeTab={sidebarTab}
          onTabChange={setSidebarTab}
          onSelectPreset={handleSelectPreset}
          onUpdateProject={handleUpdateProject}
          onUpdateLayer={handleUpdateLayer}
          onAddLayer={handleAddLayer}
          onRemoveLayer={handleRemoveLayer}
          onNotify={notify}
        />
        <MapCanvas
          project={project}
          topology={currentTopology}
          svgRef={svgRef}
          loading={loading}
          onMoveLabel={handleMoveLabel}
        />
        <AiAssistant
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          currentProject={project}
          onApplyProject={async (nextProj) => {
            await ensureBasemapLoaded(nextProj.basemap);
            setActivePresetId('');
            setProject(nextProj);
          }}
          onNotify={notify}
        />
      </main>

      {toast && (
        <div className={`studio-toast ${toast.isError ? 'is-error' : ''}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}

export default App;
