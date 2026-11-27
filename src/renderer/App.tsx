import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AUDIO_BITRATES, IMAGE_TARGETS, TARGET_LABEL, extOf, formatTime, kindOf, parseTime, targetsFor,
  type ImageFormat, type Kind, type Target,
} from '../shared/formats';
import { DEFAULT_OPTIONS, type ConvertOptions, type Cut, type JobUpdate } from '../shared/types';
import { keptZones, totalLength, type AudioEdit } from '../shared/audioEdit';
import { fileUrl } from './fileUrl';
import type { UpdateDialog } from '../modules/mise-a-jour-auto/adapter';
import { checkUpdate } from '../modules/mise-a-jour-auto/update-ui';
import { makeUpdateAdapter } from './updateAdapter';

interface Item {
  id: string;
  file: string;
  name: string;
  kind: Kind;
  target: Target;
  status: 'idle' | 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  progress: number;
  output?: string;
  outputSize?: number;
  size?: number;
  thumb?: string;
  error?: string;
  /** Audio et vidéo : durée (s) et passage saisi (« m:ss », vide = début ou fin du fichier). */
  duration?: number;
  start: string;
  end: string;
  /** Découpe de l'éditeur quand elle garde plusieurs morceaux (sinon : début / fin ci-dessus). */
  edit?: AudioEdit;
}

const KIND_LABEL: Record<Kind, string> = { image: 'Image', txt: 'Texte', md: 'Markdown', pdf: 'PDF', epub: 'EPUB', audio: 'Audio', video: 'Vidéo' };
const KIND_ICON: Record<Kind, string> = { image: '🖼', txt: '📄', md: '📄', pdf: '📄', epub: '📖', audio: '🎵', video: '🎬' };
const isMedia = (k: Kind) => k === 'audio' || k === 'video';
/** Ligne sans conversion possible (EPUB ajouté : aperçu seulement). */
const previewOnly = (k: Kind) => targetsFor(k).length === 0;
const STATUS_LABEL: Record<Item['status'], string> = {
  idle: '○ En attente', queued: '○ En file', running: '◔ En cours', done: '✔ Terminé', error: '✖ Erreur', cancelled: '– Annulé',
};

const STORAGE = 'convertisseur.settings.v1';
interface Saved { options: ConvertOptions; outputDir: string; imageTarget: ImageFormat }

function loadSaved(): Partial<Saved> {
  try { return JSON.parse(localStorage.getItem(STORAGE) ?? '{}') as Partial<Saved>; } catch { return {}; }
}

let nextId = 1;

/** Poids lisible : o, Ko, Mo, Go. */
function formatSize(n: number): string {
  if (n < 1024) return n + ' o';
  const units = ['Ko', 'Mo', 'Go'];
  let v = n / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return (v < 10 ? v.toFixed(1).replace('.', ',') : String(Math.round(v))) + ' ' + units[i];
}
const basename = (f: string) => f.split(/[\\/]/).pop() ?? f;

/** Passages d'une ligne audio, prêts à envoyer (NaN si saisie invalide : le côté main renvoie une erreur claire). */
const cutsOf = (it: Item): Cut[] | undefined => {
  if (!isMedia(it.kind)) return undefined;
  if (it.edit && it.duration !== undefined) return keptZones(it.edit, it.duration);
  const start = parseTime(it.start), end = parseTime(it.end);
  return start === undefined && end === undefined ? undefined : [{ start, end }];
};
const badTime = (s: string) => Number.isNaN(parseTime(s));

/** Découpe de départ de l'éditeur : celle de la ligne, ou le passage saisi (une zone gardée). */
function editOf(it: Item): AudioEdit {
  if (it.edit) return it.edit;
  const start = parseTime(it.start), end = parseTime(it.end);
  const ok = (v: number | undefined) => v === undefined || Number.isFinite(v);
  if ((start === undefined && end === undefined) || !ok(start) || !ok(end) || it.duration === undefined) return { mode: 'keep', zones: [] };
  return { mode: 'keep', zones: [{ start: start ?? 0, end: end ?? it.duration }] };
}

/**
 * Découpe validée dans l'éditeur, appliquée à la ligne :
 * un seul morceau gardé remplit début / fin ; plusieurs morceaux restent en découpe (« 3 morceaux »).
 */
function applyEdit(it: Item, edit: AudioEdit): Partial<Item> {
  const duration = it.duration ?? Infinity;
  const kept = keptZones(edit, duration);
  if (kept.length > 1) return { edit, start: '', end: '' };
  const z = kept[0];
  return {
    edit: undefined,
    start: z && z.start >= 0.05 ? formatTime(z.start, true) : '',
    end: z && z.end <= duration - 0.05 ? formatTime(z.end, true) : '',
  };
}

export function App() {
  const saved = useMemo(loadSaved, []);
  const [items, setItems] = useState<Item[]>([]);
  const [options, setOptions] = useState<ConvertOptions>({
    resize: { ...DEFAULT_OPTIONS.resize, ...saved.options?.resize },
    pdf: { ...DEFAULT_OPTIONS.pdf, ...saved.options?.pdf },
    epub: { ...DEFAULT_OPTIONS.epub, ...saved.options?.epub },
    audio: { ...DEFAULT_OPTIONS.audio, ...saved.options?.audio },
  });
  /** Ligne dont le lecteur audio est ouvert. */
  const [playing, setPlaying] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  const [outputDir, setOutputDir] = useState(saved.outputDir ?? '');
  const [imageTarget, setImageTarget] = useState<ImageFormat>(saved.imageTarget ?? 'png');
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [version, setVersion] = useState('');
  const [dialog, setDialog] = useState<(UpdateDialog & { busy?: string }) | null>(null);
  const [notice, setNotice] = useState('');

  // Réglages mémorisés.
  useEffect(() => {
    localStorage.setItem(STORAGE, JSON.stringify({ options, outputDir, imageTarget } satisfies Saved));
  }, [options, outputDir, imageTarget]);

  // Dossier de sortie par défaut : Documents\Convertisseur.
  useEffect(() => {
    if (!outputDir) void window.api.defaultOutputDir().then(setOutputDir);
  }, [outputDir]);

  // Suivi des conversions.
  useEffect(() => window.api.onJobUpdate((u: JobUpdate) => {
    setItems((list) => list.map((it) => (it.id === u.id ? { ...it, status: u.status, progress: u.progress, output: u.output ?? it.output, outputSize: u.outputSize ?? it.outputSize, error: u.error } : it)));
  }), []);

  // Découpe validée dans un éditeur (ignorée si la ligne a été retirée ou convertie entre-temps).
  useEffect(() => window.api.onEditorResult((r) => {
    setItems((list) => list.map((it) => (it.id === r.id && (it.status === 'idle' || it.status === 'error' || it.status === 'cancelled')
      ? { ...it, ...applyEdit(it, r.edit), status: 'idle', error: undefined } : it)));
  }), []);

  // Mise à jour au démarrage.
  useEffect(() => {
    void checkUpdate(makeUpdateAdapter((d) => setDialog(d), setVersion));
  }, []);

  // Poids et miniature du fichier d'entrée.
  const loadInfo = useCallback(async (it: Item) => {
    const info = await window.api.info(it.file, it.kind === 'image');
    setItems((list) => list.map((x) => (x.file === it.file ? { ...x, size: info.size, thumb: info.thumb, duration: info.duration } : x)));
  }, []);

  const addFiles = useCallback((files: string[]) => {
    const fresh: Item[] = [];
    let skipped = 0;
    for (const file of files) {
      const kind = kindOf(file);
      if (!kind) { skipped++; continue; }
      // EPUB ajouté : aucune conversion (aperçu seulement) ; « epub » sert juste de valeur de ligne.
      const target = kind === 'image' ? imageTarget : targetsFor(kind)[0] ?? 'epub';
      fresh.push({ id: String(nextId++), file, name: basename(file), kind, target, status: 'idle', progress: 0, start: '', end: '' });
    }
    setNotice(skipped ? `${skipped} fichier(s) ignoré(s) : format non pris en charge.` : '');
    const added = fresh.filter((f) => !items.some((l) => l.file === f.file && l.status === 'idle' && l.target === f.target));
    setItems((list) => [...list, ...added]);
    for (const it of added) void loadInfo(it);
  }, [imageTarget, items, loadInfo]);

  // Duplique une source (même fichier, autre format de sortie) pour obtenir une 2e conversion.
  const duplicate = (it: Item) => {
    const target = targetsFor(it.kind).find((t) => t !== it.target && !items.some((x) => x.file === it.file && x.target === t && x.status !== 'done')) ?? it.target;
    const copy: Item = { ...it, id: String(nextId++), target, status: 'idle', progress: 0, output: undefined, outputSize: undefined, error: undefined };
    setItems((list) => { const i = list.findIndex((x) => x.id === it.id); return [...list.slice(0, i + 1), copy, ...list.slice(i + 1)]; });
  };

  // Supprime le fichier créé (corbeille) et remet la ligne en attente.
  const trashOutput = async (it: Item) => {
    await window.api.trash(it.output!);
    setItems((list) => list.map((x) => (x.id === it.id ? { ...x, status: 'idle', progress: 0, output: undefined, outputSize: undefined } : x)));
  };

  const pick = async () => addFiles(await window.api.pickFiles());
  const pickFolder = async () => { const d = await window.api.pickFolder(); if (d) setOutputDir(d); };
  const pickCover = async () => { const c = await window.api.pickCover(); if (c) setOptions((o) => ({ ...o, epub: { ...o.epub, cover: c } })); };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    addFiles(Array.from(e.dataTransfer.files).map((f) => window.api.pathOf(f)).filter(Boolean));
  };

  const changeAllImages = (t: ImageFormat) => {
    setImageTarget(t);
    setItems((list) => list.map((it) => (it.kind === 'image' && it.status !== 'running' ? { ...it, target: t } : it)));
  };

  const todo = items.filter((i) => i.status !== 'done' && !previewOnly(i.kind));
  const start = async () => {
    if (!todo.length || running) return;
    setRunning(true);
    setNotice('');
    const jobs = todo.map((i) => ({ id: i.id, file: i.file, target: i.target, cuts: cutsOf(i) }));
    setItems((list) => list.map((i) => (todo.includes(i) ? { ...i, status: 'queued', progress: 0, error: undefined } : i)));
    try { await window.api.run({ jobs, outputDir, options }); } catch (e) { setNotice(e instanceof Error ? e.message : String(e)); }
    setRunning(false);
  };

  const hasKind = (k: Kind) => items.some((i) => i.kind === k);
  const setItem = (id: string, patch: Partial<Item>) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const preview = (file: string) => window.api.preview(file).catch((e) => setNotice(e instanceof Error ? e.message : String(e)));
  const openEditor = (it: Item) => window.api.openEditor({ id: it.id, file: it.file, edit: editOf(it) }).catch((e) => setNotice(e instanceof Error ? e.message : String(e)));
  /** Relève le temps du lecteur dans le début ou la fin du passage. */
  const markTime = (it: Item, field: 'start' | 'end') => { if (player.current) setItem(it.id, { [field]: formatTime(player.current.currentTime, true) }); };
  const hasPdfOut = items.some((i) => i.target === 'pdf');
  const r = options.resize;
  const setResize = (patch: Partial<ConvertOptions['resize']>) => setOptions((o) => ({ ...o, resize: { ...o.resize, ...patch } }));
  const setEpub = (patch: Partial<ConvertOptions['epub']>) => setOptions((o) => ({ ...o, epub: { ...o.epub, ...patch } }));
  const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0));
  const doneCount = items.filter((i) => i.status === 'done').length;

  return (
    <div className="app" onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }} onDrop={onDrop}>
      <header className="app__head">
        <h1 className="app__title">Convertisseur</h1>
        <span className="app__version" id="app-version">{version}</span>
      </header>

      <main className="app__main">
        <section className="queue m-panel" id="zone-queue">
          <div className="m-panel__head queue__bar">
            <button className="m-btn" onClick={pick} disabled={running}>＋ Ajouter des fichiers</button>
            <label className="queue__all">Images vers
              <select className="m-field queue__select" value={imageTarget} onChange={(e) => changeAllImages(e.target.value as ImageFormat)} disabled={running}>
                {IMAGE_TARGETS.map((t) => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
              </select>
            </label>
            <span className="app__spacer" />
            <button className="m-btn m-btn--ghost" onClick={() => setItems((l) => l.filter((i) => i.status !== 'done'))} disabled={running || !doneCount}>Retirer les terminés</button>
            <button className="m-btn m-btn--ghost" onClick={() => setItems([])} disabled={running || !items.length}>Tout vider</button>
          </div>

          {items.length === 0 ? (
            <div className={`drop ${dragging ? 'drop--over' : ''}`} id="zone-drop">
              <div className="drop__icon">📂</div>
              <p className="drop__text">Glisse des fichiers ici</p>
              <p className="drop__hint">Images (PNG, JPG, WebP, AVIF, GIF, TIFF, BMP, ICO, SVG), texte et Markdown, PDF, EPUB (aperçu), audio (MP3, WAV, FLAC, OGG, M4A, AAC, OPUS, WMA) et vidéo (MP4, MKV, MOV, AVI)</p>
            </div>
          ) : (
            <ul className="jobs">
              {items.map((it) => (
                <li key={it.id} className={`job job--${it.status}`}>
                  <div className="job__main">
                    <div className="job__thumb">{it.thumb ? <img src={it.thumb} alt="" /> : <span>{KIND_ICON[it.kind]}</span>}</div>
                    <div className="job__info">
                      <span className="job__name" title={it.file}>{it.name}</span>
                      <span className="job__kind">
                        {KIND_LABEL[it.kind]}
                        {it.size !== undefined ? ' · ' + formatSize(it.size) : ''}
                        {it.duration !== undefined ? ' · ' + formatTime(it.duration) : ''}
                      </span>
                    </div>
                  </div>
                  {previewOnly(it.kind) ? (
                    <button className="m-btn job__target" onClick={() => void preview(it.file)}>👁 Aperçu</button>
                  ) : (
                    <select className="m-field job__target" value={it.target} disabled={running || it.status === 'done'}
                      onChange={(e) => setItem(it.id, { target: e.target.value as Target })}>
                      {targetsFor(it.kind).map((t) => (
                        <option key={t} value={t}>→ {TARGET_LABEL[t]}{t === 'same' ? ` (.${extOf(it.file)})` : ''}</option>
                      ))}
                    </select>
                  )}
                  <div className="job__state">
                    {previewOnly(it.kind)
                      ? <span className="job__kind">Aperçu seulement</span>
                      : <span className={`job__status job__status--${it.status}`}>{STATUS_LABEL[it.status]}</span>}
                    {it.status === 'running' && <progress className="job__bar" max={100} value={it.progress || undefined} />}
                    {it.status === 'error' && <span className="job__error" title={it.error}>{it.error}</span>}
                    {it.status === 'done' && it.output && (
                      <span className="job__result">
                        <button className="m-btn m-btn--ghost job__link" onClick={() => window.api.open(it.output!)}>Ouvrir le fichier</button>
                        {extOf(it.output) === 'epub' && <button className="m-btn m-btn--ghost job__link" onClick={() => void preview(it.output!)}>Aperçu</button>}
                        {it.outputSize !== undefined && <span className="job__kind">{formatSize(it.outputSize)}</span>}
                      </span>
                    )}
                  </div>
                  <div className="job__actions">
                    {!previewOnly(it.kind) && <button className="m-icon-btn" title="Dupliquer pour un autre format ou un autre passage" disabled={running} onClick={() => duplicate(it)}>⧉</button>}
                    {it.status === 'done' && it.output && <button className="m-icon-btn" title="Supprimer le fichier créé (corbeille)" disabled={running} onClick={() => void trashOutput(it)}>🗑</button>}
                    <button className="m-icon-btn" title="Retirer de la liste" disabled={running && (it.status === 'running' || it.status === 'queued')}
                      onClick={() => setItems((l) => l.filter((x) => x.id !== it.id))}>✖</button>
                  </div>
                  {isMedia(it.kind) && (
                    <div className="job__audio">
                      <span className="job__kind">Passage</span>
                      {it.edit && it.duration !== undefined ? (
                        <span className="job__zones">
                          {(() => { const k = keptZones(it.edit, it.duration); return `${k.length} morceaux gardés · ${formatTime(totalLength(k), true)}`; })()}
                          <button className="m-icon-btn" title="Effacer la découpe (tout le fichier)" disabled={running || it.status === 'done'}
                            onClick={() => setItem(it.id, { edit: undefined })}>✖</button>
                        </span>
                      ) : (
                        <>
                          <label className="job__time">de
                            <input className={`m-field ${badTime(it.start) ? 'job__time--bad' : ''}`} value={it.start} placeholder="0:00"
                              disabled={running || it.status === 'done'} onChange={(e) => setItem(it.id, { start: e.target.value })} />
                          </label>
                          <label className="job__time">à
                            <input className={`m-field ${badTime(it.end) ? 'job__time--bad' : ''}`} value={it.end}
                              placeholder={it.duration !== undefined ? formatTime(it.duration) : 'fin'}
                              disabled={running || it.status === 'done'} onChange={(e) => setItem(it.id, { end: e.target.value })} />
                          </label>
                        </>
                      )}
                      <button className="m-btn m-btn--ghost job__link" title="Onde du son : choisir à la souris les zones à garder ou à supprimer"
                        disabled={running || it.status === 'done' || it.duration === undefined} onClick={() => void openEditor(it)}>✂ Éditer</button>
                      <button className="m-btn m-btn--ghost job__link" onClick={() => setPlaying(playing === it.id ? null : it.id)}>
                        {playing === it.id ? '■ Fermer le lecteur' : '▶ Écouter'}
                      </button>
                      {playing === it.id && (
                        <div className="job__player">
                          <audio ref={player} controls autoPlay src={fileUrl(it.file)} />
                          <button className="m-btn m-btn--ghost job__link" disabled={it.status === 'done' || !!it.edit} onClick={() => markTime(it, 'start')}>Début ici</button>
                          <button className="m-btn m-btn--ghost job__link" disabled={it.status === 'done' || !!it.edit} onClick={() => markTime(it, 'end')}>Fin ici</button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="options" id="zone-options">
          <div className="m-panel opt">
            <h2 className="opt__title">Redimensionner les images</h2>
            <div className="m-seg" role="group" aria-label="Mode de redimensionnement">
              {([['none', 'Aucun'], ['px', 'Pixels'], ['percent', 'Pourcentage']] as const).map(([m, label]) => (
                <button key={m} aria-pressed={r.mode === m} onClick={() => setResize({ mode: m })}>{label}</button>
              ))}
            </div>
            {r.mode === 'px' && (
              <div className="opt__grid">
                <label>Largeur<input className="m-field" type="number" min={0} value={r.width || ''} placeholder="auto" onChange={(e) => setResize({ width: num(e.target.value) })} /></label>
                <label>Hauteur<input className="m-field" type="number" min={0} value={r.height || ''} placeholder="auto" onChange={(e) => setResize({ height: num(e.target.value) })} /></label>
              </div>
            )}
            {r.mode === 'percent' && (
              <label className="opt__row">Taille (%)<input className="m-field opt__short" type="number" min={1} max={1000} value={r.percent ?? 100} onChange={(e) => setResize({ percent: Math.max(1, num(e.target.value)) })} /></label>
            )}
            {r.mode === 'px' && (
              <label className="opt__check"><input type="checkbox" checked={r.lock} onChange={(e) => setResize({ lock: e.target.checked })} /> Verrouiller le ratio</label>
            )}
            {r.mode === 'px' && r.lock && <p className="opt__hint">Avec les deux valeurs, l'image tient dans le cadre sans être déformée.</p>}
            {!hasKind('image') && <p className="opt__hint">Concerne les images de la liste.</p>}
          </div>

          <div className="m-panel opt">
            <h2 className="opt__title">PDF (depuis texte ou Markdown)</h2>
            <label className="opt__row">Marges (mm)
              <input className="m-field opt__short" type="number" min={0} max={60} value={options.pdf.marginMm}
                onChange={(e) => setOptions((o) => ({ ...o, pdf: { marginMm: Math.min(60, num(e.target.value)) } }))} />
            </label>
            <p className="opt__hint">Format A4.{hasPdfOut ? '' : ' Concerne les .txt et .md vers PDF.'}</p>
          </div>

          <div className="m-panel opt">
            <h2 className="opt__title">EPUB (depuis Markdown)</h2>
            <label>Titre<input className="m-field" value={options.epub.title} placeholder="Premier titre du texte" onChange={(e) => setEpub({ title: e.target.value })} /></label>
            <label>Auteur<input className="m-field" value={options.epub.author} onChange={(e) => setEpub({ author: e.target.value })} /></label>
            <label>Langue
              <select className="m-field" value={options.epub.language} onChange={(e) => setEpub({ language: e.target.value })}>
                <option value="fr">Français</option><option value="en">Anglais</option><option value="de">Allemand</option>
                <option value="es">Espagnol</option><option value="it">Italien</option>
              </select>
            </label>
            <div className="opt__cover">
              <button className="m-btn" onClick={pickCover}>Couverture…</button>
              <span className="opt__file" title={options.epub.cover}>{options.epub.cover ? basename(options.epub.cover) : 'Aucune'}</span>
              {options.epub.cover && <button className="m-icon-btn" title="Retirer la couverture" onClick={() => setEpub({ cover: '' })}>✖</button>}
            </div>
            <p className="opt__hint">Les images locales du texte sont embarquées ; la table des matières vient des titres.</p>
          </div>

          <div className="m-panel opt" id="zone-audio">
            <h2 className="opt__title">Audio (et son des vidéos)</h2>
            <label className="opt__row">Débit MP3
              <select className="m-field opt__short" value={options.audio.bitrate}
                onChange={(e) => setOptions((o) => ({ ...o, audio: { bitrate: Number(e.target.value) } }))}>
                {AUDIO_BITRATES.map((b) => <option key={b} value={b}>{b} kbit/s</option>)}
              </select>
            </label>
            <p className="opt__hint">Passage à extraire : début et fin sur chaque ligne (m:ss), vides = tout le fichier.</p>
            <p className="opt__hint">« ✂ Éditer » : onde du son, zones à garder ou à supprimer à la souris ; les morceaux gardés sont mis bout à bout.</p>
            <p className="opt__hint">« Même format » découpe sans réencoder (sans perte, coupes à quelques centièmes près) ; il faut un passage.</p>
          </div>
        </aside>
      </main>

      <footer className="app__foot">
        <div className="foot__out">
          <span className="foot__label">Dossier de sortie</span>
          <span className="foot__path" title={outputDir}>{outputDir || '…'}</span>
          <button className="m-btn" onClick={pickFolder} disabled={running}>Choisir…</button>
        </div>
        <span className="app__spacer" />
        {notice && <span className="foot__notice" role="status">{notice}</span>}
        {running && <button className="m-btn" onClick={() => window.api.cancel()}>Annuler la suite</button>}
        <button className="m-btn m-btn--primary" onClick={start} disabled={running || !todo.length || !outputDir}>
          {running ? <><span className="m-spinner" role="status" aria-label="Travail en cours" /> Conversion…</> : `Convertir${todo.length ? ` (${todo.length})` : ''}`}
        </button>
      </footer>

      {dragging && <div className="overlay-drop">Dépose les fichiers pour les ajouter</div>}

      {dialog && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label={dialog.title}>
          <div className="modal m-panel">
            <h2 className="opt__title">{dialog.title}</h2>
            {dialog.lines.map((l) => <p key={l}>{l}</p>)}
            <p className="opt__hint">{dialog.hint}</p>
            {dialog.busy && <p>{dialog.busy}</p>}
            <div className="modal__actions">
              <button className="m-btn" onClick={() => setDialog(null)} disabled={!!dialog.busy}>Plus tard</button>
              <button className="m-btn m-btn--primary" disabled={!!dialog.busy}
                onClick={async () => {
                  try { const msg = await dialog.run(); setDialog({ ...dialog, busy: msg }); }
                  catch (e) { setDialog({ ...dialog, busy: e instanceof Error ? e.message : String(e) }); }
                }}>{dialog.confirmLabel}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
