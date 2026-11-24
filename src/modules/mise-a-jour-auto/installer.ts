// Installation de la mise à jour (côté main, sans dépendance à Electron : l'app fournit « quit »).
//
// 1. L'installeur est copié dans le dossier temporaire. Le dossier de publication est souvent synchronisé par OneDrive,
//    qui peut garder le fichier verrouillé quelques secondes (EBUSY) : on réessaie, puis on passe par une lecture / écriture,
//    avec un nom neuf à chaque tentative (un ancien fichier peut lui-même être verrouillé).
// 2. Un petit script (cmd) attend que l'app se ferme, installe en silence, puis rouvre l'app.
// 3. L'app se ferme tout de suite après avoir lancé le script.
import { spawn, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type SpawnFn = (command: string, args: string[], options: SpawnOptions) => { unref(): void };

export interface InstallOptions {
  /** Nom du produit (sert au nom du fichier temporaire). */
  productName: string;
  /** Exécutable à rouvrir après l'installation (en général `process.execPath`). */
  execPath: string;
  /** Ferme l'app (en général `() => app.quit()`). */
  quit: () => void;
  /** Dossier temporaire (défaut : celui de l'OS). */
  tmpDir?: string;
  /** Nombre de tentatives de copie (défaut 12). */
  attempts?: number;
  /** Remplacements pour les tests. */
  spawnFn?: SpawnFn;
  pause?: (ms: number) => void;
  /** Délai avant de fermer l'app, en ms (défaut 300). */
  quitDelayMs?: number;
}

const wait = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Copie l'installeur dans le dossier temporaire et renvoie le chemin de la copie. */
export function copyInstaller(source: string, o: Pick<InstallOptions, 'productName' | 'tmpDir' | 'attempts' | 'pause'>): string {
  const base = `${o.productName.replace(/[^A-Za-z0-9]+/g, '')}Setup`;
  const dir = o.tmpDir ?? os.tmpdir();
  const pause = o.pause ?? wait;
  let last: unknown;
  for (let attempt = 0; attempt < (o.attempts ?? 12); attempt++) {
    const target = path.join(dir, attempt === 0 ? `${base}.exe` : `${base}-${Date.now()}-${attempt}.exe`);
    try { fs.copyFileSync(source, target); return target; } catch (e) { last = e; }
    try { fs.writeFileSync(target, fs.readFileSync(source)); return target; } catch (e) { last = e; }
    pause(1000);
  }
  throw new Error(`Impossible de copier l'installeur (fichier verrouillé, souvent par OneDrive). Réessaie dans un instant. ${last instanceof Error ? last.message : String(last)}`);
}

/** Ligne cmd : attendre un peu, installer en silence, rouvrir l'app. */
export function buildInstallScript(setupPath: string, execPath: string): string {
  return `ping -n 3 127.0.0.1 >nul & "${setupPath}" /S & start "" "${execPath}"`;
}

/** Lance la mise à jour puis ferme l'app. Lève une erreur claire si la copie échoue (l'app ne se ferme pas). */
export function installUpdate(setupFile: string, o: InstallOptions): void {
  const setup = copyInstaller(setupFile, o);
  const script = buildInstallScript(setup, o.execPath);
  const run: SpawnFn = o.spawnFn ?? ((c, a, opt) => spawn(c, a, opt));
  run('cmd.exe', ['/d', '/s', '/c', `"${script}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
  setTimeout(o.quit, o.quitDelayMs ?? 300);
}
