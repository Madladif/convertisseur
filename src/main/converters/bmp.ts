// BMP : lecture (sharp ne sait pas lire le BMP) et écriture (sharp ne sait pas l'écrire).
// Lecture : non compressé, 8, 24 ou 32 bits. Écriture : 32 bits avec transparence.

export interface RawImage {
  width: number;
  height: number;
  /** RGBA, 4 octets par pixel. */
  data: Buffer;
}

/** Décode un BMP non compressé en pixels RGBA. */
export function decodeBmp(buf: Buffer): RawImage {
  if (buf.length < 54 || buf.toString('latin1', 0, 2) !== 'BM') throw new Error('Fichier BMP invalide.');
  const dataOffset = buf.readUInt32LE(10);
  const headerSize = buf.readUInt32LE(14);
  if (headerSize < 40) throw new Error('Ce type de BMP (en-tête ancien) n\'est pas pris en charge.');
  const width = buf.readInt32LE(18);
  const rawHeight = buf.readInt32LE(22);
  const bpp = buf.readUInt16LE(28);
  const compression = buf.readUInt32LE(30);
  if (compression !== 0 && !(compression === 3 && bpp === 32)) throw new Error('BMP compressé non pris en charge.');
  if (![8, 24, 32].includes(bpp)) throw new Error(`BMP en ${bpp} bits non pris en charge (8, 24 et 32 bits seulement).`);
  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);
  if (width <= 0 || height <= 0) throw new Error('Dimensions de BMP invalides.');

  let palette: Buffer | null = null;
  if (bpp === 8) {
    const colors = buf.readUInt32LE(46) || 256;
    palette = buf.subarray(14 + headerSize, 14 + headerSize + colors * 4);
  }
  const rowSize = Math.floor((bpp * width + 31) / 32) * 4;
  if (dataOffset + rowSize * height > buf.length) throw new Error('BMP tronqué.');
  const out = Buffer.alloc(width * height * 4);
  let anyAlpha = false;
  for (let y = 0; y < height; y++) {
    const srcRow = dataOffset + (topDown ? y : height - 1 - y) * rowSize;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (bpp === 8) {
        const idx = buf[srcRow + x] * 4;
        out[o] = palette![idx + 2]; out[o + 1] = palette![idx + 1]; out[o + 2] = palette![idx]; out[o + 3] = 255;
      } else if (bpp === 24) {
        const s = srcRow + x * 3;
        out[o] = buf[s + 2]; out[o + 1] = buf[s + 1]; out[o + 2] = buf[s]; out[o + 3] = 255;
      } else {
        const s = srcRow + x * 4;
        out[o] = buf[s + 2]; out[o + 1] = buf[s + 1]; out[o + 2] = buf[s]; out[o + 3] = buf[s + 3];
        if (buf[s + 3] !== 0) anyAlpha = true;
      }
    }
  }
  // Beaucoup de BMP 32 bits n'utilisent pas le canal alpha (tout à 0) : on les rend opaques.
  if (bpp === 32 && !anyAlpha) for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return { width, height, data: out };
}

/** Encode des pixels RGBA en BMP 32 bits. */
export function encodeBmp(img: RawImage): Buffer {
  const { width, height, data } = img;
  const pixelBytes = width * height * 4;
  const head = Buffer.alloc(54);
  head.write('BM', 0, 'latin1');
  head.writeUInt32LE(54 + pixelBytes, 2);
  head.writeUInt32LE(54, 10);
  head.writeUInt32LE(40, 14);
  head.writeInt32LE(width, 18);
  head.writeInt32LE(height, 22); // positif : lignes de bas en haut
  head.writeUInt16LE(1, 26);
  head.writeUInt16LE(32, 28);
  head.writeUInt32LE(0, 30);
  head.writeUInt32LE(pixelBytes, 34);
  const body = Buffer.alloc(pixelBytes);
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4;
    for (let x = 0; x < width; x++) {
      const s = src + x * 4;
      const o = (y * width + x) * 4;
      body[o] = data[s + 2]; body[o + 1] = data[s + 1]; body[o + 2] = data[s]; body[o + 3] = data[s + 3];
    }
  }
  return Buffer.concat([head, body]);
}
