import type { ChoroplethRecord, MapLayer, MapPoint } from './types';

export interface MetricFieldOption {
  key: string;
  label: string;
  unit?: string;
}

export function getPointMetricValue(pt: MapPoint, field = 'value'): number {
  if (field === 'value') return typeof pt.value === 'number' && Number.isFinite(pt.value) ? pt.value : 0;
  if (field === 'vertical') return typeof pt.vertical === 'number' && Number.isFinite(pt.vertical) ? pt.vertical : 0;
  if (field === 'lifts') return typeof pt.lifts === 'number' && Number.isFinite(pt.lifts) ? pt.lifts : 0;
  const custom = pt.metrics?.[field];
  return typeof custom === 'number' && Number.isFinite(custom) ? custom : 0;
}

export function listPointMetricFields(layer: MapLayer): MetricFieldOption[] {
  const pts = layer.points ?? [];
  const fields: MetricFieldOption[] = [
    {
      key: 'value',
      label: layer.unit ? `Pääarvo (${layer.unit})` : 'Pääarvo',
      unit: layer.unit,
    },
  ];
  if (pts.some((p) => typeof p.vertical === 'number')) {
    fields.push({ key: 'vertical', label: 'Korkeusero (m)', unit: 'm' });
  }
  if (pts.some((p) => typeof p.lifts === 'number')) {
    fields.push({ key: 'lifts', label: 'Hissien määrä', unit: 'hissiä' });
  }
  const customKeys = new Set<string>();
  for (const p of pts) {
    if (p.metrics) {
      for (const k of Object.keys(p.metrics)) {
        customKeys.add(k);
      }
    }
  }
  for (const k of customKeys) {
    fields.push({ key: k, label: k, unit: '' });
  }
  return fields;
}

export function getPointMetricUnit(layer: MapLayer, field = 'value'): string {
  if (field === 'vertical') return 'm';
  if (field === 'lifts') return 'hissiä';
  if (field === 'value') return layer.unit || '';
  const match = field.match(/\(([^)]+)\)\s*$/);
  return match ? match[1] : '';
}

export function getRecordMetricValue(rec: ChoroplethRecord, field = 'value'): number {
  if (field === 'value') return typeof rec.value === 'number' && Number.isFinite(rec.value) ? rec.value : 0;
  const custom = rec.metrics?.[field];
  return typeof custom === 'number' && Number.isFinite(custom) ? custom : 0;
}

export function listChoroplethMetricFields(layer: MapLayer): MetricFieldOption[] {
  const recs = layer.records ?? [];
  const fields: MetricFieldOption[] = [
    {
      key: 'value',
      label: layer.unit ? `Pääarvo (${layer.unit})` : 'Pääarvo',
      unit: layer.unit,
    },
  ];
  const customKeys = new Set<string>();
  for (const r of recs) {
    if (r.metrics) {
      for (const k of Object.keys(r.metrics)) {
        customKeys.add(k);
      }
    }
  }
  for (const k of customKeys) {
    fields.push({ key: k, label: k, unit: '' });
  }
  return fields;
}
