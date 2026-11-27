// Fenêtre d'aperçu d'un EPUB : table des matières à gauche, un chapitre à la fois, précédent / suivant.
import { useEffect, useRef, useState } from 'react';
import { openBook, renderChapter, type Book } from './epub/reader';

export function Preview() {
  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState('');
  const [index, setIndex] = useState(0);
  const [html, setHtml] = useState('');
  const anchor = useRef<string | undefined>(undefined);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    void (async () => {
      try {
        const { name, data } = await window.api.previewData();
        const b = await openBook(data, name.replace(/\.epub$/i, ''));
        document.title = `Aperçu : ${b.title}`;
        setBook(b);
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    })();
  }, []);

  useEffect(() => {
    if (!book) return;
    let live = true;
    renderChapter(book, index).then((h) => { if (live) setHtml(h); }, (e) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [book, index]);

  /** Va à un chapitre (et à une ancre dans ce chapitre). */
  const go = (i: number, a?: string) => {
    if (!book || i < 0 || i >= book.chapters.length) return;
    anchor.current = a;
    if (i === index) scrollTo(); else setIndex(i);
  };

  const scrollTo = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    const target = anchor.current ? doc.getElementById(anchor.current) ?? doc.getElementsByName(anchor.current)[0] : null;
    if (target) target.scrollIntoView(); else doc.scrollingElement?.scrollTo(0, 0);
    anchor.current = undefined;
  };

  // Chapitre chargé : place la lecture et prend la main sur les liens (le cadre n'exécute aucun script).
  const onLoad = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    scrollTo();
    doc.addEventListener('click', (e) => {
      const a = (e.target as Element).closest?.('a');
      if (!a) return;
      e.preventDefault();
      const ch = a.getAttribute('data-chapter');
      if (ch !== null && Number(ch) >= 0) go(Number(ch), a.getAttribute('data-anchor') ?? undefined);
    });
    doc.addEventListener('keydown', onKey);
  };

  const onKey = (e: KeyboardEvent) => {
    // Flèches gauche / droite : chapitre précédent / suivant.
    if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, (book?.chapters.length ?? 1) - 1));
    if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
  };
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) return <div className="preview preview--msg"><p className="preview__error">✖ {error}</p></div>;
  if (!book) return <div className="preview preview--msg"><span className="m-spinner" role="status" aria-label="Chargement" /> Ouverture du livre…</div>;

  const current = book.chapters[index];
  return (
    <div className="preview" id="zone-apercu">
      <header className="app__head">
        <h1 className="app__title preview__title" title={book.title}>{book.title}</h1>
        {book.author && <span className="app__version">{book.author}</span>}
      </header>
      <div className="preview__main">
        <nav className="preview__toc m-panel" id="zone-apercu-sommaire" aria-label="Table des matières">
          <h2 className="opt__title">Table des matières</h2>
          <ul>
            {book.chapters[0].title === 'Couverture' && !book.toc.some((t) => t.chapter === 0) && (
              <li><button className={`preview__entry ${index === 0 ? 'preview__entry--on' : ''}`} onClick={() => go(0)}>Couverture</button></li>
            )}
            {(book.toc.length ? book.toc : book.chapters.map((c, i) => ({ title: c.title, level: 1, chapter: i, anchor: undefined })))
              .filter((t) => t.chapter >= 0)
              .map((t, k) => (
                <li key={k} style={{ paddingLeft: `${(Math.min(t.level, 4) - 1) * 12}px` }}>
                  <button className={`preview__entry ${t.chapter === index ? 'preview__entry--on' : ''}`} title={t.title} onClick={() => go(t.chapter, t.anchor)}>{t.title || 'Sans titre'}</button>
                </li>
              ))}
          </ul>
        </nav>
        <iframe ref={frame} className="preview__page" title="Page du livre" sandbox="allow-same-origin" srcDoc={html} onLoad={onLoad} />
      </div>
      <footer className="app__foot preview__foot">
        <button className="m-btn" onClick={() => go(index - 1)} disabled={index === 0}>◀ Précédent</button>
        <span className="app__spacer preview__where">{index + 1} / {book.chapters.length} · {current.title}</span>
        <button className="m-btn" onClick={() => go(index + 1)} disabled={index >= book.chapters.length - 1}>Suivant ▶</button>
      </footer>
    </div>
  );
}
