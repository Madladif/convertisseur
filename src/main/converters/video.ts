// Vidéo par FFmpeg : passage d'une vidéo en MP4, image à un instant, cadence (images par seconde).
import fs from 'node:fs';
import type { Cut } from '../../shared/types';
import { checkCut, ffmpegError, parseDuration, progressReader, runFfmpeg } from './audio';

/** Durée et cadence d'une vidéo (fps absent si illisible). */
export async function videoInfo(file: string): Promise<{ duration?: number; fps?: number }> {
  const { stderr } = await runFfmpeg(['-hide_banner', '-nostdin', '-i', file]);
  const m = /Stream #\S+.*: Video:.*?(\d+(?:\.\d+)?) fps/.exec(stderr);
  return { duration: parseDuration(stderr), fps: m ? Number(m[1]) : undefined };
}

/**
 * Vidéo vers « output » (MP4 déjà réservé, remplacé) : sans passage, copie telle quelle ;
 * avec passage, réencodage H.264 / AAC pour couper à l'image près.
 */
export async function cutVideo(file: string, output: string, cut: Cut | undefined, onProgress: (pct: number) => void): Promise<void> {
  if (cut?.start === undefined && cut?.end === undefined) {
    fs.copyFileSync(file, output);
    return;
  }
  const { duration } = await videoInfo(file);
  const { start, length } = checkCut(cut, duration);
  const args = ['-hide_banner', '-nostdin', '-y'];
  if (start > 0) args.push('-ss', start.toFixed(3));
  args.push('-i', file);
  if (cut.end !== undefined && length !== undefined) args.push('-t', length.toFixed(3));
  args.push('-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', output);
  const { code, stderr } = await runFfmpeg(args, progressReader(length, onProgress));
  if (code !== 0) throw new Error(ffmpegError(stderr));
  if (!fs.existsSync(output) || fs.statSync(output).size === 0) throw new Error('FFmpeg : fichier vide (passage hors de la vidéo ?).');
}

/** Image de la vidéo à l'instant « at » (secondes), en PNG ou JPG, vers « output » (déjà réservé, remplacé). */
export async function grabFrame(file: string, output: string, at: number, format: 'png' | 'jpg'): Promise<void> {
  if (!Number.isFinite(at) || at < 0) throw new Error('Instant de l\'image invalide (format m:ss).');
  const { duration } = await videoInfo(file);
  if (duration !== undefined && at >= duration) throw new Error('L\'instant de l\'image dépasse la durée de la vidéo.');
  // Léger recul : l'image affichée à l'instant « at » est celle qui commence juste avant ou à cet instant.
  const args = ['-hide_banner', '-nostdin', '-y', '-ss', Math.max(0, at - 0.001).toFixed(3), '-i', file, '-map', '0:v:0', '-frames:v', '1', '-update', '1'];
  if (format === 'jpg') args.push('-q:v', '2');
  args.push('-f', 'image2', output);
  const { code, stderr } = await runFfmpeg(args);
  if (code !== 0) throw new Error(ffmpegError(stderr));
  if (!fs.existsSync(output) || fs.statSync(output).size === 0) throw new Error('FFmpeg : aucune image à cet instant.');
}
