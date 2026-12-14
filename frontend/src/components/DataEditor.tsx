import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardPaste, Plus, Route, MapPin, Trash2 } from 'lucide-react';
import { api } from '../api';
import {
  getPointMetricValue,
  getRecordMetricValue,
  listChoroplethMetricFields,
  listPointMetricFields,
} from '../metrics';
import type { ChoroplethRecord, MapArc, MapLayer, MapPoint, MapProject } from '../types';

interface DataEditorProps {
  project: MapProject;
  onUpdateLayer: (layerId: string, patch: Partial<MapLayer>) => void;
  onAddLayer: (layer: MapLayer, projectPatch?: Partial<MapProject>) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const DataEditor: React.FC<DataEditorProps> = ({
  project,
  onUpdateLayer,
  onAddLayer,
  onNotify,
}) => {
  const editableLayers = useMemo(
    () => project.layers.filter((l) => l.type === 'points' || l.type === 'arcs' || l.type === 'choropleth'),
    [project.layers]
  );

  const [selectedLayerId, setSelectedLayerId] = useState<string>(editableLayers[0]?.id || '');
  const [filterText, setFilterText] = useState('');

  // Custom column creation
  const [newColName, setNewColName] = useState('');

  // Paste from Excel / CSV
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');

  // Add new point by geocoding
  const [newPointName, setNewPointName] = useState('');
  const [newPointValue, setNewPointValue] = useState('10');
  const [addingRow, setAddingRow] = useState(false);

  // Add new arc by geocoding
  const [newArcFrom, setNewArcFrom] = useState('');
  const [newArcTo, setNewArcTo] = useState('');
  const [newArcVal, setNewArcVal] = useState('5');

  useEffect(() => {
    if (!editableLayers.some((l) => l.id === selectedLayerId)) {
      setSelectedLayerId(editableLayers[0]?.id || '');
    }
  }, [editableLayers, selectedLayerId]);

  const activeLayer = editableLayers.find((l) => l.id === selectedLayerId) || null;

  const handleCreateBlankLayer = (kind: 'points' | 'arcs') => {
    const id = `custom-${kind}-${Date.now()}`;
    const layer: MapLayer =
      kind === 'points'
        ? {
            id,
            type: 'points',
            name: 'Omat pisteet',
            visible: true,
            color: '#185A70',
            sizeMode: 'proportional',
            sizeField: 'value',
            pointScale: 1,
            showLabels: true,
            labelMode: 'all',
            points: [],
          }
        : {
            id,
            type: 'arcs',
            name: 'Omat reitit',
            visible: true,
            color: '#C45A32',
            opacity: 0.88,
            arcCurvature: -0.3,
            arcWidthMode: 'proportional',
            arcMaxWidth: 5,
            showArrows: true,
            arcs: [],
          };
    onAddLayer(layer);
    setSelectedLayerId(id);
    onNotify(`Luotu uusi tyhjä ${kind === 'points' ? 'pistekerros' : 'reittikerros'}.`);
  };

  const handleAddCustomColumn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLayer) return;
    const col = newColName.trim();
    if (!col) return;

    if (activeLayer.type === 'points') {
      const updated = (activeLayer.points ?? []).map((pt) => ({
        ...pt,
        metrics: { ...(pt.metrics || {}), [col]: pt.metrics?.[col] ?? 0 },
      }));
      onUpdateLayer(activeLayer.id, {
        points: updated,
        sizeField: col,
        sizeMode: 'proportional',
      });
      setNewColName('');
      onNotify(`Lisätty sarake "${col}" ja valittu se kuplien koon mittariksi.`);
    } else if (activeLayer.type === 'choropleth') {
      const updated = (activeLayer.records ?? []).map((rec) => ({
        ...rec,
        metrics: { ...(rec.metrics || {}), [col]: rec.metrics?.[col] ?? 0 },
      }));
      onUpdateLayer(activeLayer.id, {
        records: updated,
        valueField: col,
      });
      setNewColName('');
      onNotify(`Lisätty sarake "${col}" ja valittu se aluevärityksen mittariksi.`);
    }
  };

  const handleApplyPaste = () => {
    if (!activeLayer || !pasteText.trim()) return;
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const pairs = new Map<string, number>();
    for (const line of lines) {
      const parts = line.split(/[\t;]|,\s*/);
      if (parts.length < 2) continue;
      const key = parts[0].trim().toLowerCase();
      const num = parseFloat(parts[1].replace(/\s+/g, '').replace(',', '.'));
      if (key && Number.isFinite(num)) {
        pairs.set(key, num);
      }
    }

    if (pairs.size === 0) {
      onNotify('Ei tunnistettuja "Nimi;Arvo" tai Excel-rivejä.', true);
      return;
    }

    let matched = 0;
    if (activeLayer.type === 'points') {
      const field = activeLayer.sizeField || 'value';
      const updated = (activeLayer.points ?? []).map((pt) => {
        const val = pairs.get(pt.name.trim().toLowerCase());
        if (val === undefined) return pt;
        matched += 1;
        if (field === 'value') return { ...pt, value: val };
        if (field === 'vertical') return { ...pt, vertical: val };
        if (field === 'lifts') return { ...pt, lifts: val };
        return { ...pt, metrics: { ...(pt.metrics || {}), [field]: val } };
      });
      onUpdateLayer(activeLayer.id, { points: updated });
    } else if (activeLayer.type === 'choropleth') {
      const field = activeLayer.valueField || 'value';
      const updated = (activeLayer.records ?? []).map((rec) => {
        const val =
          pairs.get(rec.name.trim().toLowerCase()) ?? pairs.get(rec.code.trim().toLowerCase());
        if (val === undefined) return rec;
        matched += 1;
        if (field === 'value') return { ...rec, value: val };
        return { ...rec, metrics: { ...(rec.metrics || {}), [field]: val } };
      });
      onUpdateLayer(activeLayer.id, { records: updated });
    }

    setPasteText('');
    setShowPaste(false);
    onNotify(`Päivitetty ${matched} riviä liitetystä aineistosta.`);
  };

  const handleAddPointByPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLayer || activeLayer.type !== 'points' || !newPointName.trim()) return;
    setAddingRow(true);
    try {
      const country = project.basemap.startsWith('finland') ? 'fi' : '';
      const hits = await api.geocode(newPointName.trim(), country);
      if (hits.length === 0) {
        onNotify(`Paikkaa "${newPointName}" ei löytynyt.`, true);
        return;
      }
      const h = hits[0];
      const numVal = parseFloat(newPointValue.replace(',', '.')) || 1;
      const field = activeLayer.sizeField || 'value';
      const pt: MapPoint = {
        name: newPointName.trim(),
        lon: h.lon,
        lat: h.lat,
        value: field === 'value' ? numVal : 1,
        vertical: field === 'vertical' ? numVal : undefined,
        lifts: field === 'lifts' ? numVal : undefined,
        metrics:
          field !== 'value' && field !== 'vertical' && field !== 'lifts'
            ? { [field]: numVal }
            : undefined,
        showLabel: true,
      };
      onUpdateLayer(activeLayer.id, { points: [pt, ...(activeLayer.points ?? [])] });
      setNewPointName('');
      onNotify(`Lisätty piste "${pt.name}" (${h.lat.toFixed(2)}°N, ${h.lon.toFixed(2)}°E).`);
    } catch (err: any) {
      onNotify(`Pisteen lisäys epäonnistui: ${err.message}`, true);
    } finally {
      setAddingRow(false);
    }
  };

  const handleAddArcByPlaces = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLayer || activeLayer.type !== 'arcs' || !newArcFrom.trim() || !newArcTo.trim()) return;
    setAddingRow(true);
    try {
      const country = project.basemap.startsWith('finland') ? 'fi' : '';
      const [fromHits, toHits] = await Promise.all([
        api.geocode(newArcFrom.trim(), country),
        api.geocode(newArcTo.trim(), country),
      ]);
      if (!fromHits.length || !toHits.length) {
        onNotify('Lähtö- tai kohdepaikkaa ei löytynyt geokoodauksella.', true);
        return;
      }
      const val = parseFloat(newArcVal.replace(',', '.')) || 1;
      const arc: MapArc = {
        from: [fromHits[0].lon, fromHits[0].lat],
        to: [toHits[0].lon, toHits[0].lat],
        fromName: newArcFrom.trim(),
        toName: newArcTo.trim(),
        value: val,
      };
      onUpdateLayer(activeLayer.id, { arcs: [arc, ...(activeLayer.arcs ?? [])] });
      setNewArcFrom('');
      setNewArcTo('');
      onNotify(`Lisätty reitti ${arc.fromName} → ${arc.toName}.`);
    } catch (err: any) {
      onNotify(`Reitin lisäys epäonnistui: ${err.message}`, true);
    } finally {
      setAddingRow(false);
    }
  };

  const updatePointField = (idx: number, field: string, rawVal: string) => {
    if (!activeLayer || activeLayer.type !== 'points') return;
    const pts = [...(activeLayer.points ?? [])];
    const pt = { ...pts[idx] };
    if (field === 'name') {
      pt.name = rawVal;
    } else {
      const num = parseFloat(rawVal.replace(',', '.'));
      const val = Number.isFinite(num) ? num : 0;
      if (field === 'value') pt.value = val;
      else if (field === 'vertical') pt.vertical = val;
      else if (field === 'lifts') pt.lifts = val;
      else pt.metrics = { ...(pt.metrics || {}), [field]: val };
    }
    pts[idx] = pt;
    onUpdateLayer(activeLayer.id, { points: pts });
  };

  const togglePointLabel = (idx: number) => {
    if (!activeLayer || activeLayer.type !== 'points') return;
    const pts = [...(activeLayer.points ?? [])];
    pts[idx] = { ...pts[idx], showLabel: pts[idx].showLabel === false ? true : false };
    onUpdateLayer(activeLayer.id, { points: pts });
  };

  const deletePoint = (idx: number) => {
    if (!activeLayer || activeLayer.type !== 'points') return;
    const pts = (activeLayer.points ?? []).filter((_, i) => i !== idx);
    onUpdateLayer(activeLayer.id, { points: pts });
  };

  const updateArcField = (idx: number, field: 'fromName' | 'toName' | 'value', rawVal: string) => {
    if (!activeLayer || activeLayer.type !== 'arcs') return;
    const arcs = [...(activeLayer.arcs ?? [])];
    const a = { ...arcs[idx] };
    if (field === 'value') {
      const num = parseFloat(rawVal.replace(',', '.'));
      a.value = Number.isFinite(num) ? num : 0;
    } else {
      a[field] = rawVal;
    }
    arcs[idx] = a;
    onUpdateLayer(activeLayer.id, { arcs });
  };

  const deleteArc = (idx: number) => {
    if (!activeLayer || activeLayer.type !== 'arcs') return;
    const arcs = (activeLayer.arcs ?? []).filter((_, i) => i !== idx);
    onUpdateLayer(activeLayer.id, { arcs });
  };

  const updateChoroplethField = (idx: number, field: string, rawVal: string) => {
    if (!activeLayer || activeLayer.type !== 'choropleth') return;
    const recs = [...(activeLayer.records ?? [])];
    const r: ChoroplethRecord = { ...recs[idx] };
    const num = parseFloat(rawVal.replace(',', '.'));
    const val = Number.isFinite(num) ? num : 0;
    if (field === 'value') r.value = val;
    else r.metrics = { ...(r.metrics || {}), [field]: val };
    recs[idx] = r;
    onUpdateLayer(activeLayer.id, { records: recs });
  };

  const q = filterText.trim().toLowerCase();

  return (
    <div className="data-stack">
      <section className="panel-section">
        <div className="section-header">
          <h2>Dataeditori</h2>
          <p>Muokkaa arvoja, lisää omia sarakkeita (esim. kävijämäärä, liikevaihto) tai uusia kohteita.</p>
        </div>

        <div className="two-col-row">
          <button
            id="create-blank-points-btn"
            type="button"
            className="btn-secondary"
            onClick={() => handleCreateBlankLayer('points')}
          >
            <MapPin size={13} /> &nbsp;+ Pistekerros
          </button>
          <button
            id="create-blank-arcs-btn"
            type="button"
            className="btn-secondary"
            onClick={() => handleCreateBlankLayer('arcs')}
          >
            <Route size={13} /> &nbsp;+ Reittikerros
          </button>
        </div>

        {editableLayers.length > 0 ? (
          <label className="field-label">
            Muokattava kerros
            <select
              id="data-editor-layer-select"
              value={selectedLayerId}
              onChange={(e) => setSelectedLayerId(e.target.value)}
            >
              {editableLayers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.type})
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="muted-note">
            Kartalla ei ole vielä muokattavia datakerroksia. Luo yllä tyhjä piste- tai reittikerros tai tuo dataa
            Datalähteet-välilehdeltä.
          </div>
        )}
      </section>

      {activeLayer && (
        <>
          {/* Metric selector + Add custom column (for points & choropleth) */}
          {(activeLayer.type === 'points' || activeLayer.type === 'choropleth') && (
            <section className="panel-section">
              <label className="field-label">
                {activeLayer.type === 'points' ? 'Pallon kokoa ohjaava sarake' : 'Väriä ohjaava sarake'}
                <select
                  id="data-editor-metric-select"
                  value={
                    activeLayer.type === 'points'
                      ? activeLayer.sizeField || 'value'
                      : activeLayer.valueField || 'value'
                  }
                  onChange={(e) =>
                    activeLayer.type === 'points'
                      ? onUpdateLayer(activeLayer.id, { sizeField: e.target.value, sizeMode: 'proportional' })
                      : onUpdateLayer(activeLayer.id, { valueField: e.target.value })
                  }
                >
                  {(activeLayer.type === 'points'
                    ? listPointMetricFields(activeLayer)
                    : listChoroplethMetricFields(activeLayer)
                  ).map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <form className="search-row" onSubmit={handleAddCustomColumn}>
                <input
                  id="new-column-input"
                  type="text"
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder="Uusi sarake, esim. Kävijämäärä…"
                />
                <button id="add-column-btn" type="submit" className="btn-secondary" title="Lisää uusi sarake">
                  <Plus size={14} />
                </button>
              </form>

              <button
                type="button"
                className="btn-ghost full-width"
                onClick={() => setShowPaste((v) => !v)}
              >
                <ClipboardPaste size={13} /> {showPaste ? 'Sulje liittäminen' : 'Liitä sarakkeen arvot Excelistä / CSV:stä'}
              </button>

              {showPaste && (
                <div className="paste-box">
                  <textarea
                    rows={4}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={'Liitä rivejä muodossa Nimi;Arvo (tai kopioi suoraan Excelistä):\nLevi;420000\nRuka;390000'}
                  />
                  <button type="button" className="btn-primary full-width" onClick={handleApplyPaste}>
                    Päivitä sarakkeen arvot
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Quick Add Row by Place Name (Points or Arcs) */}
          {activeLayer.type === 'points' && (
            <section className="panel-section">
              <div className="section-header">
                <h2>Lisää uusi piste</h2>
              </div>
              <form className="add-row-form" onSubmit={handleAddPointByPlace}>
                <input
                  id="new-point-name-input"
                  type="text"
                  value={newPointName}
                  onChange={(e) => setNewPointName(e.target.value)}
                  placeholder="Paikan nimi (esim. Kuusamo)"
                />
                <input
                  type="text"
                  className="num-input"
                  value={newPointValue}
                  onChange={(e) => setNewPointValue(e.target.value)}
                  placeholder="Arvo"
                />
                <button type="submit" className="btn-primary" disabled={addingRow}>
                  {addingRow ? '…' : '+'}
                </button>
              </form>
            </section>
          )}

          {activeLayer.type === 'arcs' && (
            <section className="panel-section">
              <div className="section-header">
                <h2>Lisää uusi reitti</h2>
              </div>
              <form className="arc-add-form" onSubmit={handleAddArcByPlaces}>
                <div className="two-col-row">
                  <input
                    id="new-arc-from-input"
                    type="text"
                    value={newArcFrom}
                    onChange={(e) => setNewArcFrom(e.target.value)}
                    placeholder="Lähtö (esim. Rooma)"
                  />
                  <input
                    id="new-arc-to-input"
                    type="text"
                    value={newArcTo}
                    onChange={(e) => setNewArcTo(e.target.value)}
                    placeholder="Kohde (esim. Kittilä)"
                  />
                </div>
                <div className="search-row">
                  <input
                    type="text"
                    value={newArcVal}
                    onChange={(e) => setNewArcVal(e.target.value)}
                    placeholder="Määrä / arvo"
                  />
                  <button type="submit" className="btn-primary" disabled={addingRow}>
                    {addingRow ? 'Haetaan…' : '+ Lisää reitti'}
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* Inline Editable Table */}
          <section className="panel-section">
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Suodata rivejä nimellä…"
            />

            <div className="data-table-wrap">
              {activeLayer.type === 'points' && (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nimi</th>
                      <th className="num-col">{activeLayer.sizeField || 'Arvo'}</th>
                      <th title="Näytä nimi kartalla">Txt</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {(activeLayer.points ?? [])
                      .map((pt, origIdx) => ({ pt, origIdx }))
                      .filter(({ pt }) => !q || pt.name.toLowerCase().includes(q))
                      .slice(0, 60)
                      .map(({ pt, origIdx }) => {
                        const sf = activeLayer.sizeField || 'value';
                        const val = getPointMetricValue(pt, sf);
                        return (
                          <tr key={origIdx}>
                            <td>
                              <input
                                type="text"
                                className="cell-input"
                                value={pt.name}
                                onChange={(e) => updatePointField(origIdx, 'name', e.target.value)}
                              />
                            </td>
                            <td className="num-col">
                              <input
                                type="text"
                                className="cell-input num"
                                value={String(val)}
                                onChange={(e) => updatePointField(origIdx, sf, e.target.value)}
                              />
                            </td>
                            <td className="center-col">
                              <input
                                type="checkbox"
                                checked={pt.showLabel !== false}
                                onChange={() => togglePointLabel(origIdx)}
                              />
                            </td>
                            <td className="center-col">
                              <button
                                type="button"
                                className="icon-btn danger"
                                title="Poista rivi"
                                onClick={() => deletePoint(origIdx)}
                              >
                                <Trash2 size={12} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              )}

              {activeLayer.type === 'arcs' && (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Lähtö → Kohde</th>
                      <th className="num-col">Määrä</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {(activeLayer.arcs ?? [])
                      .map((arc, origIdx) => ({ arc, origIdx }))
                      .filter(
                        ({ arc }) =>
                          !q ||
                          arc.fromName.toLowerCase().includes(q) ||
                          arc.toName.toLowerCase().includes(q)
                      )
                      .slice(0, 60)
                      .map(({ arc, origIdx }) => (
                        <tr key={origIdx}>
                          <td>
                            <div className="arc-cell-pair">
                              <input
                                type="text"
                                className="cell-input"
                                value={arc.fromName}
                                onChange={(e) => updateArcField(origIdx, 'fromName', e.target.value)}
                              />
                              <span className="arc-arrow-sep">→</span>
                              <input
                                type="text"
                                className="cell-input"
                                value={arc.toName}
                                onChange={(e) => updateArcField(origIdx, 'toName', e.target.value)}
                              />
                            </div>
                          </td>
                          <td className="num-col">
                            <input
                              type="text"
                              className="cell-input num"
                              value={String(arc.value)}
                              onChange={(e) => updateArcField(origIdx, 'value', e.target.value)}
                            />
                          </td>
                          <td className="center-col">
                            <button
                              type="button"
                              className="icon-btn danger"
                              title="Poista reitti"
                              onClick={() => deleteArc(origIdx)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}

              {activeLayer.type === 'choropleth' && (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Alue</th>
                      <th className="num-col">{activeLayer.valueField || 'Arvo'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(activeLayer.records ?? [])
                      .map((rec, origIdx) => ({ rec, origIdx }))
                      .filter(
                        ({ rec }) =>
                          !q ||
                          rec.name.toLowerCase().includes(q) ||
                          rec.code.toLowerCase().includes(q)
                      )
                      .slice(0, 60)
                      .map(({ rec, origIdx }) => {
                        const vf = activeLayer.valueField || 'value';
                        const val = getRecordMetricValue(rec, vf);
                        return (
                          <tr key={rec.code}>
                            <td className="region-cell">{rec.name}</td>
                            <td className="num-col">
                              <input
                                type="text"
                                className="cell-input num"
                                value={String(val)}
                                onChange={(e) => updateChoroplethField(origIdx, vf, e.target.value)}
                              />
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
