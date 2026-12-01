// YouTube par yt-dlp (embarqué) : infos d'une vidéo, téléchargement dans un dossier temporaire (partagé par
// la conversion, l'éditeur de découpe et le choix de l'image), mise à jour de l'outil.
// Réservé aux vidéos dont Merle a les droits (ou libres de droits) : conditions d'utilisation de YouTube.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isYoutubeUrl } from '../../shared/formats';
import { ffmpegPath } from './audio';

interface Config {
  /** yt-dlp.exe livré avec l'app (lecture seule). */
  bundled: string;
  /** Dossier de la copie de travail, mise à jour par « Mettre à jour l'outil YouTube ». */
  toolDir: string;
  /** Dossier temporaire des vidéos téléchargées. */
  cacheDir: string;
  /** Exécutable lancé comme Node.js (ELECTRON_RUN_AS_NODE) : moteur JavaScript demandé par YouTube. */
  nodePath?: string;
}

let config: Config | null = null;

export function configureYoutube(c: Config): void { config = c; }

function cfg(): Config {
  if (!config) throw new Error('YouTube : outil non configuré.');
  return config;
}

/** Lance un exécutable ; onLine reçoit chaque ligne de la sortie standard. */
function run(exe: string, args: string[], onLine?: (line: string) => void): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', ELECTRON_RUN_AS_NODE: '1' };
    const child = spawn(exe, args, { windowsHide: true, env });
    let stdout = '', stderr = '', rest = '';
    child.stdout.on('data', (d: Buffer) => {
      const s = d.toString('utf8');
      stdout += s;
      if (!onLine) return;
      const lines = (rest + s).split(/\r?\n/);
      rest = lines.pop() ?? '';
      lines.forEach(onLine);
    });
    child.stderr.on('data', (d: Buffer) => { stderr = (stderr + d.toString('utf8')).slice(-20000); });
    child.on('error', (e) => reject(new Error(`YouTube : outil introuvable ou bloqué (${e.message}).`)));
    child.on('close', (code) => { if (rest && onLine) onLine(rest); resolve({ code: code ?? 1, stdout, stderr }); });
  });
}

/** Version de yt-dlp (« 2026.11.20 »), ou null si l'outil ne démarre pas. */
async function versionOf(exe: string): Promise<string | null> {
  if (!fs.existsSync(exe)) return null;
  try {
    const r = await run(exe, ['--version']);
    return r.code === 0 ? r.stdout.trim() : null;
  } catch { return null; }
}

let toolReady: Promise<string> | null = null;

/**
 * Chemin de la copie de travail de yt-dlp : copiée depuis l'outil livré si elle manque
 * ou si l'app apporte une version plus récente (après une mise à jour de l'app).
 */
export function toolPath(): Promise<string> {
  toolReady ??= (async () => {
    const { bundled, toolDir } = cfg();
    const work = path.join(toolDir, 'yt-dlp.exe');
    const [mine, shipped] = await Promise.all([versionOf(work), versionOf(bundled)]);
    if (!shipped && !mine) throw new Error('YouTube : outil yt-dlp absent de l\'application.');
    if (shipped && (!mine || shipped > mine)) {
      fs.mkdirSync(toolDir, { recursive: true });
      fs.copyFileSync(bundled, work);
    }
    return work;
  })().catch((e) => { toolReady = null; throw e; });
  return toolReady;
}

/** Options communes : pas de configuration de l'utilisateur, FFmpeg de l'app, Node.js pour YouTube. */
function commonArgs(): string[] {
  const args = ['--no-config', '--no-playlist', '--ffmpeg-location', ffmpegPath()];
  const node = cfg().nodePath;
  if (node) args.push('--js-runtimes', `node:${node}`);
  return args;
}

/** Message d'erreur lisible depuis la sortie de yt-dlp. */
export function ytError(stderr: string): string {
  const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const err = lines.filter((l) => l.startsWith('ERROR:')).pop() ?? lines.pop() ?? 'échec.';
  const text = err.replace(/^ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?/, '');
  if (/Sign in to confirm/i.test(text)) return 'YouTube : vidéo réservée (connexion ou âge) : non téléchargeable.';
  if (/unavailable|private|removed/i.test(text)) return 'YouTube : vidéo indisponible ou privée.';
  return 'YouTube : ' + text.slice(0, 300) + ' (essayer « Mettre à jour l\'outil YouTube »)';
}

function checkUrl(url: string): void {
  if (typeof url !== 'string' || !isYoutubeUrl(url)) throw new Error('Lien YouTube non reconnu.');
}

export interface YoutubeInfo {
  title: string;
  /** Durée en secondes (absente pour un direct). */
  duration?: number;
  /** Adresse de la miniature (https). */
  thumbnail?: string;
}

/** Titre, durée et miniature d'une vidéo (sans la télécharger). */
export async function youtubeInfo(url: string): Promise<YoutubeInfo> {
  checkUrl(url);
  const r = await run(await toolPath(), [...commonArgs(), '-J', '--skip-download', '--', url]);
  if (r.code !== 0) throw new Error(ytError(r.stderr));
  const j = JSON.parse(r.stdout) as { title?: string; duration?: number; thumbnail?: string; is_live?: boolean };
  if (j.is_live) throw new Error('YouTube : direct en cours, non pris en charge.');
  return {
    title: j.title || 'Vidéo YouTube',
    duration: typeof j.duration === 'number' ? j.duration : undefined,
    thumbnail: typeof j.thumbnail === 'string' && j.thumbnail.startsWith('https://') ? j.thumbnail : undefined,
  };
}

/** Lit la progression d'une ligne « [download]  42.5% of … ». */
export function downloadPercent(line: string): number | undefined {
  const m = /^\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line);
  return m ? Number(m[1]) : undefined;
}

/** Vidéo MP4 (1080p au plus) : de préférence H.264 + AAC, lisibles partout ; sinon le meilleur disponible. */
const FORMAT = 'bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b';

interface Download { promise: Promise<string>; listeners: Set<(pct: number) => void> }
const downloads = new Map<string, Download>();

/**
 * Télécharge la vidéo (une seule fois par lien et par session) dans le dossier temporaire ; renvoie le fichier MP4.
 * onProgress : 0 à 100 (vidéo puis son).
 */
export function youtubeLocal(url: string, onProgress?: (pct: number) => void): Promise<string> {
  checkUrl(url);
  let d = downloads.get(url);
  if (!d) {
    const listeners = new Set<(pct: number) => void>();
    const promise = (async () => {
      const dir = path.join(cfg().cacheDir, crypto.createHash('sha1').update(url).digest('hex').slice(0, 16));
      const done = path.join(dir, 'video.mp4');
      if (fs.existsSync(done)) return done;
      fs.rmSync(dir, { recursive: true, force: true }); // reste d'un essai interrompu
      fs.mkdirSync(dir, { recursive: true });
      let phase = 0;
      const r = await run(await toolPath(), [
        ...commonArgs(), '--newline', '-f', FORMAT, '--merge-output-format', 'mp4', '--remux-video', 'mp4',
        '-o', path.join(dir, 'video.%(ext)s'), '--', url,
      ], (line) => {
        if (/^\[download\] Destination:/.test(line)) phase++;
        const pct = downloadPercent(line);
        // La vidéo pèse l'essentiel : 0 à 90 %, puis le son 90 à 100 %.
        if (pct !== undefined) listeners.forEach((l) => l(Math.min(99, Math.round(phase <= 1 ? pct * 0.9 : 90 + pct * 0.1))));
      });
      if (r.code !== 0 || !fs.existsSync(done)) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw new Error(r.code !== 0 ? ytError(r.stderr) : 'YouTube : vidéo téléchargée introuvable.');
      }
      return done;
    })();
    d = { promise, listeners };
    downloads.set(url, d);
    promise.catch(() => downloads.delete(url));
  }
  const entry = d;
  if (onProgress) {
    entry.listeners.add(onProgress);
    void entry.promise.finally(() => entry.listeners.delete(onProgress)).catch(() => undefined);
  }
  return entry.promise;
}

/** Version de l'outil YouTube utilisé. */
export async function youtubeToolVersion(): Promise<string> {
  return (await versionOf(await toolPath())) ?? 'inconnue';
}

/** Met à jour la copie de travail de yt-dlp (réparation quand YouTube change) ; renvoie un message. */
export async function updateYoutubeTool(): Promise<string> {
  const exe = await toolPath();
  const before = await versionOf(exe);
  const r = await run(exe, ['-U']);
  const after = await versionOf(exe);
  if (r.code !== 0 && after === before) throw new Error(ytError(r.stderr || r.stdout));
  return after && after !== before ? `Outil YouTube mis à jour : ${after}.` : `Outil YouTube déjà à jour (${after ?? before}).`;
}

/** Vide le dossier temporaire des vidéos (à la fermeture de l'app). */
export function clearYoutubeCache(): void {
  if (config) fs.rmSync(config.cacheDir, { recursive: true, force: true });
}
