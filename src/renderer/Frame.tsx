// Fenêtre « Choisir l'image » d'une ligne YouTube : lecteur, curseur, pas image par image, « Prendre cette image ».
import { useEffect, useRef, useState } from 'react';
import { formatInstant, formatTime } from '../shared/formats';
import type { FrameData } from '../shared/types';
import { fileUrl } from './fileUrl';

const errorText = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));

export function Frame() {
  const [data, setData] = useState<FrameData | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [time, setTime] = useState(0);
  const [paused, setPaused] = useState(true);
  const video = useRef<HTMLVideoElement>(null);

  // Téléchargement de la vidéo (côté main), avec sa progression.
  useEffect(() => window.api.onDownloadProgress(setProgress), []);
  useEffect(() => {
    void (async () => {
      try {
        const d = await window.api.frameData();
        document.title = `Image : ${d.name}`;
        setData(d);
        setTime(d.at);
      } catch (e) { setError(errorText(e)); }
    })();
  }, []);

  const step = data ? 1 / data.fps : 0.04;
  /** Place la lecture, calée sur une image (léger décalage : le lecteur montre l'image qui commence à cet instant). */
  const seek = (t: number) => {
    const v = video.current;
    if (!v || !data) return;
    const frame = Math.round(Math.min(Math.max(t, 0), data.duration - step) / step);
    v.pause();
    v.currentTime = frame * step + 0.001;
    setTime(frame * step);
  };

  // Clavier : flèches = une image, Maj + flèches = une seconde, Espace = lecture / pause.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const v = video.current;
      if (!v) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        seek(time + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : step));
      } else if (e.key === ' ') {
        e.preventDefault();
        if (v.paused) void v.play(); else v.pause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) return <div className="preview preview--msg"><p className="preview__error">✖ {error}</p></div>;
  if (!data) {
    return (
      <div className="preview preview--msg">
        <span className="m-spinner" role="status" aria-label="Chargement" />
        {progress === null ? 'Préparation de la vidéo…' : `Téléchargement de la vidéo : ${progress} %`}
      </div>
    );
  }

  return (
    <div className="preview frame" id="zone-image">
      <div className="frame__stage">
        <video ref={video} className="frame__video" src={fileUrl(data.file)} preload="auto"
          onLoadedMetadata={(e) => { e.currentTarget.currentTime = data.at + 0.001; }}
          onTimeUpdate={(e) => { if (!e.currentTarget.paused) setTime(e.currentTarget.currentTime); }}
          onPlay={() => setPaused(false)} onPause={(e) => { setPaused(true); setTime(e.currentTarget.currentTime); }}
          onError={() => setError('Lecture impossible de cette vidéo dans l\'application.')} />
      </div>
      <input className="frame__range" type="range" min={0} max={data.duration} step={step} value={time}
        aria-label="Position dans la vidéo" onChange={(e) => seek(Number(e.target.value))} />
      <div className="m-panel__head frame__bar">
        <button className="m-btn m-btn--ghost" title="Reculer d'une seconde (Maj + ←)" onClick={() => seek(time - 1)}>⏪ 1 s</button>
        <button className="m-btn m-btn--ghost" title="Image précédente (←)" onClick={() => seek(time - step)}>◀ Image</button>
        <button className="m-btn" title="Lecture / pause (Espace)" onClick={() => { const v = video.current; if (v) { if (v.paused) void v.play(); else v.pause(); } }}>
          {paused ? '▶ Lecture' : '❚❚ Pause'}
        </button>
        <button className="m-btn m-btn--ghost" title="Image suivante (→)" onClick={() => seek(time + step)}>Image ▶</button>
        <button className="m-btn m-btn--ghost" title="Avancer d'une seconde (Maj + →)" onClick={() => seek(time + 1)}>1 s ⏩</button>
        <span className="frame__time" id="image-instant">{formatInstant(time)} / {formatTime(data.duration)}</span>
        <span className="app__spacer" />
        <button className="m-btn" onClick={() => window.close()}>Annuler</button>
        <button className="m-btn m-btn--primary" onClick={() => { video.current?.pause(); void window.api.frameApply(time); }}>Prendre cette image</button>
      </div>
    </div>
  );
}
