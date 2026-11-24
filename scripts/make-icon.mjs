// Fabrique l'icône de l'appli depuis icon.svg : build/icon.png (512) et build/icon.ico (16 à 256, PNG compressés).
// Lancement : npm run icon (Node seul, @resvg/resvg-js dessine le SVG avec transparence ; plus besoin d'Electron).
// Option : --root=<dossier> (par défaut : le dossier courant).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const root = path.resolve(process.argv.find((a) => a.startsWith('--root='))?.slice(7) ?? '.');
const svgPath = path.join(root, 'icon.svg');
if (!existsSync(svgPath)) throw new Error(`icon.svg introuvable dans ${root} : place le dessin de l'icône à la racine de l'app.`);
const source = readFileSync(svgPath, 'utf8');
if (!/viewBox="[-\d.]+ [-\d.]+ [\d.]+ [\d.]+"/.test(source)) throw new Error('icon.svg n\'a pas de viewBox (par exemple viewBox="0 0 512 512") : ajoute-le pour que le dessin soit centré.');
// Le SVG n'est pas forcément carré : on élargit son viewBox pour centrer le dessin dans un carré.
const svg = source.replace(/viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/, (_m, x, y, w, h) => {
  const side = Math.max(Number(w), Number(h));
  return `viewBox="${Number(x) - (side - Number(w)) / 2} ${Number(y) - (side - Number(h)) / 2} ${side} ${side}"`;
});

/** PNG carré de `size` pixels, SVG centré et ajusté. */
const render = (size) => new Resvg(svg, { fitTo: { mode: 'width', value: size }, background: 'rgba(0,0,0,0)' }).render().asPng();

mkdirSync(path.join(root, 'build'), { recursive: true });
writeFileSync(path.join(root, 'build', 'icon.png'), render(512));

// ICO : un en-tête, une entrée par taille, puis les PNG.
const sizes = [16, 32, 48, 64, 128, 256];
const pngs = sizes.map(render);
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const at = 6 + 16 * i;
  head.writeUInt8(s === 256 ? 0 : s, at); head.writeUInt8(s === 256 ? 0 : s, at + 1);
  head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(pngs[i].length, at + 8); head.writeUInt32LE(offset, at + 12);
  offset += pngs[i].length;
});
writeFileSync(path.join(root, 'build', 'icon.ico'), Buffer.concat([head, ...pngs]));
console.log('Icône créée :', pathToFileURL(path.join(root, 'build', 'icon.ico')).href);
