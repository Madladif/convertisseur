// File de jobs : traite les conversions une par une, sans jamais écraser un fichier existant.
import fs from 'node:fs';
import path from 'node:path';
import { AUDIO_BITRATES, IMAGE_TARGETS, baseName, kindOf, outputExt, targetsFor, type ImageFormat } from '../shared/formats';
import { DEFAULT_OPTIONS, type ConvertOptions, type JobRequest, type JobUpdate } from '../shared/types';
import { convertAudio } from './converters/audio';
import { convertImage } from './converters/images';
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

/** Audio et vidéo : FFmpeg écrit directement dans un fichier réservé (supprimé en cas d'échec). */
async function convertToFile(job: JobRequest, outputDir: string, options: ConvertOptions, onProgress: (pct: number) => void): Promise<string> {
  const output = writeUnique(outputDir, baseName(job.file), outputExt(job.file, job.target));
  try {
    const bitrate = AUDIO_BITRATES.includes(options.audio?.bitrate) ? options.audio.bitrate : DEFAULT_OPTIONS.audio.bitrate;
    await convertAudio(job.file, job.target, output, bitrate, Array.isArray(job.cuts) ? job.cuts : undefined, onProgress);
    return output;
  } catch (e) {
    fs.rmSync(output, { force: true });
    throw e;
  }
}

/** Contrôles communs avant une conversion ; renvoie la famille du fichier. */
function check(job: JobRequest) {
  const kind = kindOf(job.file);
  if (!kind) throw new Error('Type de fichier non pris en charge.');
  if (!targetsFor(kind).includes(job.target)) throw new Error('Conversion non disponible pour ce fichier.');
  if (!fs.existsSync(job.file)) throw new Error('Fichier introuvable.');
  return kind;
}

/** Produit le contenu converti d'un fichier (familles converties en mémoire). */
async function convert(job: JobRequest, options: ConvertOptions, onProgress: (pct: number) => void): Promise<Buffer | string> {
  const kind = check(job);
  switch (kind) {
    case 'image':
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
  if (kind === 'audio' || kind === 'video') return convertToFile(job, outputDir, options, onProgress);
  const data = await convert(job, options, onProgress);
  return writeUnique(outputDir, baseName(job.file), outputExt(job.file, job.target), data);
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
        const output = await runJob(job, outputDir, options, (pct) => emit({ id: job.id, status: 'running', progress: pct }));
        emit({ id: job.id, status: 'done', progress: 100, output, outputSize: fs.statSync(output).size });
      } catch (e) {
        emit({ id: job.id, status: 'error', progress: 0, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
}
