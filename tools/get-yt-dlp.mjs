// Récupère yt-dlp.exe (outil YouTube) dans vendor\, embarqué ensuite dans l'installeur (extraResources).
// Lancé avant chaque « npm run dist » : la version livrée est rafraîchie si elle a plus de 7 jours.
// « npm run ytdlp -- --force » : téléchargement forcé.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'vendor', 'yt-dlp.exe');
const URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
const MAX_AGE_DAYS = 7;

const force = process.argv.includes('--force');
if (!force && fs.existsSync(target)) {
  const age = (Date.now() - fs.statSync(target).mtimeMs) / 86400000;
  if (age < MAX_AGE_DAYS) {
    console.log(`yt-dlp.exe déjà présent (${Math.floor(age)} j) : gardé.`);
    process.exit(0);
  }
}

console.log('Téléchargement de yt-dlp.exe…');
try {
  const res = await fetch(URL, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  // Contrôle : un exécutable Windows (« MZ ») d'une taille plausible.
  if (buf.length < 5_000_000 || buf.subarray(0, 2).toString() !== 'MZ') throw new Error('fichier reçu inattendu');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target + '.tmp', buf);
  fs.renameSync(target + '.tmp', target);
  console.log(`yt-dlp.exe prêt (${(buf.length / 1048576).toFixed(1)} Mo).`);
} catch (e) {
  if (fs.existsSync(target)) {
    console.warn(`yt-dlp.exe non rafraîchi (${e.message}) : l'ancienne version est gardée.`);
  } else {
    console.error(`yt-dlp.exe introuvable et téléchargement impossible (${e.message}).`);
    process.exit(1);
  }
}
