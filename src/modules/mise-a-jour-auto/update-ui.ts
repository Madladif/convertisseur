// Côté interface : au démarrage, l'app regarde s'il existe une version plus récente dans le dossier de publication.
import type { UpdateAdapter } from './adapter.js';
import type { UpdateInfo } from './updater.js';

/**
 * Propose d'installer la version trouvée (si elle existe et si l'installation est possible).
 * À utiliser aussi pour une vérification manuelle (bouton « Vérifier » des paramètres) : `offerUpdate(adapter, info)`.
 */
export function offerUpdate(a: UpdateAdapter, info: UpdateInfo): void {
  if (!info.available || !info.canInstall) return;
  a.ask({
    title: 'Mise à jour disponible',
    lines: [`La version ${info.available.version} ${a.ofApp} est disponible (installée : ${info.current}).`],
    hint: `${a.appName} se ferme, installe la mise à jour puis se rouvre, en quelques secondes. ${a.dataNote} « ${a.laterLabel} » repousse la mise à jour au prochain démarrage.`,
    confirmLabel: 'Mettre à jour maintenant',
    run: async () => {
      await a.install();
      return `Mise à jour en cours : ${a.appName} se rouvre dans un instant…`; // la fenêtre reste affichée jusqu'à la fermeture
    },
  });
}

/** Au démarrage : affiche la version et propose une mise à jour s'il y en a une. Silencieux en cas d'erreur. */
export async function checkUpdate(a: UpdateAdapter): Promise<void> {
  let info: UpdateInfo;
  try { info = await a.getInfo(); } catch { return; }
  a.showVersion(`${a.appName} ${info.current}`);
  offerUpdate(a, info);
}
