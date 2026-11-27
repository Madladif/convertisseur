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
import { spawnSync } from 'node:child_process';
import { audioPeaks, checkCut, checkCuts, ffmpegPath, parseDuration, probe } from './converters/audio';
import { keptZones, normalizeZones, totalLength } from '../shared/audioEdit';
import { runJob, writeUnique } from './jobs';
import { IMAGE_TARGETS, formatTime, kindOf, outputExt, parseTime, targetsFor } from '../shared/formats';
import { DEFAULT_OPTIONS } from '../shared/types';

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

test('formats : audio, vidéo, EPUB', () => {
  assert.equal(kindOf('a.FLAC'), 'audio');
  assert.equal(kindOf('a.mkv'), 'video');
  assert.equal(kindOf('a.epub'), 'epub');
  assert.deepEqual(targetsFor('epub'), []);
  assert.deepEqual(targetsFor('video'), ['mp3']);
  assert.equal(outputExt('C:\\x\\chanson.ogg', 'same'), 'ogg');
  assert.equal(outputExt('a.wav', 'mp3'), 'mp3');
});

test('temps : saisie et affichage', () => {
  assert.equal(parseTime(''), undefined);
  assert.equal(parseTime('90'), 90);
  assert.equal(parseTime('1:30'), 90);
  assert.equal(parseTime('1:02:03'), 3723);
  assert.equal(parseTime('0:01,5'), 1.5);
  assert.ok(Number.isNaN(parseTime('1:75')));
  assert.ok(Number.isNaN(parseTime('abc')));
  assert.equal(formatTime(90), '1:30');
  assert.equal(formatTime(3723), '1:02:03');
  assert.equal(parseDuration('  Duration: 00:03:12.45, start'), 192.45);
});

test('passage : contrôles', () => {
  assert.deepEqual(checkCut(undefined, 10), { start: 0, length: 10 });
  assert.deepEqual(checkCut({ start: 2, end: 5 }, 10), { start: 2, length: 3 });
  assert.deepEqual(checkCut({ start: 2, end: 50 }, 10), { start: 2, length: 8 });
  assert.throws(() => checkCut({ start: 5, end: 2 }, 10), /après le début/);
  assert.throws(() => checkCut({ start: 12 }, 10), /dépasse/);
  assert.throws(() => checkCut({ start: NaN }, 10), /invalide/);
});

/** Fabrique un fichier de test avec FFmpeg (sources lavfi : son sinusoïdal, image noire). */
function makeMedia(file: string, args: string[]): string {
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-nostdin', '-y', ...args, file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return file;
}

test('audio : WAV → MP3 entier puis passage, découpe même format, vidéo → MP3', async () => {
  const dir = tmp();
  const wav = makeMedia(path.join(dir, 'son.wav'), ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=6']);
  assert.ok(Math.abs((await probe(wav)).duration! - 6) < 0.1);
  const opts = { ...DEFAULT_OPTIONS, audio: { bitrate: 128 } };
  const progress: number[] = [];

  const full = await runJob({ id: '1', file: wav, target: 'mp3' }, dir, opts, (p) => progress.push(p));
  assert.equal(path.basename(full), 'son.mp3');
  assert.ok(Math.abs((await probe(full)).duration! - 6) < 0.2);

  const part = await runJob({ id: '2', file: wav, target: 'mp3', cuts: [{ start: 1, end: 3 }] }, dir, opts, () => undefined);
  assert.equal(path.basename(part), 'son (2).mp3');
  assert.ok(Math.abs((await probe(part)).duration! - 2) < 0.2);

  const same = await runJob({ id: '3', file: wav, target: 'same', cuts: [{ start: 4 }] }, dir, opts, () => undefined);
  assert.equal(path.basename(same), 'son (2).wav');
  assert.ok(Math.abs((await probe(same)).duration! - 2) < 0.1);

  await assert.rejects(runJob({ id: '4', file: wav, target: 'same' }, dir, opts, () => undefined), /indique un passage/);
  assert.ok(!fs.existsSync(path.join(dir, 'son (3).wav')), 'fichier réservé supprimé après échec');

  const mp4 = makeMedia(path.join(dir, 'film.mp4'), ['-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=3', '-f', 'lavfi', '-i', 'sine=duration=3', '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest']);
  const fromVideo = await runJob({ id: '5', file: mp4, target: 'mp3' }, dir, opts, () => undefined);
  const info = await probe(fromVideo);
  assert.ok(info.hasAudio && Math.abs(info.duration! - 3) < 0.2);

  const mute = makeMedia(path.join(dir, 'muet.mp4'), ['-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=1', '-c:v', 'mpeg4']);
  await assert.rejects(runJob({ id: '6', file: mute, target: 'mp3' }, dir, opts, () => undefined), /pas de son/);
});

test('éditeur : zones gardées ou supprimées, temps précis', () => {
  assert.deepEqual(normalizeZones([{ start: 5, end: 3 }, { start: 1, end: 2 }, { start: 2, end: 4 }, { start: 9, end: 20 }, { start: 6, end: 6.01 }], 10),
    [{ start: 1, end: 5 }, { start: 9, end: 10 }]);
  assert.deepEqual(keptZones({ mode: 'keep', zones: [] }, 10), [{ start: 0, end: 10 }]);
  assert.deepEqual(keptZones({ mode: 'keep', zones: [{ start: 6, end: 8 }, { start: 1, end: 2 }] }, 10), [{ start: 1, end: 2 }, { start: 6, end: 8 }]);
  assert.deepEqual(keptZones({ mode: 'delete', zones: [{ start: 2, end: 3 }, { start: 8, end: 10 }] }, 10), [{ start: 0, end: 2 }, { start: 3, end: 8 }]);
  assert.deepEqual(keptZones({ mode: 'delete', zones: [{ start: 0, end: 10 }] }, 10), []);
  assert.equal(totalLength([{ start: 0, end: 2 }, { start: 3, end: 8 }]), 7);
  assert.equal(formatTime(90.46, true), '1:30,5');
  assert.equal(formatTime(90, true), '1:30');
  assert.equal(parseTime(formatTime(61.2, true)), 61.2);
  assert.deepEqual(checkCuts([{ start: 4, end: 5 }, { start: 0, end: 1 }], 6), [{ start: 0, length: 1 }, { start: 4, length: 1 }]);
  assert.throws(() => checkCuts([{ start: 0, end: 3 }, { start: 2, end: 4 }], 6), /chevauchent/);
});

test('audio : plusieurs morceaux mis bout à bout (MP3 et même format), onde', async () => {
  const dir = tmp();
  const wav = makeMedia(path.join(dir, 'son.wav'), ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=6']);
  const opts = { ...DEFAULT_OPTIONS, audio: { bitrate: 128 } };
  const cuts = [{ start: 0, end: 1 }, { start: 3, end: 5 }];

  const mp3 = await runJob({ id: '1', file: wav, target: 'mp3', cuts }, dir, opts, () => undefined);
  assert.ok(Math.abs((await probe(mp3)).duration! - 3) < 0.2, 'MP3 : 1 s + 2 s');
  const same = await runJob({ id: '2', file: wav, target: 'same', cuts }, dir, opts, () => undefined);
  assert.equal(path.basename(same), 'son (2).wav');
  assert.ok(Math.abs((await probe(same)).duration! - 3) < 0.1, 'WAV : 1 s + 2 s');
  const mp3Same = await runJob({ id: '3', file: mp3, target: 'same', cuts: [{ start: 0, end: 0.5 }, { start: 2, end: 3 }] }, dir, opts, () => undefined);
  assert.ok(Math.abs((await probe(mp3Same)).duration! - 1.5) < 0.15, 'MP3 sans réencodage : 0,5 s + 1 s');

  const { peaks, perSecond } = await audioPeaks(wav, 6);
  assert.equal(perSecond, 100);
  assert.ok(Math.abs(peaks.length - 600) <= 2, `600 tranches attendues, ${peaks.length}`);
  assert.ok(Math.min(...peaks.subarray(10, 590)) > 10, 'onde non vide');
});
