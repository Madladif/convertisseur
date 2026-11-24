// Texte (.txt) et Markdown (.md) vers PDF A4 : le texte est mis en page en HTML puis imprimé par Electron.
import { BrowserWindow } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderMarkdown } from './markdown';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Page HTML complète : marges réglables via @page, police lisible. */
export async function buildHtml(source: string, isMarkdown: boolean, marginMm: number, baseDir: string): Promise<string> {
  const body = isMarkdown
    ? await renderMarkdown(source)
    : `<pre class="txt">${escapeHtml(source)}</pre>`;
  const margin = Number.isFinite(marginMm) ? Math.min(Math.max(marginMm, 0), 60) : 20;
  const base = pathToFileURL(baseDir + path.sep).href;
  return `<!doctype html><html><head><meta charset="utf-8"><base href="${base}">
<style>
@page { size: A4; margin: ${margin}mm; }
body { font-family: Georgia, "Times New Roman", serif; font-size: 11pt; line-height: 1.5; color: #111; margin: 0; }
h1, h2, h3, h4 { font-family: "Segoe UI", Arial, sans-serif; line-height: 1.25; page-break-after: avoid; }
h1 { font-size: 22pt; } h2 { font-size: 17pt; } h3 { font-size: 13pt; }
img { max-width: 100%; }
pre, code { font-family: Consolas, "Courier New", monospace; font-size: 9.5pt; }
pre { white-space: pre-wrap; word-wrap: break-word; }
pre.txt { font-size: 10.5pt; margin: 0; }
:not(pre) > code { background: #f1f1f1; padding: 0 3px; border-radius: 3px; }
pre:not(.txt) { background: #f5f5f5; padding: 8px; border-radius: 4px; }
blockquote { margin: 0 0 0 4px; padding-left: 12px; border-left: 3px solid #ccc; color: #444; }
table { border-collapse: collapse; } td, th { border: 1px solid #bbb; padding: 3px 8px; }
</style></head><body>${body}</body></html>`;
}

export async function textToPdf(file: string, isMarkdown: boolean, marginMm: number): Promise<Buffer> {
  const source = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const html = await buildHtml(source, isMarkdown, marginMm, path.dirname(file));
  // Fichier temporaire : la page doit être en file:// pour pouvoir afficher les images locales du Markdown.
  const tmp = path.join(os.tmpdir(), `convertisseur-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
  try {
    await win.loadFile(tmp);
    return await win.webContents.printToPDF({ pageSize: 'A4', preferCSSPageSize: true, printBackground: true });
  } finally {
    win.destroy();
    try { fs.unlinkSync(tmp); } catch { /* fichier temporaire : sans importance */ }
  }
}
