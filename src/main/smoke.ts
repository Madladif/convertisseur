// Test de fumée avec Electron : PDF fabriqué puis relu, interface chargée et capturée.
// Lancement : npm run smoke (la fenêtre reste cachée ; le résultat s'affiche dans la console).
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  log('SMOKE OK');
}

log('démarrage', process.versions.electron ?? 'pas Electron');
app.on('window-all-closed', () => undefined); // la fenêtre d'impression se ferme : ne pas quitter
process.on('uncaughtException', (e) => { log('ERREUR NON GÉRÉE :', e.stack); app.exit(2); });
void app.whenReady().then(async () => {
  log('prêt');
  try { await main(); app.exit(0); } catch (e) { log('SMOKE ÉCHEC :', e instanceof Error ? e.stack : e); app.exit(1); }
});
