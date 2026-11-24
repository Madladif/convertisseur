// Copie le fichier fabriqué par electron-builder à la racine du projet.
// - installeur (par défaut) : « <Produit> Setup.exe » ;
// - exe portable (argument « portable ») : « <Produit>.exe », qui retrouve data/ à côté de lui.
// Le produit est `build.productName` de package.json (sinon `name`).
// On prend toujours la version courante (package.json), jamais un ancien fichier resté dans release/.
// Le dossier release\ ne garde que les derniers installeurs (les anciens pèsent environ 250 Mo chacun) :
// 2 par défaut, réglable par l'option --keep=N ou par `scriptsElectron.keepInstallers` dans package.json.
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { compareVersions, parseVersion } from './version.mjs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const { version } = pkg;
const product = pkg.build?.productName ?? pkg.name;
const args = process.argv.slice(2);
const portable = args.includes('portable');
const keepRaw = args.find((a) => a.startsWith('--keep='))?.slice(7) ?? pkg.scriptsElectron?.keepInstallers ?? 2;
const keep = Number(keepRaw);
if (!Number.isInteger(keep) || keep < 1) throw new Error(`Nombre d'installeurs à garder invalide : « ${keepRaw} » (entier d'au moins 1 attendu).`);
const built = portable ? `${product} ${version}.exe` : `${product} Setup ${version}.exe`;
const target = portable ? `${product}.exe` : `${product} Setup.exe`;
if (!existsSync(`release/${built}`)) throw new Error(`release/${built} introuvable : lance « npm run dist${portable ? ':portable' : ''} » avant.`);
copyFileSync(`release/${built}`, target);
console.log(`${target} prêt à la racine (copié depuis release/${built})`);

if (!portable) {
  const escaped = product.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const setup = new RegExp(`^${escaped} Setup \\d+\\.\\d+\\.\\d+\\.exe(\\.blockmap)?$`);
  const num = (n) => parseVersion(n).join('.');
  const olds = readdirSync('release').filter((n) => setup.test(n));
  const versions = [...new Set(olds.map(num))].sort(compareVersions);
  for (const v of versions.slice(0, -keep)) for (const n of olds) if (num(n) === v) rmSync(`release/${n}`, { force: true });
}
