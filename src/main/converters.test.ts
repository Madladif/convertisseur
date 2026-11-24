// Tests des convertisseurs (sans Electron) : images, BMP, ICO, nom de sortie, PDF → texte, EPUB.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import JSZip from 'jszip';
import { decodeBmp, encodeBmp } from './converters/bmp';
import { encodeIco, extractIcoPng } from './converters/ico';
import { convertImage, targetSize } from './converters/images';
import { bodySize, groupLines, headingLevel, renderPages } from './converters/pdfToText';
import { mdToEpub } from './converters/mdToEpub';
import { writeUnique } from './jobs';
import { IMAGE_TARGETS, kindOf, targetsFor } from '../shared/formats';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'convertisseur-test-'));
const NO_RESIZE = { mode: 'none', lock: true } as const;

async function samplePng(dir: string, w = 40, h = 20): Promise<string> {
  const file = path.join(dir, 'sample.png');
  await sharp({ create: { width: w, height: h, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 1 } } }).png().toFile(file);
  return file;
}

test('formats : familles et conversions', () => {
  assert.equal(kindOf('a.JPG'), 'image');
  assert.equal(kindOf('a.svg'), 'image');
  assert.equal(kindOf('a.exe'), null);
  assert.deepEqual(targetsFor('md'), ['pdf', 'epub']);
  assert.ok(!IMAGE_TARGETS.includes('svg' as never));
});

test('redimensionnement : ratio verrouillé, pourcentage, libre', () => {
  assert.deepEqual(targetSize(400, 200, { mode: 'px', width: 100, height: 0, lock: true }), { width: 100, height: 50, fit: 'inside' });
  assert.deepEqual(targetSize(400, 200, { mode: 'px', width: 100, height: 100, lock: true }), { width: 100, height: 50, fit: 'inside' });
  assert.deepEqual(targetSize(400, 200, { mode: 'px', width: 100, height: 100, lock: false }), { width: 100, height: 100, fit: 'fill' });
  assert.deepEqual(targetSize(400, 200, { mode: 'percent', percent: 50, lock: true }), { width: 200, height: 100, fit: 'fill' });
  assert.equal(targetSize(400, 200, { mode: 'none', lock: true }), null);
});

test('BMP : aller-retour', () => {
  const data = Buffer.from([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 1, 2, 3, 255]);
  const back = decodeBmp(encodeBmp({ width: 2, height: 2, data }));
  assert.equal(back.width, 2);
  assert.deepEqual([...back.data], [...data]);
});

test('ICO : aller-retour', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from('reste')]);
  assert.deepEqual(extractIcoPng(encodeIco(png, 16, 16)), png);
});

test('images : tous les formats de sortie, puis relecture', async () => {
  const dir = tmp();
  const src = await samplePng(dir);
  for (const t of IMAGE_TARGETS) {
    const out = await convertImage(src, t, NO_RESIZE);
    assert.ok(out.length > 0, t);
    const file = path.join(dir, `out.${t}`);
    fs.writeFileSync(file, out);
    if (t === 'ico' || t === 'bmp') {
      // relecture par notre propre lecteur, puis conversion en PNG
      const back = await convertImage(file, 'png', NO_RESIZE);
      const meta = await sharp(back).metadata();
      assert.equal(meta.width, 40, t);
    } else {
      assert.equal((await sharp(out).metadata()).width, 40, t);
    }
  }
});

test('images : redimensionnement et SVG en entrée', async () => {
  const dir = tmp();
  const src = await samplePng(dir, 40, 20);
  const small = await convertImage(src, 'jpg', { mode: 'px', width: 20, height: 0, lock: true });
  assert.deepEqual([(await sharp(small).metadata()).width, (await sharp(small).metadata()).height], [20, 10]);
  const svg = path.join(dir, 'a.svg');
  fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><rect width="30" height="30" fill="red"/></svg>');
  const png = await convertImage(svg, 'png', NO_RESIZE);
  assert.equal((await sharp(png).metadata()).width, 30);
  const ico = await convertImage(await samplePng(dir, 600, 300), 'ico', NO_RESIZE);
  assert.equal(ico.readUInt8(6), 0); // 256 px codé 0
});

test('sortie : jamais d\'écrasement', () => {
  const dir = tmp();
  const a = writeUnique(dir, 'doc', 'pdf', 'un');
  const b = writeUnique(dir, 'doc', 'pdf', 'deux');
  assert.equal(path.basename(a), 'doc.pdf');
  assert.equal(path.basename(b), 'doc (2).pdf');
  assert.equal(fs.readFileSync(a, 'utf8'), 'un');
});

test('PDF → Markdown : titres par taille de police', () => {
  const item = (str: string, y: number, h: number) => ({ str, transform: [h, 0, 0, h, 50, y], height: h });
  const lines = groupLines([
    item('Mon titre', 780, 24), item('Un texte de', 740, 12), item('paragraphe.', 726, 12),
    item('Sous-titre', 690, 16), item('Suite du texte.', 660, 12),
  ]);
  assert.equal(bodySize(lines), 12);
  assert.equal(headingLevel(lines[0], 12), 1);
  assert.equal(headingLevel(lines[3], 12), 2);
  const md = renderPages([lines], true);
  assert.match(md, /^# Mon titre/);
  assert.match(md, /Un texte de paragraphe\./);
  assert.match(md, /## Sous-titre/);
  assert.ok(!renderPages([lines], false).includes('#'));
});

test('Markdown → EPUB : structure, images, table des matières, couverture', async () => {
  const dir = tmp();
  const png = await samplePng(dir);
  fs.writeFileSync(path.join(dir, 'livre.md'), '# Mon livre\n\nBonjour & bienvenue.\n\n![dessin](sample.png)\n\n## Chapitre 1\n\nTexte<br>\n\n![loin](http://x.test/a.png)\n');
  const epub = await mdToEpub(path.join(dir, 'livre.md'), { title: '', author: 'Moi', language: 'fr', cover: png }, 'livre');
  const zip = await JSZip.loadAsync(epub);
  const names = Object.keys(zip.files);
  assert.equal(names[0], 'mimetype');
  assert.equal(await zip.file('mimetype')!.async('string'), 'application/epub+zip');
  for (const n of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx', 'OEBPS/text.xhtml', 'OEBPS/cover.xhtml', 'OEBPS/images/img1.png']) assert.ok(names.includes(n), n);
  const opf = await zip.file('OEBPS/content.opf')!.async('string');
  assert.match(opf, /<dc:title>Mon livre<\/dc:title>/);
  assert.match(opf, /<dc:creator>Moi<\/dc:creator>/);
  const nav = await zip.file('OEBPS/nav.xhtml')!.async('string');
  assert.match(nav, /Chapitre 1/);
  const text = await zip.file('OEBPS/text.xhtml')!.async('string');
  assert.match(text, /<img src="images\/img1\.png" alt="dessin"\/>/);
  assert.ok(!text.includes('http://x.test'), 'image distante non embarquée');
  assert.match(text, /<br\/>/);
});
