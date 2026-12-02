import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AUDIO_BITRATES, TARGET_LABEL, extOf, formatInstant, formatTime, isYoutubeUrl, kindOf, parseTime, targetsFor,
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
  /** YouTube vers image : instant de l'image (« m:ss,cc », vide = début de la vidéo). */
  at: string;
  /** Réglages propres à la ligne (taille, marges, EPUB, débit). */
  opts: ConvertOptions;
  /** Réglages dépliés. */
  showOpts: boolean;
}

const KIND_LABEL: Record<Kind, string> = { image: 'Image', txt: 'Texte', md: 'Markdown', pdf: 'PDF', epub: 'EPUB', audio: 'Audio', video: 'Vidéo', youtube: 'YouTube' };
const KIND_ICON: Record<Kind, string> = { image: '🖼', txt: '📄', md: '📄', pdf: '📄', epub: '📖', audio: '🎵', video: '🎬', youtube: '▶' };
const isMedia = (k: Kind) => k === 'audio' || k === 'video';
/** Formats proposés dans « Images vers » (PDF compris). */
type ImageTarget = ImageFormat | 'pdf';
const IMAGE_OUT = targetsFor('image') as ImageTarget[];
/** YouTube vers une image (PNG / JPG à un instant). */
const isFrameTarget = (it: Item) => it.kind === 'youtube' && (it.target === 'png' || it.target === 'jpg');
/** Ligne avec un passage (début / fin) : audio, vidéo, YouTube vers MP3 ou MP4. */
const hasPassage = (it: Item) => isMedia(it.kind) || (it.kind === 'youtube' && (it.target === 'mp3' || it.target === 'mp4'));
/** Ligne dont le son s'édite dans l'éditeur de découpe (YouTube : MP3 seulement). */
const canEdit = (it: Item) => isMedia(it.kind) || (it.kind === 'youtube' && it.target === 'mp3');
/** Libellé d'un format de sortie (YouTube : « Image PNG » plutôt que « PNG »). */
const targetLabel = (kind: Kind, t: Target) => (kind === 'youtube' && (t === 'png' || t === 'jpg') ? `Image ${TARGET_LABEL[t]}` : TARGET_LABEL[t]);
/** Ligne sans conversion possible (EPUB ajouté : aperçu seulement). */
const previewOnly = (k: Kind) => targetsFor(k).length === 0;
const STATUS_LABEL: Record<Item['status'], string> = {
  idle: '○ En attente', queued: '○ En file', running: '◔ En cours', done: '✔ Terminé', error: '✖ Erreur', cancelled: '– Annulé',
};

/** Familles listées dans les Paramètres : (famille, libellé, entrées). */
const CONVERSIONS: [Kind, string, string][] = [
  ['image', 'Images', 'PNG, JPG, WebP, AVIF, GIF, TIFF, BMP, ICO, SVG'],
  ['txt', 'Texte', '.txt'], ['md', 'Markdown', '.md'], ['pdf', 'PDF', 'avec texte'], ['epub', 'EPUB', 'ajouté à la liste'],
  ['audio', 'Audio', 'MP3, WAV, FLAC, OGG, M4A, AAC, OPUS, WMA'], ['video', 'Vidéo', 'son de MP4, MKV, MOV, AVI'], ['youtube', 'YouTube', 'lien'],
];

/** Réglages utiles à une ligne selon son format d'entrée et de sortie (null = aucun). */
type Section = 'resize' | 'pdf' | 'epub' | 'audio';
function settingsOf(it: Item): Section | null {
  if (it.kind === 'image') return it.target === 'pdf' ? 'pdf' : 'resize';
  if (it.kind === 'txt') return 'pdf';
  if (it.kind === 'md') return it.target === 'epub' ? 'epub' : 'pdf';
  if (isMedia(it.kind) || it.kind === 'youtube') return it.target === 'mp3' ? 'audio' : null;
  return null;
}

const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0));

/** Réglages d'une ligne : seulement ceux qui concernent son format. */
function LineSettings({ it, set, pickCover, disabled }: { it: Item; set: (patch: Partial<ConvertOptions>) => void; pickCover: () => void; disabled: boolean }) {
  const o = it.opts;
  const r = o.resize;
  const setResize = (patch: Partial<ConvertOptions['resize']>) => set({ resize: { ...r, ...patch } });
  const setEpub = (patch: Partial<ConvertOptions['epub']>) => set({ epub: { ...o.epub, ...patch } });
  switch (settingsOf(it)) {
    case 'resize': return (
      <fieldset className="opt" disabled={disabled}>
        <h3 className="set__title">Redimensionner l'image</h3>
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
      </fieldset>
    );
    case 'pdf': return (
      <fieldset className="opt" disabled={disabled}>
        <h3 className="set__title">PDF</h3>
        <label className="opt__row">Marges (mm)
          <input className="m-field opt__short" type="number" min={0} max={60} value={o.pdf.marginMm}
            onChange={(e) => set({ pdf: { marginMm: Math.min(60, num(e.target.value)) } })} />
        </label>
        <p className="opt__hint">Format A4.{it.kind === 'image' ? ' Une page, en paysage si l\'image est plus large que haute, centrée, sans perte de qualité.' : ''}</p>
      </fieldset>
    );
    case 'epub': return (
      <fieldset className="opt opt--epub" disabled={disabled}>
        <h3 className="set__title">EPUB</h3>
        <label>Titre<input className="m-field" value={o.epub.title} placeholder="Premier titre du texte" onChange={(e) => setEpub({ title: e.target.value })} /></label>
        <label>Auteur<input className="m-field" value={o.epub.author} onChange={(e) => setEpub({ author: e.target.value })} /></label>
        <label>Langue
          <select className="m-field" value={o.epub.language} onChange={(e) => setEpub({ language: e.target.value })}>
            <option value="fr">Français</option><option value="en">Anglais</option><option value="de">Allemand</option>
            <option value="es">Espagnol</option><option value="it">Italien</option>
          </select>
        </label>
        <div className="opt__cover">
          <button className="m-btn" onClick={pickCover}>Couverture…</button>
          <span className="opt__file" title={o.epub.cover}>{o.epub.cover ? basename(o.epub.cover) : 'Aucune'}</span>
          {o.epub.cover && <button className="m-icon-btn" title="Retirer la couverture" onClick={() => setEpub({ cover: '' })}>✖</button>}
        </div>
      </fieldset>
    );
    case 'audio': return (
      <fieldset className="opt" disabled={disabled}>
        <h3 className="set__title">MP3</h3>
        <label className="opt__row">Débit
          <select className="m-field opt__short" value={o.audio.bitrate} onChange={(e) => set({ audio: { bitrate: Number(e.target.value) } })}>
            {AUDIO_BITRATES.map((b) => <option key={b} value={b}>{b} kbit/s</option>)}
          </select>
        </label>
      </fieldset>
    );
    default: return null;
  }
}

const STORAGE ='convertisseur.settings.v1';
interface Saved { options: ConvertOptions; outputDir: string; imageTarget: ImageTarget }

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
/** Message d'une erreur venue du côté main, sans le préfixe technique d'Electron. */
const errorText = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));

/** Passages d'une ligne audio, prêts à envoyer (NaN si saisie invalide : le côté main renvoie une erreur claire). */
const cutsOf = (it: Item): Cut[] | undefined => {
  if (!hasPassage(it)) return undefined;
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
  const [imageTarget, setImageTarget] = useState<ImageTarget>(IMAGE_OUT.includes(saved.imageTarget as ImageTarget) ? saved.imageTarget! : 'png');
  const [link, setLink] = useState('');
  const [showLink, setShowLink] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  /** Outil YouTube : version, ou message de la mise à jour. */
  const [ytTool, setYtTool] = useState('');
  const [ytBusy, setYtBusy] = useState(false);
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

  // Instant choisi dans une fenêtre « Choisir l'image » (même règle que la découpe).
  useEffect(() => window.api.onFrameResult((r) => {
    setItems((list) => list.map((it) => (it.id === r.id && (it.status === 'idle' || it.status === 'error' || it.status === 'cancelled')
      ? { ...it, at: formatInstant(r.at), status: 'idle', error: undefined } : it)));
  }), []);

  // Mise à jour au démarrage.
  useEffect(() => {
    void checkUpdate(makeUpdateAdapter((d) => setDialog(d), setVersion));
  }, []);

  // Version de l'outil YouTube (affichée dans le panneau YouTube).
  useEffect(() => {
    window.api.youtubeToolVersion().then((v) => setYtTool(`Outil YouTube : ${v}`), (e) => setYtTool(errorText(e)));
  }, []);

  // Poids et miniature du fichier d'entrée ; YouTube : titre, durée et miniature de la vidéo.
  const loadInfo = useCallback(async (it: Item) => {
    if (it.kind === 'youtube') {
      try {
        const yt = await window.api.youtubeInfo(it.file);
        setItems((list) => list.map((x) => (x.file === it.file ? { ...x, name: yt.title, thumb: yt.thumb, duration: yt.duration } : x)));
      } catch (e) {
        setItems((list) => list.map((x) => (x.file === it.file && x.status === 'idle' ? { ...x, status: 'error', error: errorText(e) } : x)));
      }
      return;
    }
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
      const name = kind === 'youtube' ? 'Vidéo YouTube (lecture des infos…)' : basename(file);
      fresh.push({ id: String(nextId++), file, name, kind, target, status: 'idle', progress: 0, start: '', end: '', at: '', opts: structuredClone(options), showOpts: false });
    }
    setNotice(skipped ? `${skipped} élément(s) ignoré(s) : format non pris en charge.` : '');
    const added = fresh.filter((f) => !items.some((l) => l.file === f.file && l.status === 'idle' && l.target === f.target));
    setItems((list) => [...list, ...added]);
    for (const it of added) void loadInfo(it);
  }, [imageTarget, items, loadInfo, options]);

  // Colle un ou plusieurs liens YouTube (séparés par des espaces ou des retours à la ligne).
  const addLinks = () => {
    const links = link.split(/\s+/).filter(Boolean);
    if (!links.length) return;
    const bad = links.filter((l) => !isYoutubeUrl(l));
    if (bad.length) { setNotice(`Lien YouTube non reconnu : ${bad[0]}`); return; }
    addFiles(links);
    setLink('');
    setShowLink(false);
  };

  // Duplique une source (même fichier, autre format de sortie) pour obtenir une 2e conversion.
  // YouTube vers image : même format, pour prendre une autre image de la vidéo.
  const duplicate = (it: Item) => {
    const target = isFrameTarget(it) ? it.target : targetsFor(it.kind).find((t) => t !== it.target && !items.some((x) => x.file === it.file && x.target === t && x.status !== 'done')) ?? it.target;
    const copy: Item = { ...it, opts: structuredClone(it.opts), id: String(nextId++), target, status: 'idle', progress: 0, output: undefined, outputSize: undefined, error: undefined };
    setItems((list) => { const i = list.findIndex((x) => x.id === it.id); return [...list.slice(0, i + 1), copy, ...list.slice(i + 1)]; });
  };

  // Supprime le fichier créé (corbeille) et remet la ligne en attente.
  const trashOutput = async (it: Item) => {
    await window.api.trash(it.output!);
    setItems((list) => list.map((x) => (x.id === it.id ? { ...x, status: 'idle', progress: 0, output: undefined, outputSize: undefined } : x)));
  };

  const pick = async () => addFiles(await window.api.pickFiles());
  const pickFolder = async () => { const d = await window.api.pickFolder(); if (d) setOutputDir(d); };
  const pickCover = async (it: Item) => { const c = await window.api.pickCover(); if (c) setOpts(it, { epub: { ...it.opts.epub, cover: c } }); };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    addFiles(Array.from(e.dataTransfer.files).map((f) => window.api.pathOf(f)).filter(Boolean));
  };

  const todo = items.filter((i) => i.status !== 'done' && !previewOnly(i.kind));
  /** Lance une liste de lignes : toutes (bouton du bas) ou une seule (bouton de la ligne). */
  const startJobs = async (list: Item[]) => {
    if (!list.length || running || !outputDir) return;
    setRunning(true);
    setNotice('');
    const jobs = list.map((i) => ({
      id: i.id, file: i.file, target: i.target, cuts: cutsOf(i), options: i.opts,
      // YouTube : fichier nommé d'après le titre ; image à l'instant choisi.
      name: i.kind === 'youtube' ? i.name : undefined,
      at: isFrameTarget(i) ? parseTime(i.at) ?? 0 : undefined,
    }));
    setItems((l) => l.map((i) => (list.includes(i) ? { ...i, status: 'queued', progress: 0, error: undefined } : i)));
    try { await window.api.run({ jobs, outputDir, options }); } catch (e) { setNotice(e instanceof Error ? e.message : String(e)); }
    setRunning(false);
  };
  const start = () => startJobs(todo);

  const setItem = (id: string, patch: Partial<Item>) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const preview = (file: string) => window.api.preview(file).catch((e) => setNotice(e instanceof Error ? e.message : String(e)));
  const openEditor = (it: Item) => window.api.openEditor({ id: it.id, file: it.file, name: it.kind === 'youtube' ? it.name : undefined, edit: editOf(it) })
    .catch((e) => setNotice(errorText(e)));
  const openFrame = (it: Item) => window.api.openFrame({ id: it.id, url: it.file, name: it.name, at: parseTime(it.at) || 0 })
    .catch((e) => setNotice(errorText(e)));
  const updateYoutube = async () => {
    setYtBusy(true);
    setYtTool('Mise à jour de l\'outil YouTube…');
    try { setYtTool(await window.api.youtubeUpdate()); } catch (e) { setYtTool(errorText(e)); }
    setYtBusy(false);
  };
  /** Relève le temps du lecteur dans le début ou la fin du passage. */
  const markTime = (it: Item, field: 'start' | 'end') => { if (player.current) setItem(it.id, { [field]: formatTime(player.current.currentTime, true) }); };
  /** Change les réglages d'une ligne ; ils deviennent aussi ceux des prochaines lignes ajoutées. */
  const setOpts = (it: Item, patch: Partial<ConvertOptions>) => {
    const opts = { ...it.opts, ...patch };
    setItem(it.id, { opts });
    setOptions(opts);
  };
  const doneCount = items.filter((i) => i.status === 'done').length;

  return (
    <div className="app" onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }} onDrop={onDrop}>
      <header className="app__head">
        <h1 className="app__title">Convertisseur</h1>
        <span className="app__version" id="app-version">{version}</span>
        <span className="app__spacer" />
        <button className="m-btn m-btn--ghost" id="bouton-parametres" onClick={() => setShowSettings(true)}>⚙ Paramètres</button>
      </header>

      <main className="app__main">
        <section className="queue m-panel" id="zone-queue">
          <div className="m-panel__head queue__bar">
            <button className="m-btn" onClick={pick} disabled={running}>＋ Ajouter des fichiers</button>
            <button className="m-btn" id="bouton-lien" aria-pressed={showLink} onClick={() => setShowLink((v) => !v)} disabled={running}>＋ Ajouter un lien</button>
            <span className="app__spacer" />
            <button className="m-btn m-btn--ghost" onClick={() => setItems((l) => l.filter((i) => i.status !== 'done'))} disabled={running || !doneCount}>Retirer les terminés</button>
            <button className="m-btn m-btn--ghost" onClick={() => setItems([])} disabled={running || !items.length}>Tout vider</button>
          </div>
          {showLink && (
            <form className="queue__link" id="zone-lien-youtube" onSubmit={(e) => { e.preventDefault(); addLinks(); }}>
              <input className="m-field" value={link} placeholder="Coller un lien YouTube (vidéo MP4, MP3 ou image)" disabled={running} autoFocus
                aria-label="Lien YouTube" onChange={(e) => setLink(e.target.value)} />
              <button className="m-btn" type="submit" disabled={running || !link.trim()}>＋ Ajouter la vidéo</button>
            </form>
          )}

          {items.length === 0 ? (
            <div className={`drop ${dragging ? 'drop--over' : ''}`} id="zone-drop">
              <div className="drop__icon">📂</div>
              <p className="drop__text">Glisse des fichiers ici</p>
              <p className="drop__hint">Images (PNG, JPG, WebP, AVIF, GIF, TIFF, BMP, ICO, SVG), texte et Markdown, PDF, EPUB (aperçu), audio (MP3, WAV, FLAC, OGG, M4A, AAC, OPUS, WMA) et vidéo (MP4, MKV, MOV, AVI)</p>
              <p className="drop__hint">ou utilise « Ajouter un lien » pour une vidéo YouTube</p>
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
                        <option key={t} value={t}>→ {targetLabel(it.kind, t)}{t === 'same' ? ` (.${extOf(it.file)})` : ''}</option>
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
                    {!previewOnly(it.kind) && it.status !== 'done' && (
                      <button className="m-btn job__convert" title={running ? 'Une conversion est en cours' : 'Convertir cette ligne seulement'}
                        disabled={running || !outputDir || it.status === 'queued' || it.status === 'running'} onClick={() => void startJobs([it])}>Convertir</button>
                    )}
                    {settingsOf(it) && <button className="m-btn m-btn--ghost" aria-pressed={it.showOpts} title="Réglages de cette ligne"
                      onClick={() => setItem(it.id, { showOpts: !it.showOpts })}>⚙ Réglages</button>}
                    {!previewOnly(it.kind) && <button className="m-icon-btn" title="Dupliquer pour un autre format ou un autre passage" disabled={running} onClick={() => duplicate(it)}>⧉</button>}
                    {it.status === 'done' && it.output && <button className="m-icon-btn" title="Supprimer le fichier créé (corbeille)" disabled={running} onClick={() => void trashOutput(it)}>🗑</button>}
                    <button className="m-icon-btn" title="Retirer de la liste" disabled={running && (it.status === 'running' || it.status === 'queued')}
                      onClick={() => setItems((l) => l.filter((x) => x.id !== it.id))}>✖</button>
                  </div>
                  {isFrameTarget(it) && (
                    <div className="job__audio">
                      <span className="job__kind">Image</span>
                      <label className="job__time">à
                        <input className={`m-field ${badTime(it.at) ? 'job__time--bad' : ''}`} value={it.at} placeholder="0:00"
                          disabled={running || it.status === 'done'} onChange={(e) => setItem(it.id, { at: e.target.value })} />
                      </label>
                      <button className="m-btn m-btn--ghost job__link" title="Vidéo téléchargée puis lue : choisir l'image à l'image près"
                        disabled={running || it.status === 'done'} onClick={() => void openFrame(it)}>🖼 Choisir l'image</button>
                    </div>
                  )}
                  {hasPassage(it) && (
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
                      {canEdit(it) && (
                        <button className="m-btn m-btn--ghost job__link" title="Onde du son : choisir à la souris les zones à garder ou à supprimer"
                          disabled={running || it.status === 'done' || it.duration === undefined} onClick={() => void openEditor(it)}>✂ Éditer</button>
                      )}
                      {isMedia(it.kind) && (
                        <button className="m-btn m-btn--ghost job__link" onClick={() => setPlaying(playing === it.id ? null : it.id)}>
                          {playing === it.id ? '■ Fermer le lecteur' : '▶ Écouter'}
                        </button>
                      )}
                      {playing === it.id && isMedia(it.kind) && (
                        <div className="job__player">
                          <audio ref={player} controls autoPlay src={fileUrl(it.file)} />
                          <button className="m-btn m-btn--ghost job__link" disabled={it.status === 'done' || !!it.edit} onClick={() => markTime(it, 'start')}>Début ici</button>
                          <button className="m-btn m-btn--ghost job__link" disabled={it.status === 'done' || !!it.edit} onClick={() => markTime(it, 'end')}>Fin ici</button>
                        </div>
                      )}
                    </div>
                  )}
                  {it.showOpts && settingsOf(it) && (
                    <div className="job__opts" id={`reglages-${it.id}`}>
                      <LineSettings it={it} set={(patch) => setOpts(it, patch)} pickCover={() => void pickCover(it)}
                        disabled={running || it.status === 'done'} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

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

      {showSettings && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label="Paramètres" onClick={(e) => { if (e.target === e.currentTarget) setShowSettings(false); }}>
          <div className="modal modal--wide m-panel" id="zone-parametres">
            <h2 className="opt__title">Paramètres</h2>

            <section className="set">
              <h3 className="set__title">Format d'image par défaut</h3>
              <label className="opt__row">Nouvelles images vers
                <select className="m-field opt__short" value={imageTarget} onChange={(e) => setImageTarget(e.target.value as ImageTarget)}>
                  {IMAGE_OUT.map((t) => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
                </select>
              </label>
              <p className="opt__hint">Appliqué aux images ajoutées ensuite ; chaque ligne garde son propre format.</p>
            </section>

            <section className="set" id="zone-conversions">
              <h3 className="set__title">Conversions possibles</h3>
              <ul className="set__list">
                {CONVERSIONS.map(([kind, label, from]) => (
                  <li key={kind}>
                    <strong>{label}</strong> ({from}) → {previewOnly(kind) ? 'aperçu seulement' : targetsFor(kind).map((t) => targetLabel(kind, t)).join(', ')}
                  </li>
                ))}
              </ul>
              <p className="opt__hint">Vidéo YouTube : MP4 (1080p au plus), MP3, ou image à un instant. Seulement les vidéos dont Merle a les droits, ou libres de droits.</p>
            </section>

            <section className="set" id="zone-youtube">
              <h3 className="set__title">Outil YouTube</h3>
              <button className="m-btn" onClick={() => void updateYoutube()} disabled={ytBusy}>
                {ytBusy && <span className="m-spinner" role="status" aria-label="Mise à jour en cours" />} Mettre à jour l'outil YouTube
              </button>
              <p className="opt__hint" id="youtube-outil">{ytTool || '…'}</p>
              <p className="opt__hint">À faire quand YouTube refuse les téléchargements.</p>
            </section>

            <div className="modal__actions">
              <button className="m-btn m-btn--primary" onClick={() => setShowSettings(false)}>Fermer</button>
            </div>
          </div>
        </div>
      )}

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
