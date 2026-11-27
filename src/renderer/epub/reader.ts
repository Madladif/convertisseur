// Lecture d'un EPUB pour l'aperçu : métadonnées, chapitres (ordre de lecture), table des matières,
// et rendu d'un chapitre en page autonome (images et styles intégrés, scripts retirés).
import JSZip from 'jszip';

export interface Chapter {
  /** Chemin du fichier dans l'archive ; vide pour la couverture ajoutée par l'aperçu. */
  path: string;
  title: string;
}

export interface TocEntry {
  title: string;
  /** 1 = premier niveau. */
  level: number;
  /** Index du chapitre visé, -1 si introuvable. */
  chapter: number;
  /** Ancre dans le chapitre (sans #). */
  anchor?: string;
}

export interface Book {
  title: string;
  author: string;
  chapters: Chapter[];
  toc: TocEntry[];
  zip: JSZip;
  /** Image de couverture (chemin dans l'archive), si déclarée. */
  cover?: string;
}

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  css: 'text/css', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
};

const byTag = (root: Document | Element, name: string) => Array.from(root.getElementsByTagNameNS('*', name));
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');

/** Résout un lien relatif dans l'archive (« ../images/a.png » depuis « OEBPS/text/ch1.xhtml »). */
export function resolvePath(fromFile: string, href: string): string {
  const clean = decodeURIComponent(href.split('#')[0].split('?')[0]);
  const parts = (clean.startsWith('/') ? clean.slice(1) : dirOf(fromFile) + clean).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

const isExternal = (href: string) => /^[a-z][a-z0-9+.-]*:/i.test(href);

/** Lit un XML ; une page (html = true) mal formée est relue par le lecteur HTML, plus tolérant. */
function parseXml(text: string, html = false): Document {
  const doc = new DOMParser().parseFromString(text, html ? 'application/xhtml+xml' : 'application/xml');
  if (html && doc.getElementsByTagName('parsererror').length) return new DOMParser().parseFromString(text, 'text/html');
  return doc;
}

async function readText(zip: JSZip, p: string): Promise<string> {
  const f = zip.file(p);
  if (!f) throw new Error(`Fichier absent de l'EPUB : ${p}`);
  return f.async('string');
}

/** Ouvre un EPUB et lit sa structure. */
export async function openBook(data: Uint8Array, fallbackTitle: string): Promise<Book> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(data); } catch { throw new Error('Ce fichier n\'est pas un EPUB lisible (archive invalide).'); }
  const container = parseXml(await readText(zip, 'META-INF/container.xml'));
  const opfPath = byTag(container, 'rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw new Error('EPUB invalide : description du livre introuvable.');
  const opf = parseXml(await readText(zip, opfPath));

  const title = byTag(opf, 'title')[0]?.textContent?.trim() || fallbackTitle;
  const author = byTag(opf, 'creator').map((c) => c.textContent?.trim()).filter(Boolean).join(', ');

  // Manifeste : id → fichier.
  const manifest = new Map<string, { path: string; type: string; props: string }>();
  for (const it of byTag(opf, 'item')) {
    manifest.set(it.getAttribute('id') ?? '', {
      path: resolvePath(opfPath, it.getAttribute('href') ?? ''),
      type: it.getAttribute('media-type') ?? '',
      props: it.getAttribute('properties') ?? '',
    });
  }

  // Ordre de lecture.
  const chapters: Chapter[] = [];
  for (const ref of byTag(opf, 'itemref')) {
    const item = manifest.get(ref.getAttribute('idref') ?? '');
    if (item && zip.file(item.path)) chapters.push({ path: item.path, title: '' });
  }
  if (!chapters.length) throw new Error('EPUB vide : aucun chapitre.');

  // Couverture : propriété « cover-image » (EPUB 3) ou <meta name="cover"> (EPUB 2).
  const coverMeta = byTag(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const coverItem = [...manifest.values()].find((m) => m.props.split(/\s+/).includes('cover-image'))
    ?? (coverMeta ? manifest.get(coverMeta) : undefined);
  const cover = coverItem && coverItem.type.startsWith('image/') && zip.file(coverItem.path) ? coverItem.path : undefined;
  if (cover) {
    // Couverture en premier : si le premier chapitre ne la montre pas, l'aperçu ajoute une page de couverture.
    const first = await readText(zip, chapters[0].path);
    if (!first.includes(cover.split('/').pop()!)) chapters.unshift({ path: '', title: 'Couverture' });
    else chapters[0].title = 'Couverture';
  }

  const toc = await readToc(zip, opf, manifest, chapters);
  chapters.forEach((c, i) => {
    if (!c.title) c.title = toc.find((t) => t.chapter === i)?.title || `Section ${i + 1}`;
  });
  return { title, author, chapters, toc, zip, cover };
}

/** Table des matières : nav.xhtml (EPUB 3), sinon toc.ncx (EPUB 2). */
async function readToc(zip: JSZip, opf: Document, manifest: Map<string, { path: string; type: string; props: string }>, chapters: Chapter[]): Promise<TocEntry[]> {
  const entry = (title: string, level: number, target: string): TocEntry => {
    const anchor = target.includes('#') ? target.slice(target.indexOf('#') + 1) : undefined;
    const p = target.split('#')[0];
    return { title: title.replace(/\s+/g, ' ').trim(), level, chapter: chapters.findIndex((c) => c.path === p), anchor };
  };
  const out: TocEntry[] = [];

  const nav = [...manifest.values()].find((m) => m.props.split(/\s+/).includes('nav'));
  if (nav && zip.file(nav.path)) {
    const doc = parseXml(await readText(zip, nav.path), true);
    const navs = byTag(doc, 'nav');
    const tocNav = navs.find((n) => (n.getAttribute('epub:type') ?? n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? '').includes('toc')) ?? navs[0];
    const walk = (list: Element, level: number) => {
      for (const li of Array.from(list.children).filter((c) => c.localName === 'li')) {
        const a = Array.from(li.children).find((c) => c.localName === 'a' || c.localName === 'span');
        const href = a?.getAttribute('href');
        if (a && href && !isExternal(href)) out.push(entry(a.textContent ?? '', level, resolvePath(nav.path, href) + (href.includes('#') ? href.slice(href.indexOf('#')) : '')));
        const sub = Array.from(li.children).find((c) => c.localName === 'ol' || c.localName === 'ul');
        if (sub) walk(sub, level + 1);
      }
    };
    const top = tocNav ? Array.from(tocNav.children).find((c) => c.localName === 'ol' || c.localName === 'ul') : undefined;
    if (top) walk(top, 1);
    if (out.length) return out;
  }

  const ncxId = byTag(opf, 'spine')[0]?.getAttribute('toc');
  const ncx = (ncxId ? manifest.get(ncxId) : undefined) ?? [...manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml');
  if (ncx && zip.file(ncx.path)) {
    const doc = parseXml(await readText(zip, ncx.path));
    const walk = (parent: Element, level: number) => {
      for (const np of Array.from(parent.children).filter((c) => c.localName === 'navPoint')) {
        const label = byTag(np, 'text')[0]?.textContent ?? '';
        const src = byTag(np, 'content')[0]?.getAttribute('src') ?? '';
        if (src) out.push(entry(label, level, resolvePath(ncx.path, src) + (src.includes('#') ? src.slice(src.indexOf('#')) : '')));
        walk(np, level + 1);
      }
    };
    const map = byTag(doc, 'navMap')[0];
    if (map) walk(map, 1);
  }
  return out;
}

async function dataUrl(zip: JSZip, p: string): Promise<string | null> {
  const f = zip.file(p);
  if (!f) return null;
  const type = MIME[p.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
  return `data:${type};base64,${await f.async('base64')}`;
}

/** Remplace les url(...) d'une feuille de style par des données intégrées. */
async function inlineCssUrls(zip: JSZip, css: string, cssPath: string): Promise<string> {
  const urls = [...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((m) => m[1]).filter((u) => !isExternal(u));
  for (const u of new Set(urls)) {
    const d = await dataUrl(zip, resolvePath(cssPath, u));
    if (d) css = css.split(u).join(d);
  }
  return css;
}

/** Mise en page de lecture (avant les styles du livre, qui peuvent la préciser). */
const READER_CSS = `
html { background: #f7f3ea; }
body { max-width: 40em; margin: 0 auto; padding: 2em 2.5em 4em; color: #222; font-family: Georgia, "Times New Roman", serif; font-size: 17px; line-height: 1.6; }
img, svg { max-width: 100%; height: auto; }
a { color: #1f5fa0; }
.apercu-couverture { min-height: 90vh; display: flex; align-items: center; justify-content: center; }
.apercu-couverture img { max-height: 88vh; box-shadow: 0 2px 12px rgba(0,0,0,.25); }
`;

/**
 * Page HTML autonome d'un chapitre. Les liens portent « data-chapter » / « data-anchor »
 * (lien interne) ou « data-external » : la fenêtre d'aperçu gère le clic.
 */
export async function renderChapter(book: Book, index: number): Promise<string> {
  const ch = book.chapters[index];
  const page = (head: string, body: string) =>
    `<!doctype html><html><head><meta charset="utf-8"><style>${READER_CSS}</style>${head}</head><body>${body}</body></html>`;
  if (!ch.path) {
    const src = book.cover ? await dataUrl(book.zip, book.cover) : null;
    return page('', src ? `<div class="apercu-couverture"><img src="${src}" alt="Couverture"></div>` : '');
  }

  const doc = parseXml(await readText(book.zip, ch.path), true);
  for (const el of [...byTag(doc, 'script'), ...byTag(doc, 'iframe'), ...byTag(doc, 'object'), ...byTag(doc, 'embed')]) el.remove();
  for (const el of byTag(doc, 'form')) el.removeAttribute('action');

  // Images (HTML et SVG) intégrées.
  for (const img of byTag(doc, 'img')) {
    const src = img.getAttribute('src');
    if (!src || isExternal(src)) { img.removeAttribute('src'); continue; }
    const d = await dataUrl(book.zip, resolvePath(ch.path, src));
    if (d) img.setAttribute('src', d); else img.removeAttribute('src');
  }
  for (const im of byTag(doc, 'image')) {
    const href = im.getAttribute('href') ?? im.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (!href || isExternal(href)) continue;
    const d = await dataUrl(book.zip, resolvePath(ch.path, href));
    if (d) { im.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', d); im.setAttribute('href', d); }
  }

  // Styles du livre : feuilles liées et blocs <style>.
  let head = '';
  for (const link of byTag(doc, 'link')) {
    const href = link.getAttribute('href');
    if (!href || isExternal(href) || !(link.getAttribute('rel') ?? '').includes('stylesheet')) continue;
    const p = resolvePath(ch.path, href);
    const f = book.zip.file(p);
    if (f) head += `<style>${await inlineCssUrls(book.zip, await f.async('string'), p)}</style>`;
  }
  for (const st of byTag(doc, 'style')) {
    if (st.closest('body')) continue;
    head += `<style>${await inlineCssUrls(book.zip, st.textContent ?? '', ch.path)}</style>`;
  }

  // Liens : vers un autre chapitre, une ancre, ou l'extérieur.
  for (const a of byTag(doc, 'a')) {
    const href = a.getAttribute('href');
    if (!href) continue;
    if (isExternal(href)) { a.setAttribute('data-external', href); continue; }
    const target = href.startsWith('#') ? ch.path : resolvePath(ch.path, href);
    a.setAttribute('data-chapter', String(book.chapters.findIndex((c) => c.path === target)));
    if (href.includes('#')) a.setAttribute('data-anchor', href.slice(href.indexOf('#') + 1));
  }

  const body = byTag(doc, 'body')[0];
  return page(head, body ? body.innerHTML : '');
}
