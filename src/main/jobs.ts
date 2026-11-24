// File de jobs : traite les conversions une par une, sans jamais écraser un fichier existant.
import fs from 'node:fs';
import path from 'node:path';
import { IMAGE_TARGETS, TARGET_EXT, baseName, kindOf, targetsFor, type ImageFormat, type Target } from '../shared/formats';
import type { ConvertOptions, JobRequest, JobUpdate } from '../shared/types';
import { convertImage } from './converters/images';
import { mdToEpub } from './converters/mdToEpub';
import { pdfToText } from './converters/pdfToText';
import { textToPdf } from './converters/textToPdf';

/** Écrit le fichier sous un nom libre : « nom.ext », puis « nom (2).ext », « nom (3).ext »… Renvoie le chemin créé. */
export function writeUnique(dir: string, base: string, ext: string, data: Buffer | string): string {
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

/** Produit le contenu converti d'un fichier. */
async function convert(job: JobRequest, options: ConvertOptions, onProgress: (pct: number) => void): Promise<Buffer | string> {
  const kind = kindOf(job.file);
  if (!kind) throw new Error('Type de fichier non pris en charge.');
  if (!targetsFor(kind).includes(job.target)) throw new Error('Conversion non disponible pour ce fichier.');
  if (!fs.existsSync(job.file)) throw new Error('Fichier introuvable.');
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
  }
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
        const data = await convert(job, options, (pct) => emit({ id: job.id, status: 'running', progress: pct }));
        const output = writeUnique(outputDir, baseName(job.file), TARGET_EXT[job.target as Target], data);
        emit({ id: job.id, status: 'done', progress: 100, output, outputSize: fs.statSync(output).size });
      } catch (e) {
        emit({ id: job.id, status: 'error', progress: 0, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
}
