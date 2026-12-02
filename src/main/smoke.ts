// Test de fumée avec Electron : PDF fabriqué puis relu, interface chargée et capturée.
// Lancement : npm run smoke (la fenêtre reste cachée ; le résultat s'affiche dans la console).
import { app, BrowserWindow, ipcMain } from 'electron';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { audioPeaks, ffmpegPath, probe } from './converters/audio';
import { mdToEpub } from './converters/mdToEpub';
import { pdfToText } from './converters/pdfToText';
import { textToPdf } from './converters/textToPdf';
import { configureYoutube, youtubeToolVersion } from './converters/youtube';

// Electron n'écrit pas toujours dans la console : le résultat va aussi dans dist/smoke.log.
const LOG = path.join(__dirname, '..', 'smoke.log');
fs.writeFileSync(LOG, '');
const log = (...a: unknown[]) => fs.appendFileSync(LOG, a.join(' ') + '\n');

async function main(): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'convertisseur-smoke-'));
  const md = path.join(dir, 'essai.md');
  fs.writeFileSync(md, '# Grand titre\n\nUn paragraphe de texte assez long pour faire le corps du document, avec plusieurs mots.\n\n## Sous-titre\n\nUne autre phrase du corps du texte, qui suit le sous-titre.\n\n- point un\n- point deux\n');
  const txt = path.join(dir, 'essai.txt');
  fs.writeFileSync(txt, 'Ligne un\nLigne deux accentuée : éàü\n');

  const pdf = await textToPdf(md, true, 20);
  if (pdf.subarray(0, 4).toString() !== '%PDF') throw new Error('md → PDF : pas un PDF');
  const pdfFile = path.join(dir, 'essai.pdf');
  fs.writeFileSync(pdfFile, pdf);
  const back = await pdfToText(pdfFile, true, () => undefined);
  log('--- PDF → Markdown ---\n' + back);
  if (!/^# Grand titre/m.test(back)) throw new Error('titre non détecté');
  if (!/^## Sous-titre/m.test(back)) throw new Error('sous-titre non détecté');

  const pdf2 = await textToPdf(txt, false, 15);
  fs.writeFileSync(path.join(dir, 'essai2.pdf'), pdf2);
  const back2 = await pdfToText(path.join(dir, 'essai2.pdf'), false, () => undefined);
  log('--- txt → PDF → texte ---\n' + back2);
  if (!back2.includes('éàü')) throw new Error('accents perdus');

  const win = new BrowserWindow({ show: false, width: 1000, height: 700, webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true } });
  await win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  await new Promise((r) => setTimeout(r, 800));
  const text: string = await win.webContents.executeJavaScript('document.body.innerText');
  const hasApi: boolean = await win.webContents.executeJavaScript('typeof window.api === "object"');
  const shot = path.join(__dirname, '..', 'interface.png');
  fs.writeFileSync(shot, (await win.webContents.capturePage()).toPNG());
  log('--- interface ---\napi:', hasApi, '\ncapture:', shot);
  if (!hasApi || !text.includes('Glisse des fichiers')) throw new Error('interface incomplète : ' + text.slice(0, 200));

  // Liste avec un audio et un EPUB : « Ajouter des fichiers » renvoie des fichiers fabriqués ici.
  const wav = path.join(dir, 'son.wav');
  spawnSync(ffmpegPath(), ['-hide_banner', '-nostdin', '-y', '-f', 'lavfi', '-i', 'sine=duration=4', wav]);
  fs.writeFileSync(md, '# Mon livre\n\nIntroduction du livre.\n\n## Chapitre 1\n\nPremier chapitre.\n\n## Chapitre 2\n\nDeuxième chapitre.\n');
  const cover = path.join(dir, 'couv.png');
  fs.writeFileSync(cover, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const epub = path.join(dir, 'livre.epub');
  fs.writeFileSync(epub, await mdToEpub(md, { title: '', author: 'Merle', language: 'fr', cover }, 'livre'));
  ipcMain.handle('files:pick', () => [wav, epub]);
  ipcMain.handle('file:info', async (_e, f: string) => ({ size: fs.statSync(f).size, duration: f.endsWith('.wav') ? (await probe(f)).duration : undefined }));
  await win.webContents.executeJavaScript('document.querySelector(".queue__bar .m-btn").click()');
  await new Promise((r) => setTimeout(r, 800));
  await win.webContents.executeJavaScript('[...document.querySelectorAll(".job__audio button")].find((b) => b.textContent.includes("Écouter"))?.click()');
  await new Promise((r) => setTimeout(r, 800));
  const listText: string = await win.webContents.executeJavaScript('document.querySelector(".jobs").innerText');
  fs.writeFileSync(path.join(__dirname, '..', 'interface-liste.png'), (await win.webContents.capturePage()).toPNG());
  log('--- liste ---\n' + listText);
  if (!listText.includes('Passage') || !listText.includes('0:04') || !listText.includes('Aperçu seulement')) throw new Error('liste audio / EPUB incomplète');

  // Aperçu EPUB : la fenêtre lit l'EPUB, montre la couverture puis le texte.
  ipcMain.handle('epub:data', () => ({ name: 'livre.epub', data: fs.readFileSync(epub) }));
  const pv = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true } });
  await pv.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { hash: 'preview' });
  await new Promise((r) => setTimeout(r, 1200));
  const tocText: string = await pv.webContents.executeJavaScript('document.body.innerText');
  log('--- aperçu ---\n' + tocText);
  if (!tocText.includes('Chapitre 2') || !tocText.includes('Couverture')) throw new Error('aperçu : table des matières incomplète');
  await pv.webContents.executeJavaScript('[...document.querySelectorAll(".preview__entry")].find((b) => b.textContent === "Chapitre 2").click()');
  await new Promise((r) => setTimeout(r, 800));
  const pageText: string = await pv.webContents.executeJavaScript('document.querySelector(".preview__page").contentDocument.body.innerText');
  const where: string = await pv.webContents.executeJavaScript('document.querySelector(".preview__where").innerText');
  pv.show();
  await new Promise((r) => setTimeout(r, 500));
  fs.writeFileSync(path.join(__dirname, '..', 'apercu.png'), (await pv.webContents.capturePage()).toPNG());
  log('page :', where);
  if (!pageText.includes('Deuxième chapitre') || !where.startsWith('2 / 2')) throw new Error('aperçu : chapitre non affiché');

  // Éditeur de découpe : onde calculée, zone tracée à la souris, puis mode « supprimer ».
  if (!listText.includes('Éditer')) throw new Error('liste : bouton « Éditer » absent');
  const dur = (await probe(wav)).duration!;
  const wave = await audioPeaks(wav, dur);
  ipcMain.handle('editor:data', () => ({ name: 'son.wav', file: wav, duration: dur, peaks: wave.peaks, peaksPerSecond: wave.perSecond, edit: { mode: 'keep', zones: [] } }));
  const ed = new BrowserWindow({ show: false, width: 1100, height: 560, webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true } });
  await ed.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { hash: 'editor' });
  await new Promise((r) => setTimeout(r, 1200));
  const dragJs = `(() => {
    const c = document.querySelector('.editor__canvas'); const r = c.getBoundingClientRect(); const y = r.top + r.height / 2;
    c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: r.left + r.width * 0.25, clientY: y }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: r.left + r.width * 0.5, clientY: y }));
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: r.left + r.width * 0.5, clientY: y }));
  })()`;
  await ed.webContents.executeJavaScript(dragJs);
  await new Promise((r) => setTimeout(r, 300));
  const zonesText: string = await ed.webContents.executeJavaScript('document.querySelector("#zone-editeur-zones")?.innerText ?? ""');
  const keepText: string = await ed.webContents.executeJavaScript('document.querySelector("#editeur-resultat").innerText');
  await ed.webContents.executeJavaScript('[...document.querySelectorAll(".m-seg button")].find((b) => b.textContent.includes("Supprimer")).click()');
  await new Promise((r) => setTimeout(r, 300));
  const delText: string = await ed.webContents.executeJavaScript('document.querySelector("#editeur-resultat").innerText');
  ed.show();
  await new Promise((r) => setTimeout(r, 500));
  fs.writeFileSync(path.join(__dirname, '..', 'editeur.png'), (await ed.webContents.capturePage()).toPNG());
  log('--- éditeur ---\nzones :', zonesText, '\ngarder :', keepText, '\nsupprimer :', delText);
  if (!zonesText.includes('0:01') || !keepText.includes('0:01') || !delText.includes('2 morceaux')) throw new Error('éditeur : zone non tracée');

  // Outil YouTube (sans réseau) : version, option du moteur JavaScript acceptée, Electron lancé comme Node.js.
  const bundled = path.join(__dirname, '..', '..', 'vendor', 'yt-dlp.exe');
  if (fs.existsSync(bundled)) {
    configureYoutube({ bundled, toolDir: path.join(dir, 'outils'), cacheDir: path.join(dir, 'cache'), nodePath: process.execPath });
    log('--- YouTube ---\noutil :', await youtubeToolVersion());
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
    const nodeV = spawnSync(process.execPath, ['--version'], { env, encoding: 'utf8' }).stdout.trim();
    const dbg = spawnSync(bundled, ['--no-config', '--js-runtimes', `node:${process.execPath}`, '-v'], { env, encoding: 'utf8' });
    const runtimes = /JS runtimes: (.*)/.exec(dbg.stderr)?.[1] ?? '';
    log('Electron comme Node.js :', nodeV, '\nmoteurs JavaScript vus par yt-dlp :', runtimes);
    if (!/^v\d+/.test(nodeV) || !/node/i.test(runtimes)) throw new Error('YouTube : moteur JavaScript (Node.js) non reconnu');
  } else log('--- YouTube ---\nvendor\\yt-dlp.exe absent : npm run ytdlp');

  // Ligne YouTube (infos simulées) et image vers PDF dans « Images vers ».
  ipcMain.handle('youtube:info', () => ({ title: 'Ma vidéo', duration: 4 }));
  ipcMain.handle('youtube:version', () => 'test');
  await win.webContents.executeJavaScript('document.querySelector("#bouton-lien").click()');
  await new Promise((r) => setTimeout(r, 200));
  await win.webContents.executeJavaScript(`(() => {
    const input = document.querySelector('#zone-lien-youtube input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'https://www.youtube.com/watch?v=essai');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 200));
  await win.webContents.executeJavaScript('document.querySelector("#zone-lien-youtube button").click()');
  await new Promise((r) => setTimeout(r, 600));
  const ytJs = '[...document.querySelectorAll(".job")].find((j) => j.innerText.includes("Ma vidéo"))';
  const ytOptions: string = await win.webContents.executeJavaScript(`[...${ytJs}.querySelectorAll("option")].map((o) => o.textContent).join(" | ")`);
  await win.webContents.executeJavaScript(`(() => { const s = ${ytJs}.querySelector("select"); s.value = "png"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await new Promise((r) => setTimeout(r, 300));
  const ytText: string = await win.webContents.executeJavaScript(`${ytJs}.innerText`);
  fs.writeFileSync(path.join(__dirname, '..', 'interface-youtube.png'), (await win.webContents.capturePage()).toPNG());
  // Paramètres : format d'image par défaut, liste des conversions, outil YouTube.
  await win.webContents.executeJavaScript('document.querySelector("#bouton-parametres").click()');
  await new Promise((r) => setTimeout(r, 300));
  const imageOut: string = await win.webContents.executeJavaScript('[...document.querySelectorAll("#zone-parametres select option")].map((o) => o.textContent).join(" ")');
  const panel: string = await win.webContents.executeJavaScript('document.querySelector("#zone-parametres").innerText');
  fs.writeFileSync(path.join(__dirname, '..', 'interface-parametres.png'), (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript('[...document.querySelectorAll("#zone-parametres .m-btn--primary")][0].click()');
  log('--- ligne YouTube ---\nformats :', ytOptions, '\nligne :', ytText.replace(/\n/g, ' / '), '\nImages vers :', imageOut);
  if (!ytOptions.includes('Image PNG') || !ytOptions.includes('Vidéo MP4') || !ytText.includes("Choisir l'image") || !ytText.includes('0:04')) throw new Error('ligne YouTube incomplète');
  if (!imageOut.includes('PDF') || !panel.includes("Mettre à jour l'outil YouTube") || !panel.includes('Conversions possibles')) throw new Error('Paramètres incomplets');
  // Bouton « Convertir » par ligne et réglages dépliables (ligne YouTube vers PNG : ni l'un ni l'autre réglage).
  const rowBtns: string = await win.webContents.executeJavaScript(`${ytJs}.innerText`);
  if (!rowBtns.includes('Convertir')) throw new Error('ligne : bouton Convertir absent');

  // Fenêtre « Choisir l'image » : vidéo locale à 25 images/s, une image en avant, instant renvoyé.
  const film = path.join(dir, 'film.mp4');
  spawnSync(ffmpegPath(), ['-hide_banner', '-nostdin', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', film]);
  let applied = -1;
  ipcMain.handle('frame:data', () => ({ name: 'Ma vidéo', file: film, duration: 4, fps: 25, at: 1 }));
  ipcMain.handle('frame:apply', (_e, at: number) => { applied = at; });
  const fr = new BrowserWindow({ show: false, width: 1000, height: 720, webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true } });
  await fr.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { hash: 'frame' });
  await new Promise((r) => setTimeout(r, 1500));
  await fr.webContents.executeJavaScript('[...document.querySelectorAll(".frame__bar button")].find((b) => b.textContent.includes("Image ▶")).click()');
  await new Promise((r) => setTimeout(r, 500));
  const instant: string = await fr.webContents.executeJavaScript('document.querySelector("#image-instant").innerText');
  const playable: boolean = await fr.webContents.executeJavaScript('document.querySelector(".frame__video").readyState >= 2');
  fr.show();
  await new Promise((r) => setTimeout(r, 500));
  fs.writeFileSync(path.join(__dirname, '..', 'choix-image.png'), (await fr.webContents.capturePage()).toPNG());
  await fr.webContents.executeJavaScript('[...document.querySelectorAll(".frame__bar button")].find((b) => b.textContent.includes("Prendre")).click()');
  await new Promise((r) => setTimeout(r, 300));
  log('--- choix de l\'image ---\ninstant :', instant, '\nvidéo lisible :', playable, '\nrenvoyé :', applied);
  if (!instant.startsWith('0:01,04') || !playable || Math.abs(applied - 1.04) > 0.001) throw new Error('choix de l\'image : instant incorrect');
  log('SMOKE OK');
}

log('démarrage', process.versions.electron ?? 'pas Electron');
app.on('window-all-closed', () => undefined); // la fenêtre d'impression se ferme : ne pas quitter
process.on('uncaughtException', (e) => { log('ERREUR NON GÉRÉE :', e.stack); app.exit(2); });
void app.whenReady().then(async () => {
  log('prêt');
  try { await main(); app.exit(0); } catch (e) { log('SMOKE ÉCHEC :', e instanceof Error ? e.stack : e); app.exit(1); }
});
