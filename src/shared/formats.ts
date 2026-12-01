// Formats pris en charge et conversions possibles (partagé entre l'interface et le côté main).

export type ImageFormat = 'png' | 'jpg' | 'webp' | 'avif' | 'gif' | 'tiff' | 'bmp' | 'ico';
/** « same » : même format que l'entrée (découpe audio sans réencodage). */
export type Target = ImageFormat | 'pdf' | 'txt' | 'md' | 'epub' | 'mp3' | 'mp4' | 'same';
/** youtube : lien YouTube collé (la ligne porte l'adresse à la place d'un chemin). */
export type Kind = 'image' | 'txt' | 'md' | 'pdf' | 'epub' | 'audio' | 'video' | 'youtube';

/** Formats d'images proposés en sortie (SVG est accepté en entrée seulement). */
export const IMAGE_TARGETS: ImageFormat[] = ['png', 'jpg', 'webp', 'avif', 'gif', 'tiff', 'bmp', 'ico'];

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'tif', 'tiff', 'bmp', 'ico', 'svg'];
export const AUDIO_EXT = ['mp3', 'wav', 'flac', 'ogg', 'oga', 'm4a', 'aac', 'opus', 'wma'];
export const VIDEO_EXT = ['mp4', 'mkv', 'mov', 'avi'];

/** Toutes les extensions acceptées en entrée (boîte « Ajouter des fichiers »). */
export const INPUT_EXT = [...IMAGE_EXT, 'txt', 'md', 'markdown', 'pdf', 'epub', ...AUDIO_EXT, ...VIDEO_EXT];

/** Débits MP3 proposés (kbit/s). */
export const AUDIO_BITRATES = [96, 128, 192, 256, 320];

export const TARGET_LABEL: Record<Target, string> = {
  png: 'PNG', jpg: 'JPG', webp: 'WebP', avif: 'AVIF', gif: 'GIF', tiff: 'TIFF', bmp: 'BMP', ico: 'ICO',
  pdf: 'PDF', txt: 'Texte (.txt)', md: 'Markdown (.md)', epub: 'EPUB', mp3: 'MP3', mp4: 'Vidéo MP4', same: 'Même format',
};

/** Extension du fichier de sortie (« same » : celle de l'entrée, voir outputExt). */
export const TARGET_EXT: Record<Exclude<Target, 'same'>, string> = {
  png: 'png', jpg: 'jpg', webp: 'webp', avif: 'avif', gif: 'gif', tiff: 'tiff', bmp: 'bmp', ico: 'ico',
  pdf: 'pdf', txt: 'txt', md: 'md', epub: 'epub', mp3: 'mp3', mp4: 'mp4',
};

/** Extension (sans point, en minuscules) d'un chemin ou d'un nom de fichier. */
export function extOf(file: string): string {
  const m = /\.([^.\\/]+)$/.exec(file);
  return m ? m[1].toLowerCase() : '';
}

/** Extension du fichier produit par une conversion. */
export function outputExt(file: string, target: Target): string {
  return target === 'same' ? extOf(file) : TARGET_EXT[target];
}

/** Famille d'un fichier d'après son extension ; null si non pris en charge. */
export function kindOf(file: string): Kind | null {
  if (isYoutubeUrl(file)) return 'youtube';
  const ext = extOf(file);
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (ext === 'txt') return 'txt';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'epub') return 'epub';
  if (AUDIO_EXT.includes(ext)) return 'audio';
  if (VIDEO_EXT.includes(ext)) return 'video';
  return null;
}

/** Conversions possibles pour une famille de fichiers (la première est celle par défaut). Vide : aperçu seulement. */
export function targetsFor(kind: Kind): Target[] {
  switch (kind) {
    case 'image': return [...IMAGE_TARGETS, 'pdf'];
    case 'txt': return ['pdf'];
    case 'md': return ['pdf', 'epub'];
    case 'pdf': return ['txt', 'md'];
    case 'epub': return [];
    case 'audio': return ['mp3', 'same'];
    case 'video': return ['mp3'];
    case 'youtube': return ['mp4', 'mp3', 'png', 'jpg'];
  }
}

/** Lien d'une vidéo YouTube (youtube.com, m.youtube.com, music.youtube.com, youtu.be), en https. */
export function isYoutubeUrl(text: string): boolean {
  return /^https:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)\/\S+$/i.test(text.trim());
}

/** Nom de fichier propre à partir d'un titre (caractères interdits par Windows retirés). */
export function safeFileName(title: string): string {
  const s = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return s.slice(0, 120) || 'video';
}

/** Nom de fichier sans son dossier ni son extension. */
export function baseName(file: string): string {
  const name = file.split(/[\\/]/).pop() ?? file;
  return name.replace(/\.[^.]*$/, '');
}

/**
 * Lit un temps saisi : « 1:30 », « 01:02:03 », « 90 », « 1:30,5 ».
 * Vide : undefined (pas de borne). Invalide : NaN.
 */
export function parseTime(text: string): number | undefined {
  const s = text.trim().replace(',', '.');
  if (!s) return undefined;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) return NaN;
  const parts = s.split(':').map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Écrit une durée en « m:ss » ou « h:mm:ss » ; precise : dixièmes si besoin (« 1:30,5 », relu par parseTime). */
export function formatTime(seconds: number, precise = false): string {
  if (precise) {
    const tenths = Math.max(0, Math.round(seconds * 10));
    return formatTime(Math.floor(tenths / 10)) + (tenths % 10 ? ',' + (tenths % 10) : '');
  }
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Instant au centième : « 1:23,45 » (image d'une vidéo ; relu par parseTime). */
export function formatInstant(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  return `${formatTime(Math.floor(cs / 100))},${String(cs % 100).padStart(2, '0')}`;
}
