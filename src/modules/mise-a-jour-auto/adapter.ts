// Ce dont le module a besoin de l'app. L'app le fournit dans src/modules/mise-a-jour-auto.adapter.ts.
// Le module n'importe jamais un fichier de l'app.
import type { UpdateInfo } from './updater.js';

/** Boîte de dialogue « Mise à jour disponible » : l'app l'affiche avec ses propres composants. */
export interface UpdateDialog {
  title: string;
  /** Paragraphes d'information. */
  lines: string[];
  /** Remarque en plus petit. */
  hint: string;
  confirmLabel: string;
  /** Lancée au clic sur le bouton ; renvoie le message à afficher pendant que l'app se ferme. */
  run(): Promise<string>;
}

export interface UpdateAdapter {
  /** « Odin » */
  appName: string;
  /** Pour la phrase « La version X <de l'app> est disponible » : « d'Odin », « de Lenneth », « d'Urd ». */
  ofApp: string;
  /** Libellé du bouton qui repousse la mise à jour : « Retour », « Plus tard »… */
  laterLabel: string;
  /** Phrase rassurante propre à l'app : « Tes projets et tes réglages ne changent pas. » */
  dataNote: string;
  /** Interroge le côté main / serveur (route GET ou canal IPC) : renvoie `getUpdateInfo(...)`. */
  getInfo(): Promise<UpdateInfo>;
  /** Demande l'installation (route POST ou canal IPC) : l'app se ferme ensuite. */
  install(): Promise<void>;
  /** Affiche le numéro de version (ex. dans la barre latérale). */
  showVersion(text: string): void;
  /** Affiche la boîte de dialogue. */
  ask(dialog: UpdateDialog): void;
}
