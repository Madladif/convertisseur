/** Adresse file:// d'un chemin Windows (lecteur audio). */
export function fileUrl(file: string): string {
  const unc = file.startsWith('\\\\');
  const parts = file.replace(/\\/g, '/').replace(/^\/+/, '').split('/');
  const enc = parts.map((p, i) => (i === 0 && /^[A-Za-z]:$/.test(p) ? p : encodeURIComponent(p))).join('/');
  return unc ? `file://${enc}` : `file:///${enc}`;
}
