// Conversion d'images (sharp) : PNG, JPG, WebP, AVIF, GIF, TIFF, BMP, ICO ; SVG en entrée seulement.
import fs from 'node:fs';
import sharp from 'sharp';
import type { ImageFormat } from '../../shared/formats';
import { extOf } from '../../shared/formats';
import type { ResizeOptions } from '../../shared/types';
import { decodeBmp, encodeBmp } from './bmp';
import { encodeIco, extractIcoPng } from './ico';

/** Ouvre l'image source, quel que soit son format. */
export function open(file: string): sharp.Sharp {
  const ext = extOf(file);
  if (ext === 'bmp') {
    const raw = decodeBmp(fs.readFileSync(file));
    return sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 4 } });
  }
  if (ext === 'ico') return sharp(extractIcoPng(fs.readFileSync(file)));
  if (ext === 'svg') return sharp(file); // taille du SVG en pixels (1 pour 1) ; agrandir avec le redimensionnement
  return sharp(file);
}

/** Taille d'arrivée selon l'option de redimensionnement ; null si l'image reste telle quelle. */
export function targetSize(w: number, h: number, r: ResizeOptions): { width: number; height: number; fit: 'inside' | 'fill' } | null {
  if (r.mode === 'percent') {
    const p = r.percent ?? 100;
    if (!(p > 0) || p === 100) return null;
    return { width: Math.max(1, Math.round((w * p) / 100)), height: Math.max(1, Math.round((h * p) / 100)), fit: 'fill' };
  }
  if (r.mode === 'px') {
    const tw = Math.round(r.width ?? 0);
    const th = Math.round(r.height ?? 0);
    if (tw <= 0 && th <= 0) return null;
    if (r.lock) {
      // Une seule dimension donnée : l'autre suit le ratio. Les deux : l'image tient dans le cadre.
      const scale = tw > 0 && th > 0 ? Math.min(tw / w, th / h) : tw > 0 ? tw / w : th / h;
      return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), fit: 'inside' };
    }
    return { width: tw > 0 ? tw : w, height: th > 0 ? th : h, fit: 'fill' };
  }
  return null;
}

export async function convertImage(file: string, target: ImageFormat, resize: ResizeOptions): Promise<Buffer> {
  let img = open(file);
  const meta = await img.metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!w || !h) throw new Error('Image illisible.');
  let size = targetSize(w, h, resize);

  // ICO : 256 px au maximum.
  if (target === 'ico') {
    const cw = size?.width ?? w;
    const ch = size?.height ?? h;
    if (Math.max(cw, ch) > 256) {
      const s = 256 / Math.max(cw, ch);
      size = { width: Math.max(1, Math.round(cw * s)), height: Math.max(1, Math.round(ch * s)), fit: 'fill' };
    }
  }
  if (size) img = img.resize(size.width, size.height, { fit: 'fill' });
  const outW = size?.width ?? w;
  const outH = size?.height ?? h;

  switch (target) {
    case 'png': return img.png().toBuffer();
    case 'jpg': return img.flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
    case 'webp': return img.webp({ quality: 90 }).toBuffer();
    case 'avif': return img.avif({ quality: 60 }).toBuffer();
    case 'gif': return img.gif().toBuffer();
    case 'tiff': return img.tiff({ compression: 'lzw' }).toBuffer();
    case 'bmp': {
      const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return encodeBmp({ width: info.width, height: info.height, data });
    }
    case 'ico': return encodeIco(await img.png().toBuffer(), outW, outH);
  }
}
