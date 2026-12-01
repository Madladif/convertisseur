// Audio et vidéo par FFmpeg (embarqué) : MP3 au débit choisi, ou même format sans réencodage ;
// extraction d'un ou plusieurs passages (mis bout à bout) ; onde pour l'éditeur de découpe.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import type { Target } from '../../shared/formats';
import type { Cut } from '../../shared/types';

/** Chemin de ffmpeg.exe ; dans l'app installée, il est hors de l'archive asar (asarUnpack). */
export function ffmpegPath(): string {
  const p = ffmpegStatic as unknown as string | null;
  if (!p) throw new Error('FFmpeg introuvable.');
  return p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}

interface RunResult { code: number; stderr: string }

/** Lance FFmpeg ; onStdout reçoit la sortie standard (progression). */
export function runFfmpeg(args: string[], onStdout?: (chunk: string) => void): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), args, { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-20000); });
    child.stdout.on('data', (d: Buffer) => onStdout?.(d.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stderr }));
  });
}

/** Lit « Duration: 00:03:12.45 » dans le texte de FFmpeg. */
export function parseDuration(text: string): number | undefined {
  const m = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(text);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : undefined;
}

/** Infos d'un fichier audio ou vidéo : durée, présence de son. */
export async function probe(file: string): Promise<{ duration?: number; hasAudio: boolean }> {
  const { stderr } = await runFfmpeg(['-hide_banner', '-nostdin', '-i', file]); // sans sortie : FFmpeg décrit l'entrée puis s'arrête
  return { duration: parseDuration(stderr), hasAudio: /Stream #\S+.*: Audio:/.test(stderr) };
}

/** Vérifie le passage et renvoie sa durée (ou celle qui reste). */
export function checkCut(cut: Cut | undefined, duration: number | undefined): { start: number; length?: number } {
  const start = cut?.start ?? 0;
  const end = cut?.end;
  if (!Number.isFinite(start) || start < 0 || (end !== undefined && !Number.isFinite(end))) throw new Error('Passage : temps invalide (format m:ss).');
  if (end !== undefined && end <= start) throw new Error('Passage : la fin doit être après le début.');
  if (duration !== undefined && start >= duration) throw new Error('Passage : le début dépasse la durée du fichier.');
  const stop = end !== undefined && duration !== undefined ? Math.min(end, duration) : end ?? duration;
  return { start, length: stop !== undefined ? stop - start : undefined };
}

/** Dernières lignes utiles de FFmpeg, pour un message d'erreur. */
export function ffmpegError(stderr: string): string {
  const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return 'FFmpeg : ' + (lines.slice(-2).join(' ').slice(0, 300) || 'échec de la conversion.');
}

interface Part { start: number; length: number }

/** Vérifie plusieurs passages : bornés, triés, sans chevauchement. */
export function checkCuts(cuts: Cut[], duration: number | undefined): Part[] {
  const parts = cuts.map((c) => {
    const p = checkCut(c, duration);
    if (p.length === undefined) throw new Error('Passage : fin inconnue (durée du fichier illisible).');
    return { start: p.start, length: p.length };
  }).sort((a, b) => a.start - b.start);
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].start < parts[i - 1].start + parts[i - 1].length - 0.001) throw new Error('Passages : des zones se chevauchent.');
  }
  return parts;
}

/** Progression lue dans « out_time_us=… », rapportée à une durée de sortie. */
export function progressReader(length: number | undefined, onProgress: (pct: number) => void) {
  return (chunk: string) => {
    const m = /out_time_us=(\d+)/.exec(chunk.split('\n').reverse().join('\n'));
    if (m && length) onProgress(Math.min(99, Math.round((Number(m[1]) / 1e6 / length) * 100)));
  };
}

/** Plusieurs passages mis bout à bout : MP3 (filtre concat, coupes exactes) ou même format (copie, coupes à la trame près). */
async function convertParts(file: string, target: Target, output: string, bitrate: number, parts: Part[], onProgress: (pct: number) => void): Promise<void> {
  if (target === 'mp3') {
    const trims = parts.map((p, i) => `[0:a:0]atrim=start=${p.start.toFixed(3)}:end=${(p.start + p.length).toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
    const filter = `${trims.join(';')};${parts.map((_, i) => `[a${i}]`).join('')}concat=n=${parts.length}:v=0:a=1[out]`;
    const total = parts.reduce((acc, p) => acc + p.length, 0);
    const { code, stderr } = await runFfmpeg(
      ['-hide_banner', '-nostdin', '-y', '-i', file, '-filter_complex', filter, '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', `${bitrate}k`, '-progress', 'pipe:1', '-nostats', output],
      progressReader(total, onProgress));
    if (code !== 0) throw new Error(ffmpegError(stderr));
    return;
  }
  if (target !== 'same') throw new Error('Format de sortie inconnu.');
  // Sans réencodage : chaque morceau copié à part, puis recollés (concat).
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'convertisseur-'));
  try {
    const ext = path.extname(output);
    const files: string[] = [];
    for (const [i, p] of parts.entries()) {
      const f = path.join(tmp, `morceau${i}${ext}`);
      const r = await runFfmpeg(['-hide_banner', '-nostdin', '-y', '-ss', p.start.toFixed(3), '-i', file, '-t', p.length.toFixed(3), '-map', '0:a:0', '-c', 'copy', f]);
      if (r.code !== 0) throw new Error(ffmpegError(r.stderr));
      files.push(f);
      onProgress(Math.round(((i + 1) / (parts.length + 1)) * 100));
    }
    const list = path.join(tmp, 'liste.txt');
    fs.writeFileSync(list, files.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
    const r = await runFfmpeg(['-hide_banner', '-nostdin', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', output]);
    if (r.code !== 0) throw new Error(ffmpegError(r.stderr));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Onde d'un fichier : crête (0 à 255) de chaque tranche de temps, son ramené en mono.
 * Jusqu'à 100 tranches par seconde, 200 000 au plus (fichiers longs).
 */
export function audioPeaks(file: string, duration: number): Promise<{ peaks: Uint8Array; perSecond: number }> {
  const rate = 8000;
  const wanted = Math.max(1, Math.min(100, Math.floor(200000 / Math.max(1, duration))));
  const bucket = Math.max(1, Math.round(rate / wanted));
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), ['-hide_banner', '-nostdin', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1'], { windowsHide: true });
    const out: number[] = [];
    let max = 0, count = 0, stderr = '';
    let rest: Buffer | null = null; // octet isolé entre deux paquets
    child.stderr.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-20000); });
    child.stdout.on('data', (d: Buffer) => {
      const buf: Buffer = rest ? Buffer.concat([rest, d]) : d;
      const n = buf.length - (buf.length % 2);
      for (let i = 0; i < n; i += 2) {
        const v = Math.abs(buf.readInt16LE(i));
        if (v > max) max = v;
        if (++count === bucket) { out.push(max); max = 0; count = 0; }
      }
      rest = n < buf.length ? buf.subarray(n) : null;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (count) out.push(max);
      if (code !== 0 && !out.length) { reject(new Error(ffmpegError(stderr))); return; }
      resolve({ peaks: Uint8Array.from(out, (v) => Math.min(255, Math.round((v / 32768) * 255))), perSecond: rate / bucket });
    });
  });
}

/**
 * Convertit (ou découpe) un fichier audio ou vidéo vers « output » (fichier déjà réservé, il est remplacé).
 * mp3 : réencodage au débit donné ; same : copie du flux, sans perte.
 * Plusieurs passages : mis bout à bout dans un seul fichier.
 */
export async function convertAudio(
  file: string, target: Target, output: string, bitrate: number, cuts: Cut[] | undefined, onProgress: (pct: number) => void,
): Promise<void> {
  const info = await probe(file);
  if (!info.hasAudio) throw new Error('Ce fichier ne contient pas de son.');
  const list = (cuts ?? []).filter((c) => c.start !== undefined || c.end !== undefined);
  if (list.length > 1) {
    await convertParts(file, target, output, bitrate, checkCuts(list, info.duration), onProgress);
    if (!fs.existsSync(output) || fs.statSync(output).size === 0) throw new Error('FFmpeg : fichier vide (passages hors du fichier ?).');
    return;
  }
  const cut = list[0];
  const { start, length } = checkCut(cut, info.duration);
  const cutting = start > 0 || (cut?.end !== undefined);
  if (target === 'same' && !cutting) throw new Error('Même format : indique un passage à extraire (début et/ou fin).');

  const args = ['-hide_banner', '-nostdin', '-y'];
  if (start > 0) args.push('-ss', start.toFixed(3));
  args.push('-i', file);
  if (cut?.end !== undefined && length !== undefined) args.push('-t', length.toFixed(3));
  if (target === 'mp3') args.push('-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', `${bitrate}k`);
  else if (target === 'same') args.push('-c', 'copy');
  else throw new Error('Format de sortie inconnu.');
  args.push('-progress', 'pipe:1', '-nostats', output);

  // Progression rapportée à la durée du passage.
  const { code, stderr } = await runFfmpeg(args, progressReader(length, onProgress));
  if (code !== 0) throw new Error(ffmpegError(stderr));
  if (!fs.existsSync(output) || fs.statSync(output).size === 0) throw new Error('FFmpeg : fichier vide (passage hors du fichier ?).');
}
