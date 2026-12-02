// File de jobs : traite les conversions une par une, sans jamais écraser un fichier existant.
import fs from 'node:fs';
import path from 'node:path';
import {
  AUDIO_BITRATES, IMAGE_TARGETS, baseName, formatTime, kindOf, outputExt, safeFileName, targetsFor, type ImageFormat,
} from '../shared/formats';
import { DEFAULT_OPTIONS, type ConvertOptions, type JobRequest, type JobUpdate } from '../shared/types';
import { convertAudio } from './converters/audio';
import { imageToPdf } from './converters/imageToPdf';
import { convertImage } from './converters/images';
import { cutVideo, grabFrame } from './converters/video';
import { youtubeLocal } from './converters/youtube';
import { mdToEpub } from './converters/mdToEpub';
import { pdfToText } from './converters/pdfToText';
import { textToPdf } from './converters/textToPdf';

/**
 * Réserve un nom libre : « nom.ext », puis « nom (2).ext », « nom (3).ext »…
 * Le fichier est créé avec ce contenu (vide par défaut) ; renvoie son chemin.
 */
export function writeUnique(dir: string, base: string, ext: string, data: Buffer | string = ''): string {
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 1; i < 10000; i++) {
    const name = i === 1 ? `${base}.${ext}` : `${base} (${i}).${ext}`;
    const full = path.join(dir, name);
    try {
      fs.writeFileSync(full, data, { flag: 'wx' }); // « wx » : échoue si le fichier existe déjà
      return full;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  throw new Error('Impossible de trouver un nom de fichier libre.');
}

/** FFmpeg écrit directement dans un fichier réservé ; il est supprimé en cas d'échec. */
async function toFile(outputDir: string, base: string, ext: string, write: (output: string) => Promise<void>): Promise<string> {
  const output = writeUnique(outputDir, base, ext);
  try {
    await write(output);
    return output;
  } catch (e) {
    fs.rmSync(output, { force: true });
    throw e;
  }
}

const bitrateOf = (options: ConvertOptions) =>
  AUDIO_BITRATES.includes(options.audio?.bitrate) ? options.audio.bitrate : DEFAULT_OPTIONS.audio.bitrate;
const cutsOf = (job: JobRequest) => (Array.isArray(job.cuts) ? job.cuts : undefined);
/** Nom du fichier de sortie : titre donné (YouTube) ou nom du fichier d'entrée. */
const baseOf = (job: JobRequest) => (typeof job.name === 'string' && job.name.trim() ? safeFileName(job.name) : baseName(job.file));

/**
 * YouTube : la vidéo est téléchargée (0 à 80 %), puis convertie depuis le dossier temporaire.
 * MP4 (un passage au plus), MP3 (passages de l'éditeur), image PNG / JPG à un instant.
 */
async function convertYoutube(job: JobRequest, outputDir: string, options: ConvertOptions, onProgress: (pct: number) => void): Promise<string> {
  const local = await youtubeLocal(job.file, (p) => onProgress(Math.round(p * 0.8)));
  const after = (p: number) => onProgress(80 + Math.round(p * 0.2));
  const base = baseOf(job);
  switch (job.target) {
    case 'mp3':
      return toFile(outputDir, base, 'mp3', (out) => convertAudio(local, 'mp3', out, bitrateOf(options), cutsOf(job), after));
    case 'mp4': {
      const cuts = (cutsOf(job) ?? []).filter((c) => c.start !== undefined || c.end !== undefined);
      if (cuts.length > 1) throw new Error('Vidéo MP4 : un seul passage (début / fin).');
      return toFile(outputDir, base, 'mp4', (out) => cutVideo(local, out, cuts[0], after));
    }
    case 'png':
    case 'jpg': {
      const at = typeof job.at === 'number' ? job.at : 0;
      const target = job.target;
      // L'instant dans le nom : plusieurs images d'une même vidéo restent faciles à distinguer.
      return toFile(outputDir, `${base} - ${formatTime(at).replace(/:/g, '.')}`, target, (out) => grabFrame(local, out, at, target));
    }
    default: throw new Error('Conversion non disponible pour cette vidéo.');
  }
}

/** Contrôles communs avant une conversion ; renvoie la famille du fichier. */
function check(job: JobRequest) {
  const kind = kindOf(job.file);
  if (!kind) throw new Error('Type de fichier non pris en charge.');
  if (!targetsFor(kind).includes(job.target)) throw new Error('Conversion non disponible pour ce fichier.');
  if (kind !== 'youtube' && !fs.existsSync(job.file)) throw new Error('Fichier introuvable.');
  return kind;
}

/** Produit le contenu converti d'un fichier (familles converties en mémoire). */
async function convert(job: JobRequest, options: ConvertOptions, onProgress: (pct: number) => void): Promise<Buffer | string> {
  const kind = check(job);
  switch (kind) {
    case 'image':
      if (job.target === 'pdf') return imageToPdf(job.file, options.pdf.marginMm);
      if (!IMAGE_TARGETS.includes(job.target as ImageFormat)) throw new Error('Format de sortie inconnu.');
      return convertImage(job.file, job.target as ImageFormat, options.resize);
    case 'txt': return textToPdf(job.file, false, options.pdf.marginMm);
    case 'md':
      return job.target === 'epub'
        ? mdToEpub(job.file, options.epub, baseName(job.file))
        : textToPdf(job.file, true, options.pdf.marginMm);
    case 'pdf': return pdfToText(job.file, job.target === 'md', onProgress);
    default: throw new Error('Conversion non disponible pour ce fichier.');
  }
}

/** Convertit un job et renvoie le chemin du fichier créé. */
export async function runJob(job: JobRequest, outputDir: string, options: ConvertOptions, onProgress: (pct: number) => void): Promise<string> {
  const kind = check(job);
  if (kind === 'youtube') return convertYoutube(job, outputDir, options, onProgress);
  if (kind === 'audio' || kind === 'video') {
    return toFile(outputDir, baseOf(job), outputExt(job.file, job.target),
      (out) => convertAudio(job.file, job.target, out, bitrateOf(options), cutsOf(job), onProgress));
  }
  const data = await convert(job, options, onProgress);
  return writeUnique(outputDir, baseOf(job), outputExt(job.file, job.target), data);
}

/** Réglages d'une ligne (complétés par ceux du lot) ; sans réglages propres : ceux du lot. */
function mergeOptions(base: ConvertOptions, own?: Partial<ConvertOptions>): ConvertOptions {
  if (!own) return base;
  return {
    resize: { ...base.resize, ...own.resize }, pdf: { ...base.pdf, ...own.pdf },
    epub: { ...base.epub, ...own.epub }, audio: { ...base.audio, ...own.audio },
  };
}

export class JobRunner {
  private cancelled = false;

  cancel(): void { this.cancelled = true; }

  async run(jobs: JobRequest[], outputDir: string, options: ConvertOptions, emit: (u: JobUpdate) => void): Promise<void> {
    this.cancelled = false;
    for (const job of jobs) emit({ id: job.id, status: 'queued', progress: 0 });
    for (const job of jobs) {
      if (this.cancelled) { emit({ id: job.id, status: 'cancelled', progress: 0 }); continue; }
      emit({ id: job.id, status: 'running', progress: 0 });
      try {
        const output = await runJob(job, outputDir, mergeOptions(options, job.options), (pct) => emit({ id: job.id, status: 'running', progress: pct }));
        emit({ id: job.id, status: 'done', progress: 100, output, outputSize: fs.statSync(output).size });
      } catch (e) {
        emit({ id: job.id, status: 'error', progress: 0, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
}
