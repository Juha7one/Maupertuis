import { jsPDF } from 'jspdf';
import 'svg2pdf.js';
import type { MapProject } from './types';

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[äå]/g, 'a')
      .replace(/ö/g, 'o')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'maupertuis-kartta'
  );
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function cloneCleanSvg(svgEl: SVGSVGElement): SVGSVGElement {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  const vb = clone.getAttribute('viewBox')?.split(' ').map(Number);
  if (vb && vb.length === 4) {
    clone.setAttribute('width', String(vb[2]));
    clone.setAttribute('height', String(vb[3]));
  }
  return clone;
}

export function exportMapAsSvg(svgEl: SVGSVGElement, title: string) {
  const clone = cloneCleanSvg(svgEl);
  const serializer = new XMLSerializer();
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' + serializer.serializeToString(clone);
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, `${slugify(title)}.svg`);
}

export async function exportMapAsPng(svgEl: SVGSVGElement, title: string, scale = 2): Promise<void> {
  const clone = cloneCleanSvg(svgEl);
  const width = Number(clone.getAttribute('width')) || 1200;
  const height = Number(clone.getAttribute('height')) || 675;

  const serializer = new XMLSerializer();
  const svgStr = serializer.serializeToString(clone);
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = (e) => reject(e);
      img.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context ei käytettävissä');
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG-luonti epäonnistui'))), 'image/png');
    });
    triggerDownload(pngBlob, `${slugify(title)}@${scale}x.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportMapAsPdf(svgEl: SVGSVGElement, title: string): Promise<void> {
  const clone = cloneCleanSvg(svgEl);
  const width = Number(clone.getAttribute('width')) || 1200;
  const height = Number(clone.getAttribute('height')) || 675;
  const orientation = width >= height ? 'landscape' : 'portrait';

  const pdf = new jsPDF({
    orientation,
    unit: 'pt',
    format: [width, height],
  });

  await (pdf as any).svg(clone, {
    x: 0,
    y: 0,
    width,
    height,
  });

  pdf.save(`${slugify(title)}.pdf`);
}

export function exportProjectJson(project: MapProject) {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerDownload(blob, `${slugify(project.title)}.maupertuis.json`);
}
