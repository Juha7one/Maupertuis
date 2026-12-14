import {
  interpolateBlues,
  interpolateBrBG,
  interpolateGreens,
  interpolateGreys,
  interpolateOranges,
  interpolateRdBu,
  interpolateViridis,
  interpolateYlOrBr,
} from 'd3-scale-chromatic';
import type { AspectRatioId, CustomThemeColors, MapLayer, PaletteId, ThemeId } from './types';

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
  layerSeries: string[];
  defaultPalette: PaletteId;
  divergingPalette: PaletteId;
  isDark?: boolean;
}

export const MAP_THEMES: Record<ThemeId, MapTheme> = {
  'nordic-editorial': {
    id: 'nordic-editorial',
    name: 'Pohjoismainen toimitus',
    description: 'Lämmin sanomalehtipaperi, vuonopetroli ja terrakotta',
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
    legendBg: 'rgba(251, 249, 244, 0.93)',
    legendBorder: '#DED8CC',
    accent: '#185A70',
    layerSeries: ['#185A70', '#C45A32', '#C47D1A', '#2E7D5B', '#263238'],
    defaultPalette: 'blues',
    divergingPalette: 'diverging-brown-teal',
  },
  'scandi-minimal': {
    id: 'scandi-minimal',
    name: 'Skandinaavinen minimalisti',
    description: 'Puhdas valkoinen ja viileän kirkas pohjoinen sininen',
    canvasBg: '#FFFFFF',
    oceanBg: '#F3F7FA',
    landFill: '#E6ECF1',
    landStroke: '#FFFFFF',
    graticuleStroke: '#DCE5EC',
    titleColor: '#101820',
    subtitleColor: '#4F5D6B',
    metaColor: '#768492',
    labelColor: '#14202B',
    labelHalo: '#FFFFFF',
    legendBg: 'rgba(255, 255, 255, 0.94)',
    legendBorder: '#DCE3E8',
    accent: '#1B5E8A',
    layerSeries: ['#1B5E8A', '#D07A1C', '#2A8C82', '#C24A38', '#334155'],
    defaultPalette: 'blues',
    divergingPalette: 'diverging-red-blue',
  },
  'nordic-forest': {
    id: 'nordic-forest',
    name: 'Metsä & Kanto',
    description: 'Koivupaperi, havunvihreä ja lämmin okran sävy',
    canvasBg: '#F6F8F3',
    oceanBg: '#E6EFEF',
    landFill: '#DCE4D7',
    landStroke: '#F9FBF8',
    graticuleStroke: '#CFDCD6',
    titleColor: '#17261C',
    subtitleColor: '#44574A',
    metaColor: '#687A6D',
    labelColor: '#17261C',
    labelHalo: '#F6F8F3',
    legendBg: 'rgba(246, 248, 243, 0.93)',
    legendBorder: '#D2DCCE',
    accent: '#1F6344',
    layerSeries: ['#1F6344', '#B86B23', '#2B7A78', '#8C4A27', '#2F3E35'],
    defaultPalette: 'greens',
    divergingPalette: 'diverging-brown-teal',
  },
  'warm-terracotta': {
    id: 'warm-terracotta',
    name: 'Terrakotta & Hiekka',
    description: 'Lämmin pergamentti, poltettu savi ja oliivinvihreä',
    canvasBg: '#FAF5ED',
    oceanBg: '#F1E9DF',
    landFill: '#E6D9C7',
    landStroke: '#FCF9F4',
    graticuleStroke: '#DECFC0',
    titleColor: '#241914',
    subtitleColor: '#5B4940',
    metaColor: '#806E63',
    labelColor: '#241914',
    labelHalo: '#FAF5ED',
    legendBg: 'rgba(250, 245, 237, 0.93)',
    legendBorder: '#DFD1BE',
    accent: '#B54825',
    layerSeries: ['#B54825', '#3B6E6C', '#C4831D', '#526B46', '#3A2C27'],
    defaultPalette: 'terracotta',
    divergingPalette: 'diverging-brown-teal',
  },
  'midnight-slate': {
    id: 'midnight-slate',
    name: 'Tumma esitys',
    description: 'Syvä merensävyinen liuskekivi ja lämmin kulta',
    canvasBg: '#121921',
    oceanBg: '#0D131A',
    landFill: '#212E3B',
    landStroke: '#334657',
    graticuleStroke: '#1B2834',
    titleColor: '#F3F5F7',
    subtitleColor: '#B5C2CE',
    metaColor: '#7E8E9E',
    labelColor: '#EEF2F6',
    labelHalo: '#121921',
    legendBg: 'rgba(18, 25, 33, 0.91)',
    legendBorder: '#2C3D4D',
    accent: '#E09F3E',
    layerSeries: ['#E09F3E', '#58B4C4', '#E07A5F', '#81B29A', '#CBD5E1'],
    defaultPalette: 'warm-amber',
    divergingPalette: 'diverging-brown-teal',
    isDark: true,
  },
  'print-mono': {
    id: 'print-mono',
    name: 'Painokelpoinen MV',
    description: 'Korkea kontrasti raportteihin ja PDF-tulosteisiin',
    canvasBg: '#FFFFFF',
    oceanBg: '#F6F6F6',
    landFill: '#E7E7E7',
    landStroke: '#FFFFFF',
    graticuleStroke: '#DADADA',
    titleColor: '#0A0A0A',
    subtitleColor: '#3E3E3E',
    metaColor: '#666666',
    labelColor: '#111111',
    labelHalo: '#FFFFFF',
    legendBg: 'rgba(255, 255, 255, 0.95)',
    legendBorder: '#CCCCCC',
    accent: '#1A1A1A',
    layerSeries: ['#1A1A1A', '#595959', '#383838', '#787878', '#111111'],
    defaultPalette: 'greys',
    divergingPalette: 'greys',
  },
};

export const QUICK_SWATCHES = [
  '#185A70',
  '#C45A32',
  '#1F6344',
  '#C47D1A',
  '#1E6F8C',
  '#B83B3B',
  '#263238',
  '#E09F3E',
];

export function resolveTheme(themeId: ThemeId, custom?: CustomThemeColors): MapTheme {
  const base = MAP_THEMES[themeId] || MAP_THEMES['nordic-editorial'];
  if (!custom) return base;
  return {
    ...base,
    canvasBg: custom.canvasBg || base.canvasBg,
    oceanBg: custom.oceanBg || base.oceanBg,
    landFill: custom.landFill || base.landFill,
    landStroke: custom.landStroke || base.landStroke,
    titleColor: custom.titleColor || base.titleColor,
    labelColor: custom.titleColor || base.labelColor,
    labelHalo: custom.canvasBg || base.labelHalo,
    accent: custom.accent || base.accent,
  };
}

export function harmonizeLayersWithTheme(layers: MapLayer[], themeId: ThemeId): MapLayer[] {
  const theme = MAP_THEMES[themeId] || MAP_THEMES['nordic-editorial'];
  let nonChoroIdx = 0;
  return layers.map((layer) => {
    if (layer.type === 'choropleth') {
      const isDiv =
        layer.palette === 'diverging-brown-teal' ||
        layer.palette === 'diverging-red-blue' ||
        (layer.records ?? []).some((r) => r.value < 0);
      return {
        ...layer,
        palette: isDiv ? theme.divergingPalette : theme.defaultPalette,
      };
    }
    const nextColor = theme.layerSeries[nonChoroIdx % theme.layerSeries.length];
    nonChoroIdx += 1;
    return {
      ...layer,
      color: nextColor,
      secondaryColor: layer.secondaryColor ? theme.layerSeries[(nonChoroIdx + 1) % theme.layerSeries.length] : undefined,
    };
  });
}

export const ASPECT_RATIOS: Record<AspectRatioId, { width: number; height: number; label: string }> = {
  '16:9': { width: 1200, height: 675, label: '16:9 Esitys' },
  '4:3': { width: 1120, height: 840, label: '4:3 Artikkeli' },
  '4:5': { width: 880, height: 1100, label: '4:5 Pysty / Some' },
  '1:1': { width: 960, height: 960, label: '1:1 Neliö' },
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [30, 111, 140];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function makeCustomInterpolator(minHex: string, maxHex: string) {
  const [r1, g1, b1] = hexToRgb(minHex);
  const [r2, g2, b2] = hexToRgb(maxHex);
  const interp = (t: number) => {
    const k = Math.max(0, Math.min(1, t));
    const r = Math.round(r1 + (r2 - r1) * k);
    const g = Math.round(g1 + (g2 - g1) * k);
    const b = Math.round(b1 + (b2 - b1) * k);
    return `rgb(${r}, ${g}, ${b})`;
  };
  return {
    name: 'Oma liukuväri',
    diverging: false,
    interpolator: interp,
    swatches: [0, 0.25, 0.5, 0.75, 1].map(interp),
  };
}

export const PALETTES: Record<
  Exclude<PaletteId, 'custom'>,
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
  'diverging-red-blue': {
    name: 'Vastakkainasettelu (pun. ↔ sin.)',
    diverging: true,
    interpolator: (t) => interpolateRdBu(0.1 + t * 0.8),
    swatches: ['#b2182b', '#ef8a62', '#f7f7f7', '#67a9cf', '#2166ac'],
  },
  viridis: {
    name: 'Viridis (värisokeusystävällinen)',
    diverging: false,
    interpolator: (t) => interpolateViridis(0.1 + t * 0.85),
    swatches: ['#3b2a78', '#2c728e', '#28ae80', '#95d840', '#f6e620'],
  },
  greys: {
    name: 'Harmaasävy (MV-paino)',
    diverging: false,
    interpolator: (t) => interpolateGreys(0.15 + t * 0.78),
    swatches: ['#e5e5e5', '#bdbdbd', '#8a8a8a', '#525252', '#1c1c1c'],
  },
};

export function formatFinnishNumber(val: number): string {
  if (!Number.isFinite(val)) return '–';
  if (Math.abs(val) >= 1000) {
    return Math.round(val).toLocaleString('fi-FI');
  }
  return Number(val.toFixed(1)).toLocaleString('fi-FI');
}
