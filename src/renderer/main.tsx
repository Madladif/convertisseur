import { createRoot } from 'react-dom/client';
import './merle-ui.css';
import './style.css';
import { App } from './App';
import { Editor } from './Editor';
import { Preview } from './Preview';

// Même page pour toutes les fenêtres : « #preview » = aperçu EPUB, « #editor » = éditeur de découpe audio.
const page = location.hash === '#preview' ? <Preview /> : location.hash === '#editor' ? <Editor /> : <App />;
createRoot(document.getElementById('root')!).render(page);
