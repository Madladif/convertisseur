// PDF avec texte vers texte brut ou Markdown. Pas d'OCR : un PDF scanné (images seules) est refusé.
// Markdown : les titres sont repérés par la taille de la police, comparée à celle du corps du texte.
import fs from 'node:fs';

interface TextItem { str: string; transform: number[]; height: number; hasEOL?: boolean }

export interface Line { text: string; size: number; y: number }

/** Regroupe les morceaux de texte d'une page en lignes (de haut en bas). */
export function groupLines(items: TextItem[]): Line[] {
  const rows: { y: number; parts: { x: number; str: string }[]; size: number }[] = [];
  for (const it of items) {
    if (!it.str.trim() && !it.str) continue;
    const y = it.transform[5];
    const x = it.transform[4];
    const size = Math.abs(it.transform[3]) || it.height || 0;
    let row = rows.find((r) => Math.abs(r.y - y) <= Math.max(2, size * 0.3));
    if (!row) { row = { y, parts: [], size: 0 }; rows.push(row); }
    row.parts.push({ x, str: it.str });
    row.size = Math.max(row.size, size);
  }
  rows.sort((a, b) => b.y - a.y);
  return rows
    .map((r) => ({ y: r.y, size: r.size, text: r.parts.sort((a, b) => a.x - b.x).map((p) => p.str).join('').replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.text);
}

/** Taille de police la plus utilisée (pondérée par le nombre de caractères) : le corps du texte. */
export function bodySize(lines: Line[]): number {
  const counts = new Map<number, number>();
  for (const l of lines) {
    const k = Math.round(l.size * 2) / 2;
    counts.set(k, (counts.get(k) ?? 0) + l.text.length);
  }
  let best = 0;
  let bestCount = -1;
  for (const [k, c] of counts) if (c > bestCount) { best = k; bestCount = c; }
  return best;
}

/** Niveau de titre (1 à 3) d'une ligne selon sa taille, 0 si c'est du texte courant. */
export function headingLevel(line: Line, body: number): number {
  if (!body || line.text.length > 120) return 0;
  const ratio = line.size / body;
  if (ratio >= 1.6) return 1;
  if (ratio >= 1.3) return 2;
  if (ratio >= 1.12) return 3;
  return 0;
}

/** Assemble toutes les pages en texte brut ou en Markdown. */
export function renderPages(pages: Line[][], markdown: boolean): string {
  const all = pages.flat();
  const body = bodySize(all);
  const out: string[] = [];
  for (const page of pages) {
    let prev: Line | null = null;
    let para: string[] = [];
    const flush = () => { if (para.length) { out.push(para.join(' ')); para = []; } };
    for (const line of page) {
      const level = markdown ? headingLevel(line, body) : 0;
      const gap = prev ? prev.y - line.y : 0;
      const newBlock = prev !== null && gap > Math.max(prev.size, line.size) * 1.7;
      if (level > 0) {
        flush();
        out.push(`${'#'.repeat(level)} ${line.text}`);
      } else {
        if (newBlock) flush();
        // Mot coupé en fin de ligne : on recolle.
        if (para.length && /\w-$/.test(para[para.length - 1])) para[para.length - 1] = para[para.length - 1].slice(0, -1) + line.text;
        else para.push(line.text);
      }
      prev = level > 0 ? null : line;
    }
    flush();
  }
  return out.join('\n\n') + '\n';
}

export async function pdfToText(file: string, markdown: boolean, onProgress: (pct: number) => void): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(file));
  const task = pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0 });
  const doc = await task.promise;
  const pages: Line[][] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pages.push(groupLines(content.items.filter((it): it is TextItem & typeof it => 'str' in it) as TextItem[]));
      onProgress(Math.round((i / doc.numPages) * 100));
    }
  } finally {
    await task.destroy();
  }
  if (!pages.some((p) => p.length)) throw new Error('Aucun texte dans ce PDF (PDF scanné ? l\'OCR n\'est pas pris en charge).');
  return renderPages(pages, markdown);
}
