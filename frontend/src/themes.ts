import {
  interpolateBlues,
  interpolateBrBG,
  interpolateGreens,
  interpolateOranges,
  interpolateViridis,
  interpolateYlOrBr,
} from 'd3-scale-chromatic';
import type { AspectRatioId, PaletteId, ThemeId } from './types';

export interface MapTheme {
  id: ThemeId;
  name: string;
  description: string;
  canvasBg: string;
  oceanBg: string;
  landFill: string;
  landStroke: string;
  graticuleStroke: string;
  titleColor: string;
  subtitleColor: string;
  metaColor: string;
  labelColor: string;
  labelHalo: string;
  legendBg: string;
  legendBorder: string;
  accent: string;
}

export const MAP_THEMES: Record<ThemeId, MapTheme> = {
  'nordic-editorial': {
    id: 'nordic-editorial',
    name: 'Pohjoismainen toimitus',
    description: 'Lämmin sanomalehtipaperi ja syvä liuskekivimuste',
    canvasBg: '#FBF9F4',
    oceanBg: '#EDF2F4',
    landFill: '#E6E1D6',
    landStroke: '#FFFFFF',
    graticuleStroke: '#D5DEE2',
    titleColor: '#16202A',
    subtitleColor: '#4A5563',
    metaColor: '#6C757D',
    labelColor: '#1A242E',
    labelHalo: '#FBF9F4',
    legendBg: 'rgba(251, 249, 244, 0.92)',
    legendBorder: '#DED8CC',
    accent: '#1B5E72',
  },
  'scandi-minimal': {
    id: 'scandi-minimal',
    name: 'Skandinaavinen minimalisti',
    description: 'Puhdas valkoinen ja viileän neutraali pohja',
    canvasBg: '#FFFFFF',
    oceanBg: '#F4F7F9',
    landFill: '#E7ECF0',
    landStroke: '#FFFFFF',
    graticuleStroke: '#DFE6EC',
    titleColor: '#111820',
    subtitleColor: '#4F5D6B',
    metaColor: '#768492',
    labelColor: '#15202B',
    labelHalo: '#FFFFFF',
    legendBg: 'rgba(255, 255, 255, 0.94)',
    legendBorder: '#DCE3E8',
    accent: '#175B82',
  },
  'midnight-slate': {
    id: 'midnight-slate',
    name: 'Tumma esitys',
    description: 'Syvä merensävyinen liuskekivi esityskäyttöön',
    canvasBg: '#121921',
    oceanBg: '#0E141B',
    landFill: '#212E3B',
    landStroke: '#334657',
    graticuleStroke: '#1B2834',
    titleColor: '#F3F5F7',
    subtitleColor: '#B5C2CE',
    metaColor: '#7E8E9E',
    labelColor: '#EEF2F6',
    labelHalo: '#121921',
    legendBg: 'rgba(18, 25, 33, 0.90)',
    legendBorder: '#2C3D4D',
    accent: '#E09F3E',
  },
  'print-mono': {
    id: 'print-mono',
    name: 'Painokelpoinen MV',
    description: 'Korkea kontrasti raportteihin ja PDF-tulosteisiin',
    canvasBg: '#FFFFFF',
    oceanBg: '#F7F7F7',
    landFill: '#E8E8E8',
    landStroke: '#FFFFFF',
    graticuleStroke: '#DCDCDC',
    titleColor: '#0A0A0A',
    subtitleColor: '#3E3E3E',
    metaColor: '#666666',
    labelColor: '#111111',
    labelHalo: '#FFFFFF',
    legendBg: 'rgba(255, 255, 255, 0.95)',
    legendBorder: '#CCCCCC',
    accent: '#1A1A1A',
  },
};

export const ASPECT_RATIOS: Record<AspectRatioId, { width: number; height: number; label: string }> = {
  '16:9': { width: 1200, height: 675, label: '16:9 Esitys' },
  '4:3': { width: 1120, height: 840, label: '4:3 Artikkeli' },
  '4:5': { width: 880, height: 1100, label: '4:5 Pysty / Some' },
  '1:1': { width: 960, height: 960, label: '1:1 Neliö' },
};

export const PALETTES: Record<
  PaletteId,
  { name: string; diverging: boolean; interpolator: (t: number) => string; swatches: string[] }
> = {
  greens: {
    name: 'Metsänvihreä',
    diverging: false,
    interpolator: (t) => interpolateGreens(0.14 + t * 0.8),
    swatches: ['#d7f0d1', '#95d494', '#46ab5e', '#147737', '#054c20'],
  },
  blues: {
    name: 'Pohjoisen sininen',
    diverging: false,
    interpolator: (t) => interpolateBlues(0.14 + t * 0.8),
    swatches: ['#d3e6f5', '#8fc0e0', '#4893c7', '#1962a8', '#083a78'],
  },
  terracotta: {
    name: 'Terrakotta',
    diverging: false,
    interpolator: (t) => interpolateOranges(0.14 + t * 0.8),
    swatches: ['#fee0c2', '#fdb374', '#f17629', '#c4460a', '#852904'],
  },
  'warm-amber': {
    name: 'Lämmin meripihka',
    diverging: false,
    interpolator: (t) => interpolateYlOrBr(0.12 + t * 0.8),
    swatches: ['#fef0b8', '#fec85d', '#ec8521', '#b64607', '#712604'],
  },
  'diverging-brown-teal': {
    name: 'Kauppatase (petroli ↔ kulta)',
    diverging: true,
    interpolator: (t) => interpolateBrBG(1 - (0.12 + t * 0.76)),
    swatches: ['#1d7874', '#7cc7be', '#ece8df', '#dfb164', '#9e6216'],
  },
  viridis: {
    name: 'Viridis (värisokeusystävällinen)',
    diverging: false,
    interpolator: (t) => interpolateViridis(0.1 + t * 0.85),
    swatches: ['#3b2a78', '#2c728e', '#28ae80', '#95d840', '#f6e620'],
  },
};

export function formatFinnishNumber(val: number): string {
  if (!Number.isFinite(val)) return '–';
  if (Math.abs(val) >= 1000) {
    return Math.round(val).toLocaleString('fi-FI');
  }
  return Number(val.toFixed(1)).toLocaleString('fi-FI');
}
