// Fenêtre de l'éditeur de découpe : onde du son, zones tracées à la souris (gardées ou supprimées),
// zoom à la molette, écoute du résultat (les zones supprimées sont sautées).
import { useEffect, useMemo, useRef, useState } from 'react';
import { MIN_ZONE, keptZones, normalizeZones, totalLength, type EditMode, type Zone } from '../shared/audioEdit';
import { formatTime } from '../shared/formats';
import type { EditorData } from '../shared/types';
import { fileUrl } from './fileUrl';

/** Distance (px) à laquelle on attrape le bord d'une zone. */
const EDGE_PX = 6;
/** Hauteur de la règle des temps (haut) et de la bande des temps de zones (bas). */
const RULER_H = 18;
const LABEL_H = 18;
/** Zoom au plus serré : une seconde sur toute la largeur. */
const MIN_SPAN = 1;
/** Pas de la règle possibles (s) ; on prend le premier qui laisse assez de place entre deux repères. */
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

type Drag =
  | { type: 'new'; anchor: number; x: number; moved: boolean }
  | { type: 'resize'; index: number; edge: 'start' | 'end' };
type Play = 'off' | 'free' | 'result';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const errorText = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));

export function Editor() {
  const [data, setData] = useState<EditorData | null>(null);
  const [error, setError] = useState('');
  /** YouTube : téléchargement en cours (0 à 100), null sinon. */
  const [download, setDownload] = useState<number | null>(null);
  const [mode, setMode] = useState<EditMode>('keep');
  const [zones, setZones] = useState<Zone[]>([]);
  /** Zone en cours de tracé (pas encore ajoutée). */
  const [pending, setPending] = useState<Zone | null>(null);
  const [view, setView] = useState({ start: 0, end: 1 });
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState<Play>('off');
  const [audioError, setAudioError] = useState(false);
  const [size, setSize] = useState({ w: 800, h: 200 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const drag = useRef<Drag | null>(null);

  const duration = data?.duration ?? 1;
  const span = view.end - view.start;
  const kept = useMemo(() => (data ? keptZones({ mode, zones }, data.duration) : []), [data, mode, zones]);
  const keptRef = useRef(kept);
  keptRef.current = kept;
  /** Crête la plus haute du fichier : l'onde est mise à l'échelle dessus. */
  const peakMax = useMemo(() => {
    let m = 1;
    if (data) for (const p of data.peaks) if (p > m) m = p;
    return m;
  }, [data]);

  // YouTube : progression du téléchargement de la vidéo avant l'analyse du son.
  useEffect(() => window.api.onDownloadProgress(setDownload), []);

  // Chargement : fichier, onde (calculée par FFmpeg côté main) et découpe de départ.
  useEffect(() => {
    void (async () => {
      try {
        const d = await window.api.editorData();
        document.title = `Découpe : ${d.name}`;
        setData(d);
        setMode(d.edit.mode);
        setZones(normalizeZones(d.edit.zones, d.duration));
        setView({ start: 0, end: d.duration });
      } catch (e) { setError(errorText(e)); }
    })();
  }, []);

  // Taille de la zone de dessin.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);

  const xOf = (t: number) => ((t - view.start) / span) * size.w;
  const timeAt = (clientX: number) => {
    const r = canvas.current!.getBoundingClientRect();
    return clamp(view.start + ((clientX - r.left) / r.width) * span, 0, duration);
  };
  const edgeAt = (x: number) => {
    for (const [index, z] of zones.entries()) {
      if (Math.abs(xOf(z.start) - x) <= EDGE_PX) return { index, edge: 'start' as const };
      if (Math.abs(xOf(z.end) - x) <= EDGE_PX) return { index, edge: 'end' as const };
    }
    return null;
  };
  const zoneAt = (t: number) => zones.findIndex((z) => t >= z.start && t <= z.end);

  // Dessin : règle, zones, onde (morceaux gardés en couleur), temps des zones.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !data) return;
    const { w, h } = size;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(document.documentElement);
    const token = (name: string) => css.getPropertyValue(name).trim();
    const primary = token('--color-primary'), muted = token('--muted'), text = token('--text'), border = token('--border'), err = token('--st-out');
    g.font = `11px ${token('--font') || 'sans-serif'}`;
    g.fillStyle = token('--bg-chrome');
    g.fillRect(0, 0, w, h);

    const top = RULER_H, bottom = h - LABEL_H, mid = (top + bottom) / 2, amp = (bottom - top) / 2 - 2;
    const x = (t: number) => ((t - view.start) / span) * w;

    // Règle des temps.
    const step = STEPS.find((s) => (s / span) * w >= 70) ?? 3600;
    g.fillStyle = muted;
    g.strokeStyle = border;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    for (let t = Math.ceil(view.start / step) * step; t <= view.end; t += step) {
      const px = Math.round(x(t)) + 0.5;
      g.beginPath(); g.moveTo(px, 0); g.lineTo(px, top); g.stroke();
      g.fillText(formatTime(t, step < 1), px + 3, top / 2);
    }
    g.beginPath(); g.moveTo(0, top + 0.5); g.lineTo(w, top + 0.5); g.moveTo(0, bottom + 0.5); g.lineTo(w, bottom + 0.5); g.stroke();

    // Fond des zones sélectionnées.
    const shown = pending ? [...zones, pending] : zones;
    g.globalAlpha = 0.18;
    g.fillStyle = mode === 'keep' ? primary : err;
    for (const z of shown) g.fillRect(x(z.start), top, x(z.end) - x(z.start), bottom - top);
    g.globalAlpha = 1;

    // Onde : une colonne par pixel ; couleur si le moment est gardé.
    const pps = data.peaksPerSecond, peaks = data.peaks;
    const keptNow = pending ? keptZones({ mode, zones: [...zones, pending] }, data.duration) : kept;
    for (let px = 0; px < w; px++) {
      const t0 = view.start + (px / w) * span, t1 = t0 + span / w;
      const i0 = Math.floor(t0 * pps), i1 = Math.max(i0 + 1, Math.ceil(t1 * pps));
      let m = 0;
      for (let i = i0; i < i1 && i < peaks.length; i++) if (peaks[i] > m) m = peaks[i];
      const hgt = Math.max(0.5, (m / peakMax) * amp);
      const tc = (t0 + t1) / 2;
      const on = keptNow.some((z) => tc >= z.start && tc < z.end);
      g.fillStyle = on ? primary : muted;
      g.globalAlpha = on ? 1 : 0.45;
      g.fillRect(px, mid - hgt, 1, hgt * 2);
    }
    g.globalAlpha = 1;

    // Bords et temps des zones.
    g.strokeStyle = mode === 'keep' ? primary : err;
    g.fillStyle = text;
    g.textAlign = 'center';
    for (const z of shown) {
      const a = x(z.start), b = x(z.end);
      g.beginPath(); g.moveTo(Math.round(a) + 0.5, top); g.lineTo(Math.round(a) + 0.5, bottom); g.moveTo(Math.round(b) - 0.5, top); g.lineTo(Math.round(b) - 0.5, bottom); g.stroke();
      const label = `${formatTime(z.start, true)} – ${formatTime(z.end, true)}`;
      const lw = g.measureText(label).width;
      if (b > 0 && a < w) g.fillText(label, clamp((a + b) / 2, lw / 2 + 2, w - lw / 2 - 2), bottom + LABEL_H / 2);
    }
  }, [data, zones, pending, mode, kept, view, size, span, peakMax]);

  // Souris : tracer une zone, ajuster un bord, retirer une zone, placer la lecture.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = drag.current;
      if (!d) return;
      const t = timeAt(e.clientX);
      if (d.type === 'new') {
        if (!d.moved && Math.abs(e.clientX - d.x) < 4) return;
        d.moved = true;
        setPending({ start: Math.min(d.anchor, t), end: Math.max(d.anchor, t) });
      } else {
        setZones((zs) => zs.map((z, i) => (i !== d.index ? z
          : d.edge === 'start' ? { start: Math.min(t, z.end - MIN_ZONE), end: z.end } : { start: z.start, end: Math.max(t, z.start + MIN_ZONE) })));
      }
    };
    const onUp = (e: MouseEvent) => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      const t = timeAt(e.clientX);
      if (d.type === 'resize') { setZones((zs) => normalizeZones(zs, duration)); return; }
      setPending(null);
      if (d.moved) { setZones((zs) => normalizeZones([...zs, { start: Math.min(d.anchor, t), end: Math.max(d.anchor, t) }], duration)); return; }
      const i = zoneAt(t);
      if (i >= 0) setZones((zs) => zs.filter((_, k) => k !== i));
      else seek(t);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  });

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x = e.clientX - canvas.current!.getBoundingClientRect().left;
    const edge = edgeAt(x);
    drag.current = edge ? { type: 'resize', ...edge } : { type: 'new', anchor: timeAt(e.clientX), x: e.clientX, moved: false };
  };
  // Forme du pointeur selon ce qu'il y a dessous.
  const onHover = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (drag.current) return;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    e.currentTarget.style.cursor = edgeAt(x) ? 'col-resize' : zoneAt(timeAt(e.clientX)) >= 0 ? 'pointer' : 'crosshair';
  };

  // Molette : zoom autour du pointeur ; Maj + molette (ou défilement horizontal) : se déplacer.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !data) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      setView((v) => {
        const s = v.end - v.start;
        if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          const start = clamp(v.start + ((e.shiftKey ? e.deltaY : e.deltaX) / r.width) * s, 0, data.duration - s);
          return { start, end: start + s };
        }
        const f = (e.clientX - r.left) / r.width;
        const ns = clamp(s * (e.deltaY > 0 ? 1.25 : 0.8), Math.min(MIN_SPAN, data.duration), data.duration);
        const start = clamp(v.start + f * s - f * ns, 0, data.duration - ns);
        return { start, end: start + ns };
      });
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [data]);

  /** Zoom par les boutons, autour du centre de la vue. */
  const zoom = (factor: number) => setView((v) => {
    const s = v.end - v.start;
    const ns = clamp(s * factor, Math.min(MIN_SPAN, duration), duration);
    const start = clamp((v.start + v.end) / 2 - ns / 2, 0, duration - ns);
    return { start, end: start + ns };
  });

  // Lecture.
  const seek = (t: number) => { setCursor(t); if (audio.current) audio.current.currentTime = t; };
  const stop = () => { audio.current?.pause(); setPlaying('off'); };
  const playFree = () => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = cursor >= duration - 0.05 ? 0 : cursor;
    void a.play().then(() => setPlaying('free'), () => setAudioError(true));
  };
  /** Écoute du résultat : depuis la lecture si elle est dans un morceau gardé, sinon depuis le morceau suivant. */
  const playResult = () => {
    const a = audio.current;
    if (!a || !kept.length) return;
    const inside = kept.find((z) => cursor >= z.start && cursor < z.end - 0.05);
    const from = inside ? cursor : (kept.find((z) => z.start >= cursor) ?? kept[0]).start;
    a.currentTime = from;
    setCursor(from);
    void a.play().then(() => setPlaying('result'), () => setAudioError(true));
  };

  // Pendant la lecture : suit le temps, saute les zones supprimées, fait défiler la vue.
  useEffect(() => {
    if (playing === 'off') return;
    let id = 0;
    const tick = () => {
      const a = audio.current;
      if (!a) return;
      let t = a.currentTime;
      if (playing === 'result') {
        const k = keptRef.current;
        const next = k.find((z) => t < z.end - 0.02);
        if (!next) { a.pause(); setPlaying('off'); setCursor(k.length ? k[k.length - 1].end : t); return; }
        if (t < next.start - 0.02) { a.currentTime = next.start; t = next.start; }
      }
      setCursor(t);
      setView((v) => {
        const s = v.end - v.start;
        if (t >= v.start && t <= v.end) return v;
        const start = clamp(t - s * 0.1, 0, duration - s);
        return { start, end: start + s };
      });
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, duration]);

  // Espace : lecture / pause.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || (e.target as HTMLElement).tagName === 'INPUT') return;
      e.preventDefault();
      if (playing !== 'off') stop(); else playFree();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) return <div className="preview preview--msg"><p className="preview__error">✖ {error}</p></div>;
  if (!data) {
    return (
      <div className="preview preview--msg">
        <span className="m-spinner" role="status" aria-label="Chargement" />
        {download === null || download >= 100 ? 'Analyse du son…' : `Téléchargement de la vidéo : ${download} %`}
      </div>
    );
  }

  const total = totalLength(kept);
  const whole = kept.length === 1 && kept[0].start === 0 && kept[0].end === duration;
  const cursorX = xOf(cursor);

  return (
    <div className="preview editor" id="zone-editeur">
      <header className="app__head">
        <h1 className="app__title preview__title" title={data.file}>{data.name}</h1>
        <span className="app__version">{formatTime(duration, true)}</span>
      </header>

      <div className="m-panel__head editor__bar">
        <div className="m-seg" role="group" aria-label="Effet de la sélection">
          <button aria-pressed={mode === 'keep'} onClick={() => setMode('keep')}>Garder la sélection</button>
          <button aria-pressed={mode === 'delete'} onClick={() => setMode('delete')}>Supprimer la sélection</button>
        </div>
        <button className="m-btn m-btn--ghost" onClick={() => setZones([])} disabled={!zones.length}>Tout effacer</button>
        <span className="app__spacer" />
        <button className="m-icon-btn" title="Dézoomer" onClick={() => zoom(1.5)} disabled={span >= duration}>－</button>
        <button className="m-icon-btn" title="Zoomer" onClick={() => zoom(1 / 1.5)} disabled={span <= Math.min(MIN_SPAN, duration) + 0.001}>＋</button>
        <button className="m-btn m-btn--ghost" onClick={() => setView({ start: 0, end: duration })} disabled={span >= duration}>Tout voir</button>
      </div>

      <div className="editor__main">
        <div className="editor__wave" ref={box}>
          <canvas ref={canvas} className="editor__canvas" style={{ width: size.w, height: size.h }} onMouseDown={onMouseDown} onMouseMove={onHover} />
          {cursorX >= 0 && cursorX <= size.w && <div className="editor__cursor" style={{ left: cursorX, top: RULER_H, bottom: LABEL_H }} />}
        </div>
        {span < duration && (
          <input className="editor__scroll" type="range" min={0} max={duration - span} step="any" value={view.start} aria-label="Position dans le fichier"
            onChange={(e) => { const start = Number(e.target.value); setView({ start, end: start + span }); }} />
        )}
        <p className="opt__hint">
          Glisser sur l'onde : nouvelle zone · bord d'une zone : l'ajuster · clic sur une zone : la retirer · clic ailleurs : placer la lecture ·
          molette : zoom (Maj + molette : défiler) · Espace : lecture / pause
        </p>
        {zones.length > 0 && (
          <ul className="editor__zones" id="zone-editeur-zones">
            {zones.map((z, i) => (
              <li key={i} className={`editor__zone editor__zone--${mode}`}>
                <button className="editor__zone-time" title="Placer la lecture au début de la zone" onClick={() => seek(z.start)}>
                  {i + 1}. {formatTime(z.start, true)} → {formatTime(z.end, true)} <span className="job__kind">({formatTime(z.end - z.start, true)})</span>
                </button>
                <button className="m-icon-btn" title="Retirer la zone" onClick={() => setZones((zs) => zs.filter((_, k) => k !== i))}>✖</button>
              </li>
            ))}
          </ul>
        )}
        {audioError && <p className="preview__error">Lecture impossible pour ce format ; l'onde et la découpe restent utilisables.</p>}
      </div>

      <footer className="app__foot">
        {playing !== 'off'
          ? <button className="m-btn" onClick={stop}>❚❚ Pause</button>
          : <>
            <button className="m-btn" onClick={playFree} disabled={audioError}>▶ Lecture</button>
            <button className="m-btn" onClick={playResult} disabled={audioError || !kept.length}>▶ Écouter le résultat</button>
          </>}
        <span className="editor__time">{formatTime(cursor, true)}</span>
        <span className="app__spacer" />
        <span className={kept.length ? 'editor__summary' : 'preview__error'} id="editeur-resultat">
          {!kept.length ? 'Rien à garder' : whole ? `Résultat : fichier entier (${formatTime(total, true)})` : `Résultat : ${formatTime(total, true)} · ${kept.length} morceau${kept.length > 1 ? 'x' : ''}`}
        </span>
        <button className="m-btn" onClick={() => window.close()}>Annuler</button>
        <button className="m-btn m-btn--primary" disabled={!kept.length} onClick={() => void window.api.editorApply({ mode, zones })}>Valider</button>
      </footer>
      <audio ref={audio} src={fileUrl(data.file)} preload="auto" onError={() => setAudioError(true)} onEnded={() => setPlaying('off')} />
    </div>
  );
}
