// Audio et vidéo par FFmpeg (embarqué) : MP3 au débit choisi, ou même format sans réencodage ; extraction d'un passage.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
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
function runFfmpeg(args: string[], onStdout?: (chunk: string) => void): Promise<RunResult> {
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
function ffmpegError(stderr: string): string {
  const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return 'FFmpeg : ' + (lines.slice(-2).join(' ').slice(0, 300) || 'échec de la conversion.');
}

/**
 * Convertit (ou découpe) un fichier audio ou vidéo vers « output » (fichier déjà réservé, il est remplacé).
 * mp3 : réencodage au débit donné ; same : copie du flux, sans perte.
 */
export async function convertAudio(
  file: string, target: Target, output: string, bitrate: number, cut: Cut | undefined, onProgress: (pct: number) => void,
): Promise<void> {
  const info = await probe(file);
  if (!info.hasAudio) throw new Error('Ce fichier ne contient pas de son.');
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

  // Progression : « out_time_us=… » rapporté à la durée du passage.
  const { code, stderr } = await runFfmpeg(args, (chunk) => {
    const m = /out_time_us=(\d+)/.exec(chunk.split('\n').reverse().join('\n'));
    if (m && length) onProgress(Math.min(99, Math.round((Number(m[1]) / 1e6 / length) * 100)));
  });
  if (code !== 0) throw new Error(ffmpegError(stderr));
  if (!fs.existsSync(output) || fs.statSync(output).size === 0) throw new Error('FFmpeg : fichier vide (passage hors du fichier ?).');
}
