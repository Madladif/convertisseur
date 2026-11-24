// ICO : écriture d'une icône à une taille (PNG intégré) et lecture de la plus grande image PNG d'une icône.

/** Icône d'une seule taille (256 px maximum) contenant un PNG. */
export function encodeIco(png: Buffer, width: number, height: number): Buffer {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.writeUInt8(width >= 256 ? 0 : width, 6);
  head.writeUInt8(height >= 256 ? 0 : height, 7);
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

/** Image PNG la plus grande d'un fichier ICO. Les icônes en BMP intégré (anciennes) ne sont pas lues. */
export function extractIcoPng(buf: Buffer): Buffer {
  if (buf.length < 22 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) throw new Error('Fichier ICO invalide.');
  const count = buf.readUInt16LE(4);
  let best: Buffer | null = null;
  let bestSize = -1;
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    if (at + 16 > buf.length) break;
    const size = buf.readUInt32LE(at + 8);
    const offset = buf.readUInt32LE(at + 12);
    const w = buf[at] || 256;
    if (offset + size > buf.length) continue;
    const data = buf.subarray(offset, offset + size);
    if (data.subarray(0, 4).equals(PNG_SIGNATURE) && w > bestSize) { best = data; bestSize = w; }
  }
  if (!best) throw new Error('Cette icône n\'est pas au format PNG intégré : non prise en charge.');
  return best;
}
