// Passe à la version suivante dans package.json, package-lock.json, config.ts et module.json (si présents).
// Utilisation : node scripts/bump-version.mjs [patch|minor|major]
// patch (défaut) : 0.1.4 → 0.1.5 ; minor : 0.2.0 ; major : 1.0.0.
// L'appli compare ce numéro à celui des installeurs du dossier release\ pour se mettre à jour (module mise-a-jour-auto).
// config.ts est modifié seulement s'il contient « version: 'x.y.z' » (sinon l'appli lit sa version ailleurs, ex. app.getVersion()).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { nextVersion } from './version.mjs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const next = nextVersion(pkg.version, process.argv[2]);
pkg.version = next;
writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');

try {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  lock.version = next;
  if (lock.packages?.['']) lock.packages[''].version = next;
  writeFileSync('package-lock.json', JSON.stringify(lock, null, 2) + '\n');
} catch { /* pas de package-lock.json */ }

// Dans un module, module.json porte aussi la version.
if (existsSync('module.json')) {
  const mod = JSON.parse(readFileSync('module.json', 'utf8'));
  if (mod.version !== undefined) {
    mod.version = next;
    writeFileSync('module.json', JSON.stringify(mod, null, 2) + '\n');
  }
}

const VERSION = /version: '\d+\.\d+\.\d+'/;
if (existsSync('config.ts')) {
  const cfg = readFileSync('config.ts', 'utf8');
  if (VERSION.test(cfg)) writeFileSync('config.ts', cfg.replace(VERSION, `version: '${next}'`));
  else console.log('config.ts : pas de « version: \'x.y.z\' », non modifié');
}
console.log(`Version ${next}`);
