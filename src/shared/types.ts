// Types échangés entre l'interface et le côté main (IPC).
import type { Target } from './formats';

export interface ResizeOptions {
  mode: 'none' | 'px' | 'percent';
  /** Largeur en pixels (mode px). 0 ou absent = non fixée. */
  width?: number;
  /** Hauteur en pixels (mode px). 0 ou absent = non fixée. */
  height?: number;
  /** Pourcentage de la taille d'origine (mode percent). */
  percent?: number;
  /** Ratio verrouillé : l'image n'est jamais déformée. */
  lock: boolean;
}

export interface PdfOptions {
  /** Marges de la page A4, en millimètres. */
  marginMm: number;
}

export interface EpubOptions {
  /** Vide = premier titre du document, sinon nom du fichier. */
  title: string;
  author: string;
  /** Code de langue (fr, en…). */
  language: string;
  /** Chemin d'une image de couverture (facultatif). */
  cover: string;
}

export interface AudioOptions {
  /** Débit MP3 en kbit/s. */
  bitrate: number;
}

export interface ConvertOptions {
  resize: ResizeOptions;
  pdf: PdfOptions;
  epub: EpubOptions;
  audio: AudioOptions;
}

export const DEFAULT_OPTIONS: ConvertOptions = {
  resize: { mode: 'none', width: 0, height: 0, percent: 100, lock: true },
  pdf: { marginMm: 20 },
  epub: { title: '', author: '', language: 'fr', cover: '' },
  audio: { bitrate: 192 },
};

/** Passage à extraire d'un audio, en secondes (borne absente = début ou fin du fichier). */
export interface Cut {
  start?: number;
  end?: number;
}

export interface JobRequest {
  id: string;
  file: string;
  target: Target;
  /** Audio et vidéo : passage à extraire (propre à chaque ligne). */
  cut?: Cut;
}

export interface RunRequest {
  jobs: JobRequest[];
  outputDir: string;
  options: ConvertOptions;
}

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export interface JobUpdate {
  id: string;
  status: JobStatus;
  /** 0 à 100. */
  progress: number;
  /** Fichier créé (quand terminé). */
  output?: string;
  /** Poids du fichier créé, en octets. */
  outputSize?: number;
  error?: string;
}

/** Infos sur un fichier en entrée. */
export interface FileInfo {
  /** Poids en octets (0 si introuvable). */
  size: number;
  /** Miniature (image en data URL), absente si non disponible. */
  thumb?: string;
  /** Audio et vidéo : durée en secondes (absente si illisible). */
  duration?: number;
}

/** EPUB ouvert dans la fenêtre d'aperçu. */
export interface EpubData {
  /** Nom du fichier (titre de secours). */
  name: string;
  /** Contenu brut du fichier .epub. */
  data: Uint8Array;
}

export interface UpdateInfoDto {
  current: string;
  folder: string;
  available: { version: string } | null;
  canInstall: boolean;
}

/** Ce que le preload expose à l'interface (window.api). */
export interface Api {
  pickFiles(): Promise<string[]>;
  pickFolder(): Promise<string | null>;
  pickCover(): Promise<string | null>;
  defaultOutputDir(): Promise<string>;
  pathOf(file: File): string;
  run(req: RunRequest): Promise<void>;
  cancel(): Promise<void>;
  open(file: string): Promise<void>;
  trash(file: string): Promise<boolean>;
  info(file: string, thumb: boolean): Promise<FileInfo>;
  /** Ouvre un EPUB dans une fenêtre d'aperçu. */
  preview(file: string): Promise<void>;
  /** Fenêtre d'aperçu : l'EPUB qu'elle doit afficher. */
  previewData(): Promise<EpubData>;
  onJobUpdate(cb: (u: JobUpdate) => void): () => void;
  updateInfo(): Promise<UpdateInfoDto>;
  updateInstall(): Promise<void>;
}
