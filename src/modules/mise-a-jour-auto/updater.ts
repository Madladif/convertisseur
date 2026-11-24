// Mise à jour : le dossier de publication (release\ du projet) contient « <Produit> Setup <version>.exe ».
// L'app compare sa version à la plus haute du dossier. C'est le côté serveur / main qui retrouve le fichier :
// l'interface n'envoie jamais de chemin.
import fs from 'node:fs';
import path from 'node:path';

export interface UpdateFound {
  version: string;
  file: string;
}

/** Réponse envoyée à l'interface (même forme dans toutes les apps). */
export interface UpdateInfo {
  current: string;
  folder: string;
  available: { version: string } | null;
  /** Faux hors de la version installée (développement, exe portable). */
  canInstall: boolean;
}

export const parseVersion = (v: string): [number, number, number] | null => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

/** > 0 si a est plus récente que b ; 0 si l'une des deux n'est pas une version. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** Nom d'un installeur : « Odin Setup 1.2.3.exe » (3 groupes : majeure, mineure, correctif). */
export function setupPattern(productName: string): RegExp {
  return new RegExp(`^${productName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} Setup (\\d+)\\.(\\d+)\\.(\\d+)\\.exe$`);
}

/** Installeur le plus récent du dossier, s'il est plus récent que la version courante. */
export function findUpdate(folder: string, current: string, productName: string): UpdateFound | null {
  if (!folder) return null;
  let names: string[] = [];
  try { names = fs.readdirSync(folder); } catch { return null; }
  const setup = setupPattern(productName);
  let best: UpdateFound | null = null;
  for (const name of names) {
    const m = setup.exec(name);
    if (!m) continue;
    const version = `${m[1]}.${m[2]}.${m[3]}`;
    if (compareVersions(version, current) <= 0) continue;
    if (!best || compareVersions(version, best.version) > 0) best = { version, file: path.join(folder, name) };
  }
  return best;
}

export interface InfoOptions {
  folder: string;
  current: string;
  productName: string;
  canInstall: boolean;
}

/** Ce que l'app répond à « y a-t-il une mise à jour ? » (route GET ou canal IPC). */
export function getUpdateInfo(o: InfoOptions): UpdateInfo {
  const found = findUpdate(o.folder, o.current, o.productName);
  return { current: o.current, folder: o.folder, available: found ? { version: found.version } : null, canInstall: o.canInstall };
}
