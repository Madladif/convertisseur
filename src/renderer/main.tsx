import { createRoot } from 'react-dom/client';
import './merle-ui.css';
import './style.css';
import { App } from './App';
import { Preview } from './Preview';

// Même page pour les deux fenêtres : « #preview » = fenêtre d'aperçu EPUB.
const isPreview = location.hash === '#preview';
createRoot(document.getElementById('root')!).render(isPreview ? <Preview /> : <App />);
