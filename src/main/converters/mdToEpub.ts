// Markdown vers EPUB 3 : titre, auteur, langue, couverture, images locales embarquées, table des matières.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { renderMarkdown } from './markdown';
import type { EpubOptions } from '../../shared/types';

const MEDIA: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

interface Heading { level: number; id: string; title: string }

/** Rend le HTML de marked bien formé (XHTML), numérote les titres et embarque les images locales. */
export function toXhtml(html: string, baseDir: string, images: Map<string, { name: string; data: Buffer; type: string }>): { body: string; headings: Heading[] } {
  const headings: Heading[] = [];
  let body = html.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (_m, lvl: string, inner: string) => {
    const id = `sec-${headings.length + 1}`;
    headings.push({ level: Number(lvl), id, title: stripTags(inner) });
    return `<h${lvl} id="${id}">${inner}</h${lvl}>`;
  });
  body = body.replace(/<input[^>]*>/g, '').replace(/<br\s*>/g, '<br/>').replace(/<hr\s*>/g, '<hr/>');
  body = body.replace(/<img\s+([^>]*?)\/?>/g, (_m, attrs: string) => {
    const src = /src="([^"]*)"/.exec(attrs)?.[1] ?? '';
    const alt = /alt="([^"]*)"/.exec(attrs)?.[1] ?? '';
    if (!src || /^[a-z][a-z0-9+.-]*:/i.test(src)) return alt ? `<em>${alt}</em>` : ''; // image distante : non embarquée
    const abs = path.resolve(baseDir, decodeURIComponent(src.replace(/&amp;/g, '&')));
    const type = MEDIA[path.extname(abs).slice(1).toLowerCase()];
    if (!type || !fs.existsSync(abs)) return alt ? `<em>${alt}</em>` : '';
    let entry = images.get(abs);
    if (!entry) {
      entry = { name: `img${images.size + 1}${path.extname(abs).toLowerCase()}`, data: fs.readFileSync(abs), type };
      images.set(abs, entry);
    }
    return `<img src="images/${entry.name}" alt="${alt}"/>`;
  });
  return { body, headings };
}

const page = (title: string, lang: string, body: string) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${esc(lang)}" xml:lang="${esc(lang)}">\n<head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n${body}\n</body>\n</html>\n`;

const CSS = `body { font-family: serif; line-height: 1.5; margin: 1em; }
h1, h2, h3, h4 { font-family: sans-serif; line-height: 1.25; }
img { max-width: 100%; height: auto; }
pre, code { font-family: monospace; white-space: pre-wrap; }
blockquote { margin-left: 0; padding-left: 1em; border-left: 3px solid #ccc; }
table { border-collapse: collapse; } td, th { border: 1px solid #aaa; padding: 2px 6px; }
.cover { text-align: center; } .cover img { max-height: 95vh; }
`;

export async function mdToEpub(file: string, opts: EpubOptions, fallbackTitle: string): Promise<Buffer> {
  const source = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const images = new Map<string, { name: string; data: Buffer; type: string }>();
  const { body, headings } = toXhtml(await renderMarkdown(source),path.dirname(file), images);
  const title = opts.title.trim() || headings.find((h) => h.level === 1)?.title || fallbackTitle;
  const lang = opts.language.trim() || 'fr';
  const author = opts.author.trim();

  let cover: { name: string; data: Buffer; type: string } | null = null;
  if (opts.cover) {
    const type = MEDIA[path.extname(opts.cover).slice(1).toLowerCase()];
    if (!type) throw new Error('Couverture : format d\'image non pris en charge (PNG, JPG, GIF, WebP, SVG).');
    if (!fs.existsSync(opts.cover)) throw new Error('Couverture : fichier introuvable.');
    cover = { name: `cover${path.extname(opts.cover).toLowerCase()}`, data: fs.readFileSync(opts.cover), type };
  }

  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n`);
  zip.file('OEBPS/style.css', CSS);
  zip.file('OEBPS/text.xhtml', page(title, lang, body));

  const items: string[] = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="style.css" media-type="text/css"/>',
    '<item id="text" href="text.xhtml" media-type="application/xhtml+xml"/>',
  ];
  const spine: string[] = [];
  if (cover) {
    zip.file(`OEBPS/images/${cover.name}`, cover.data);
    zip.file('OEBPS/cover.xhtml', page(title, lang, `<div class="cover"><img src="images/${cover.name}" alt="Couverture"/></div>`));
    items.push(`<item id="cover-img" href="images/${cover.name}" media-type="${cover.type}" properties="cover-image"/>`);
    items.push('<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="cover"/>');
  }
  spine.push('<itemref idref="text"/>');
  let n = 0;
  for (const img of images.values()) {
    zip.file(`OEBPS/images/${img.name}`, img.data);
    items.push(`<item id="i${++n}" href="images/${img.name}" media-type="${img.type}"/>`);
  }

  // Table des matières : les titres du texte ; à défaut, une seule entrée.
  const toc = headings.length ? headings : [{ level: 1, id: '', title }];
  const href = (h: Heading) => (h.id ? `text.xhtml#${h.id}` : 'text.xhtml');
  zip.file('OEBPS/nav.xhtml', page('Table des matières', lang,
    `<nav epub:type="toc" id="toc"><h1>Table des matières</h1><ol>\n${toc.map((h) => `<li style="margin-left:${(h.level - 1) * 1.2}em"><a href="${href(h)}">${esc(h.title)}</a></li>`).join('\n')}\n</ol></nav>`));
  const uid = `urn:uuid:${randomUUID()}`;
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="utf-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/></head><docTitle><text>${esc(title)}</text></docTitle><navMap>\n${toc.map((h, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(h.title)}</text></navLabel><content src="${href(h)}"/></navPoint>`).join('\n')}\n</navMap></ncx>\n`);

  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${uid}</dc:identifier>
<dc:title>${esc(title)}</dc:title>
<dc:language>${esc(lang)}</dc:language>
${author ? `<dc:creator>${esc(author)}</dc:creator>\n` : ''}<meta property="dcterms:modified">${modified}</meta>
${cover ? '<meta name="cover" content="cover-img"/>\n' : ''}</metadata>
<manifest>
${items.join('\n')}
</manifest>
<spine toc="ncx">
${spine.join('\n')}
</spine>
</package>
`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
