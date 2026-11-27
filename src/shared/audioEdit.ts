// Découpe audio faite dans l'éditeur : zones sélectionnées sur l'onde, gardées ou supprimées.
// Partagé entre l'interface (éditeur, liste) et les tests.

/** Plage de temps en secondes. */
export interface Zone {
  start: number;
  end: number;
}

/** « keep » : on garde les zones ; « delete » : on les supprime (on garde le reste). */
export type EditMode = 'keep' | 'delete';

/** Découpe d'une ligne audio ou vidéo. */
export interface AudioEdit {
  mode: EditMode;
  zones: Zone[];
}

/** Zone plus courte que ceci (secondes) : ignorée. */
export const MIN_ZONE = 0.05;

/** Zones bornées à la durée, triées, sans chevauchement (zones qui se touchent fusionnées). */
export function normalizeZones(zones: Zone[], duration: number): Zone[] {
  const sorted = zones
    .map((z) => ({ start: Math.max(0, Math.min(z.start, z.end)), end: Math.min(duration, Math.max(z.start, z.end)) }))
    .filter((z) => z.end - z.start >= MIN_ZONE)
    .sort((a, b) => a.start - b.start);
  const out: Zone[] = [];
  for (const z of sorted) {
    const last = out[out.length - 1];
    if (last && z.start <= last.end) last.end = Math.max(last.end, z.end);
    else out.push({ ...z });
  }
  return out;
}

/** Morceaux gardés, dans l'ordre (sans zone : tout le fichier). */
export function keptZones(edit: AudioEdit, duration: number): Zone[] {
  const zones = normalizeZones(edit.zones, duration);
  if (edit.mode === 'keep') return zones.length ? zones : [{ start: 0, end: duration }];
  const out: Zone[] = [];
  let from = 0;
  for (const z of zones) {
    if (z.start - from >= MIN_ZONE) out.push({ start: from, end: z.start });
    from = z.end;
  }
  if (duration - from >= MIN_ZONE) out.push({ start: from, end: duration });
  return out;
}

/** Durée totale de morceaux. */
export const totalLength = (zones: Zone[]) => zones.reduce((acc, z) => acc + z.end - z.start, 0);
