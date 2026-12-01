// Image vers PDF : une page A4 (paysage si l'image est plus large que haute), image centrée et ajustée aux marges.
// L'image est gardée sans perte : JPG copié tel quel, les autres formats en pixels compressés sans perte (Flate).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { open } from './images';

const A4_SHORT = 595.28; // 210 mm en points PDF
const A4_LONG = 841.89; // 297 mm
const MM = 72 / 25.4;

export interface PageLayout {
  /** Taille de la page, en points. */
  pageW: number;
  pageH: number;
  /** Position (coin bas gauche) et taille de l'image sur la page. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Page A4 orientée selon l'image, image ajustée dans les marges et centrée. */
export function pageLayout(imgW: number, imgH: number, marginMm: number): PageLayout {
  const landscape = imgW > imgH;
  const pageW = landscape ? A4_LONG : A4_SHORT;
  const pageH = landscape ? A4_SHORT : A4_LONG;
  const m = (Number.isFinite(marginMm) ? Math.min(Math.max(marginMm, 0), 60) : 20) * MM;
  const scale = Math.min((pageW - 2 * m) / imgW, (pageH - 2 * m) / imgH);
  const w = imgW * scale, h = imgH * scale;
  return { pageW, pageH, x: (pageW - w) / 2, y: (pageH - h) / 2, w, h };
}

interface PdfImage {
  width: number;
  height: number;
  /** Couleurs : RGB ou niveaux de gris. */
  gray: boolean;
  filter: 'DCTDecode' | 'FlateDecode';
  data: Buffer;
  /** Transparence (niveaux de gris compressés Flate), absente si l'image est opaque. */
  alpha?: Buffer;
}

/** Prépare l'image pour le PDF : JPG ordinaire copié tel quel, sinon pixels décodés. */
async function loadImage(file: string): Promise<PdfImage> {
  const meta = await open(file).metadata();
  if (!meta.width || !meta.height) throw new Error('Image illisible.');
  const plainJpeg = meta.format === 'jpeg' && (meta.orientation ?? 1) === 1
    && ((meta.space === 'srgb' && meta.channels === 3) || (meta.space === 'b-w' && meta.channels === 1));
  if (plainJpeg) {
    return { width: meta.width, height: meta.height, gray: meta.channels === 1, filter: 'DCTDecode', data: fs.readFileSync(file) };
  }
  // rotate() : redresse selon l'orientation EXIF de l'appareil photo.
  const { data, info } = await open(file).rotate().toColourspace('srgb').ensureAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  const rgb = Buffer.alloc(n * 3);
  const alpha = Buffer.alloc(n);
  let opaque = true;
  for (let i = 0; i < n; i++) {
    rgb[i * 3] = data[i * 4];
    rgb[i * 3 + 1] = data[i * 4 + 1];
    rgb[i * 3 + 2] = data[i * 4 + 2];
    alpha[i] = data[i * 4 + 3];
    if (alpha[i] !== 255) opaque = false;
  }
  return {
    width: info.width, height: info.height, gray: false, filter: 'FlateDecode',
    data: zlib.deflateSync(rgb), alpha: opaque ? undefined : zlib.deflateSync(alpha),
  };
}

/** Assemble un PDF d'une page avec une image (objets numérotés, table xref). */
function buildPdf(img: PdfImage, layout: PageLayout): Buffer {
  const f = (v: number) => (Math.round(v * 100) / 100).toString();
  const content = Buffer.from(`q ${f(layout.w)} 0 0 ${f(layout.h)} ${f(layout.x)} ${f(layout.y)} cm /Im0 Do Q\n`, 'latin1');
  const imageDict = (o: { cs: string; filter: string; length: number; smask?: number }) =>
    `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /${o.cs} /BitsPerComponent 8`
    + ` /Filter /${o.filter} /Length ${o.length}${o.smask ? ` /SMask ${o.smask} 0 R` : ''} >>`;
  const objects: (string | [string, Buffer])[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(layout.pageW)} ${f(layout.pageH)}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`,
    [`<< /Length ${content.length} >>`, content],
    [imageDict({ cs: img.gray ? 'DeviceGray' : 'DeviceRGB', filter: img.filter, length: img.data.length, smask: img.alpha ? 6 : undefined }), img.data],
  ];
  if (img.alpha) objects.push([imageDict({ cs: 'DeviceGray', filter: 'FlateDecode', length: img.alpha.length }), img.alpha]);

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let size = parts[0].length;
  const offsets: number[] = [];
  const push = (b: Buffer) => { parts.push(b); size += b.length; };
  objects.forEach((o, i) => {
    offsets.push(size);
    if (typeof o === 'string') push(Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1'));
    else {
      push(Buffer.from(`${i + 1} 0 obj\n${o[0]}\nstream\n`, 'latin1'));
      push(o[1]);
      push(Buffer.from('\nendstream\nendobj\n', 'latin1'));
    }
  });
  const xref = size;
  const rows = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}

/** Convertit une image (tout format d'entrée pris en charge) en PDF A4 d'une page. */
export async function imageToPdf(file: string, marginMm: number): Promise<Buffer> {
  const img = await loadImage(file);
  return buildPdf(img, pageLayout(img.width, img.height, marginMm));
}
