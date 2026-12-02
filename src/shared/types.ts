// Types échangés entre l'interface et le côté main (IPC).
import type { AudioEdit } from './audioEdit';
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
  /** Audio et vidéo : passages gardés, mis bout à bout (propres à chaque ligne ; absent = tout le fichier). */
  cuts?: Cut[];
  /** Nom du fichier de sortie, sans extension (YouTube : titre de la vidéo ; absent = nom du fichier d'entrée). */
  name?: string;
  /** YouTube vers image : instant de l'image, en secondes (absent = début de la vidéo). */
  at?: number;
  /** Réglages propres à la ligne (absent = réglages du lot). */
  options?: ConvertOptions;
}

/** Ouverture de l'éditeur de découpe pour une ligne de la liste. */
export interface EditorOpen {
  /** Ligne de la liste (le résultat lui revient). */
  id: string;
  /** Chemin du fichier, ou lien YouTube (la vidéo est d'abord téléchargée). */
  file: string;
  /** Titre affiché (YouTube) ; absent = nom du fichier. */
  name?: string;
  edit: AudioEdit;
}

/** Ouverture de la fenêtre « Choisir l'image » d'une ligne YouTube. */
export interface FrameOpen {
  id: string;
  url: string;
  name: string;
  /** Instant de départ, en secondes. */
  at: number;
}

/** Ce que reçoit la fenêtre « Choisir l'image ». */
export interface FrameData {
  name: string;
  /** Vidéo téléchargée (dossier temporaire). */
  file: string;
  duration: number;
  /** Images par seconde (pas « image par image »). */
  fps: number;
  at: number;
}

/** Instant choisi, renvoyé à la fenêtre principale. */
export interface FrameResult {
  id: string;
  at: number;
}

/** Infos d'une vidéo YouTube pour sa ligne. */
export interface YoutubeInfoDto {
  title: string;
  duration?: number;
  /** Miniature (data URL). */
  thumb?: string;
}

/** Ce que reçoit la fenêtre de l'éditeur. */
export interface EditorData {
  name: string;
  file: string;
  /** Durée en secondes. */
  duration: number;
  /** Onde : crête de chaque tranche (0 à 255). */
  peaks: Uint8Array;
  /** Nombre de tranches par seconde. */
  peaksPerSecond: number;
  edit: AudioEdit;
}

/** Découpe validée dans l'éditeur, renvoyée à la fenêtre principale. */
export interface EditorResult {
  id: string;
  edit: AudioEdit;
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
  /** Ouvre l'éditeur de découpe d'une ligne audio ou vidéo. */
  openEditor(req: EditorOpen): Promise<void>;
  /** Fenêtre de l'éditeur : fichier, onde et découpe de départ. */
  editorData(): Promise<EditorData>;
  /** Fenêtre de l'éditeur : valide la découpe (la fenêtre se ferme). */
  editorApply(edit: AudioEdit): Promise<void>;
  /** Fenêtre principale : découpe validée dans un éditeur. */
  onEditorResult(cb: (r: EditorResult) => void): () => void;
  onJobUpdate(cb: (u: JobUpdate) => void): () => void;
  /** Titre, durée et miniature d'une vidéo YouTube. */
  youtubeInfo(url: string): Promise<YoutubeInfoDto>;
  /** Version de l'outil YouTube (yt-dlp). */
  youtubeToolVersion(): Promise<string>;
  /** Met à jour l'outil YouTube ; renvoie un message. */
  youtubeUpdate(): Promise<string>;
  /** Ouvre la fenêtre « Choisir l'image » d'une ligne YouTube. */
  openFrame(req: FrameOpen): Promise<void>;
  /** Fenêtre « Choisir l'image » : vidéo téléchargée et instant de départ. */
  frameData(): Promise<FrameData>;
  /** Fenêtre « Choisir l'image » : valide l'instant (la fenêtre se ferme). */
  frameApply(at: number): Promise<void>;
  /** Fenêtre principale : instant choisi dans une fenêtre « Choisir l'image ». */
  onFrameResult(cb: (r: FrameResult) => void): () => void;
  /** Fenêtres secondaires : progression du téléchargement de la vidéo YouTube (0 à 100). */
  onDownloadProgress(cb: (pct: number) => void): () => void;
  updateInfo(): Promise<UpdateInfoDto>;
  updateInstall(): Promise<void>;
}
