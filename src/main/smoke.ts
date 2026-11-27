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
  log('SMOKE OK');
}

log('démarrage', process.versions.electron ?? 'pas Electron');
app.on('window-all-closed', () => undefined); // la fenêtre d'impression se ferme : ne pas quitter
process.on('uncaughtException', (e) => { log('ERREUR NON GÉRÉE :', e.stack); app.exit(2); });
void app.whenReady().then(async () => {
  log('prêt');
  try { await main(); app.exit(0); } catch (e) { log('SMOKE ÉCHEC :', e instanceof Error ? e.stack : e); app.exit(1); }
});
