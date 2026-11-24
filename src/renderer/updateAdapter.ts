// Adaptateur du module mise-a-jour-auto : relie le module à l'interface de Convertisseur.
import type { UpdateAdapter, UpdateDialog } from '../modules/mise-a-jour-auto/adapter';

/** `ask` affiche la boîte « Mise à jour disponible » (fournie par l'App) ; `showVersion` met à jour l'en-tête. */
export function makeUpdateAdapter(ask: (d: UpdateDialog) => void, showVersion: (t: string) => void): UpdateAdapter {
  return {
    appName: 'Convertisseur',
    ofApp: 'de Convertisseur',
    laterLabel: 'Plus tard',
    dataNote: 'Tes réglages ne changent pas.',
    getInfo: () => window.api.updateInfo(),
    install: () => window.api.updateInstall(),
    showVersion,
    ask,
  };
}
