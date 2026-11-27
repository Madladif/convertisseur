// Processus principal : fenêtre, boîtes de dialogue, file de conversions, mise à jour.
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { INPUT_EXT, kindOf } from '../shared/formats';
import sharp from 'sharp';
import type { EpubData, FileInfo, RunRequest } from '../shared/types';
import { probe } from './converters/audio';
import { installUpdate } from '../modules/mise-a-jour-auto/installer';
import { findUpdate, getUpdateInfo } from '../modules/mise-a-jour-auto/updater';
import { JobRunner } from './jobs';

const PRODUCT = 'Convertisseur';
const runner = new JobRunner();
let win: BrowserWindow | null = null;

/** Dossier où se trouvent les installeurs : release\ du projet (l'app s'y met à jour). */
const publishFolder = () => path.join('C:\\dev\\Applications\\convertisseur', 'release');
const canInstall = () => app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR;

function createWindow(): void {
  win = new BrowserWindow({
    width: 1000, height: 700, minWidth: 760, minHeight: 520,
    title: PRODUCT, backgroundColor: '#1c1c1c',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  void win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Un lien ou un fichier lâché dans la fenêtre ne doit jamais la faire naviguer.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Les fenêtres d'aperçu se ferment avec la fenêtre principale (l'app quitte sur window-all-closed).
  win.on('closed', () => {
    win = null;
    for (const w of previews.keys()) if (!w.isDestroyed()) w.close();
  });
}

/** Fenêtres d'aperçu EPUB ouvertes, avec le fichier de chacune. */
const previews = new Map<BrowserWindow, string>();

/** Ouvre un EPUB dans une fenêtre séparée (ou ramène celle qui l'affiche déjà). */
function openPreview(file: string): void {
  for (const [w, f] of previews) if (f === file && !w.isDestroyed()) { w.focus(); return; }
  const w = new BrowserWindow({
    width: 900, height: 720, minWidth: 560, minHeight: 420,
    title: `Aperçu : ${path.basename(file)}`, backgroundColor: '#1c1c1c',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  previews.set(w, file);
  void w.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { hash: 'preview' });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.on('closed', () => previews.delete(w));
}

function registerIpc(): void {
  ipcMain.handle('files:pick', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Choisir des fichiers à convertir',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Fichiers pris en charge', extensions: INPUT_EXT },
      ],
    });
    return r.canceled ? [] : r.filePaths.filter((f) => kindOf(f));
  });
  ipcMain.handle('folder:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Dossier de sortie', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('cover:pick', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Image de couverture', properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }],
    });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('output:default', () => path.join(app.getPath('documents'), PRODUCT));
  ipcMain.handle('convert:run', async (_e, req: RunRequest) => {
    if (!req.outputDir || !path.isAbsolute(req.outputDir)) throw new Error('Dossier de sortie invalide.');
    await runner.run(req.jobs, req.outputDir, req.options, (u) => win?.webContents.send('job:update', u));
  });
  ipcMain.handle('convert:cancel', () => runner.cancel());
  ipcMain.handle('file:open', async (_e, file: string) => {
    if (typeof file === 'string' && fs.existsSync(file)) await shell.openPath(file);
  });
  // Corbeille Windows (récupérable) ; renvoie false si le fichier n'est plus là.
  ipcMain.handle('file:trash', async (_e, file: string) => {
    if (typeof file !== 'string' || !fs.existsSync(file)) return false;
    await shell.trashItem(file);
    return true;
  });
  ipcMain.handle('file:info', async (_e, file: string, thumb: boolean): Promise<FileInfo> => {
    if (typeof file !== 'string' || !fs.existsSync(file)) return { size: 0 };
    const info: FileInfo = { size: fs.statSync(file).size };
    if (thumb) {
      try {
        const buf = await sharp(file).resize(96, 96, { fit: 'cover' }).png().toBuffer();
        info.thumb = 'data:image/png;base64,' + buf.toString('base64');
      } catch { /* format non lisible (ex. ICO) : pas de miniature */ }
    }
    const kind = kindOf(file);
    if (kind === 'audio' || kind === 'video') {
      try { info.duration = (await probe(file)).duration; } catch { /* durée inconnue */ }
    }
    return info;
  });
  ipcMain.handle('epub:preview', (_e, file: string) => {
    if (typeof file !== 'string' || kindOf(file) !== 'epub' || !fs.existsSync(file)) throw new Error('EPUB introuvable.');
    openPreview(file);
  });
  // La fenêtre d'aperçu demande son EPUB : seul le fichier associé à cette fenêtre est lu.
  ipcMain.handle('epub:data', (e): EpubData => {
    const w = BrowserWindow.fromWebContents(e.sender);
    const file = w ? previews.get(w) : undefined;
    if (!file) throw new Error('Aucun EPUB pour cette fenêtre.');
    return { name: path.basename(file), data: fs.readFileSync(file) };
  });
  ipcMain.handle('update:info', () =>
    getUpdateInfo({ folder: publishFolder(), current: app.getVersion(), productName: PRODUCT, canInstall: canInstall() }));
  ipcMain.handle('update:install', () => {
    const found = findUpdate(publishFolder(), app.getVersion(), PRODUCT);
    if (!found) throw new Error('Aucune mise à jour trouvée.');
    installUpdate(found.file, { productName: PRODUCT, execPath: process.execPath, quit: () => app.quit() });
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    registerIpc();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
