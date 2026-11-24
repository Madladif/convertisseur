// Formats pris en charge et conversions possibles (partagé entre l'interface et le côté main).

export type ImageFormat = 'png' | 'jpg' | 'webp' | 'avif' | 'gif' | 'tiff' | 'bmp' | 'ico';
export type Target = ImageFormat | 'pdf' | 'txt' | 'md' | 'epub';
export type Kind = 'image' | 'txt' | 'md' | 'pdf';

/** Formats d'images proposés en sortie (SVG est accepté en entrée seulement). */
export const IMAGE_TARGETS: ImageFormat[] = ['png', 'jpg', 'webp', 'avif', 'gif', 'tiff', 'bmp', 'ico'];

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'tif', 'tiff', 'bmp', 'ico', 'svg'];

export const TARGET_LABEL: Record<Target, string> = {
  png: 'PNG', jpg: 'JPG', webp: 'WebP', avif: 'AVIF', gif: 'GIF', tiff: 'TIFF', bmp: 'BMP', ico: 'ICO',
  pdf: 'PDF', txt: 'Texte (.txt)', md: 'Markdown (.md)', epub: 'EPUB',
};

/** Extension du fichier de sortie. */
export const TARGET_EXT: Record<Target, string> = {
  png: 'png', jpg: 'jpg', webp: 'webp', avif: 'avif', gif: 'gif', tiff: 'tiff', bmp: 'bmp', ico: 'ico',
  pdf: 'pdf', txt: 'txt', md: 'md', epub: 'epub',
};

/** Extension (sans point, en minuscules) d'un chemin ou d'un nom de fichier. */
export function extOf(file: string): string {
  const m = /\.([^.\\/]+)$/.exec(file);
  return m ? m[1].toLowerCase() : '';
}

/** Famille d'un fichier d'après son extension ; null si non pris en charge. */
export function kindOf(file: string): Kind | null {
  const ext = extOf(file);
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (ext === 'txt') return 'txt';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'pdf') return 'pdf';
  return null;
}

/** Conversions possibles pour une famille de fichiers (la première est celle par défaut). */
export function targetsFor(kind: Kind): Target[] {
  switch (kind) {
    case 'image': return [...IMAGE_TARGETS];
    case 'txt': return ['pdf'];
    case 'md': return ['pdf', 'epub'];
    case 'pdf': return ['txt', 'md'];
  }
}

/** Nom de fichier sans son dossier ni son extension. */
export function baseName(file: string): string {
  const name = file.split(/[\\/]/).pop() ?? file;
  return name.replace(/\.[^.]*$/, '');
}
