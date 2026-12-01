import { createRoot } from 'react-dom/client';
import './merle-ui.css';
import './style.css';
import { App } from './App';
import { Editor } from './Editor';
import { Frame } from './Frame';
import { Preview } from './Preview';

// Même page pour toutes les fenêtres : « #preview » = aperçu EPUB, « #editor » = éditeur de découpe audio,
// « #frame » = choix de l'image d'une vidéo YouTube.
const pages: Record<string, () => React.JSX.Element> = { '#preview': Preview, '#editor': Editor, '#frame': Frame };
const Page = pages[location.hash] ?? App;
const page = <Page />;
createRoot(document.getElementById('root')!).render(page);
