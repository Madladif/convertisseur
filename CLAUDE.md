# Convertisseur

Application Windows (Electron) pour convertir des fichiers par lot : images, texte, PDF, EPUB.
Interface en français, charte Merle.

## État

- 2026-11-24 : version 0.1.1, premier lot complet (toutes les conversions du ROADMAP).
- Installeur à la racine : `Convertisseur Setup.exe` (copié depuis `release\`).
- Prochaine étape : essais à la main sur de vrais fichiers, puis retours de Benjamin.

## Décisions (2026-11-24, toutes les recommandations de QUESTIONS.md)

- Desktop Electron + TypeScript + Vite + React.
- Redimensionnement : images seulement (px, pourcentage, ratio verrouillable).
- Images : PNG, JPG, WebP, AVIF, GIF, TIFF, BMP, ICO ; SVG en entrée seulement.
- Texte → PDF : .txt et .md, A4, marges réglables.
- PDF → texte / Markdown : PDF avec texte seulement, pas d'OCR.
- Markdown → EPUB : titre, auteur, langue, couverture, images locales, table des matières.
- Sortie : dossier au choix (défaut Documents\Convertisseur), jamais d'écrasement (« nom (2).ext »).

## Structure

- `src/main/` : processus principal (fenêtre, IPC, file de jobs `jobs.ts`).
- `src/main/converters/` : un fichier par type de conversion.
- `src/renderer/` : interface React (`App.tsx`, `style.css`, `merle-ui.css`).
- `src/shared/` : formats et types communs (`formats.ts` = table des conversions).
- `src/modules/mise-a-jour-auto/` : module copié (ne pas modifier ici).
- `scripts/` : scripts du module scripts-electron (ne pas modifier ici).

## Commandes

- `npm run build` : compile main + interface.
- `npm test` : tests des convertisseurs (sans Electron).
- `npm run smoke` : test avec Electron (PDF fabriqué puis relu, interface capturée dans `dist\interface.png`, journal `dist\smoke.log`).
- `npm run icon` puis `npm run dist` : icône et installeur.

## Pièges

- `marked` est un module ESM : toujours via `converters/markdown.ts` (import dynamique).
- `sharp` est natif : `asarUnpack` dans `package.json`, ne pas le retirer.
- La fenêtre cachée d'impression PDF se ferme après chaque conversion : l'app ne doit quitter que sur `window-all-closed` de la fenêtre principale (gérer si on ajoute une 2e fenêtre).
- Electron n'écrit pas toujours dans la console : le smoke écrit dans un fichier.
- Dossier de publication des mises à jour : `release\` du projet, en dur dans `main.ts` (`publishFolder`).

## Dette

- `vite.config.ts` est chargé en CommonJS (avertissement de Vite, sans effet) : à renommer en `.mts`.
- Modules : les tests du module mise-a-jour-auto ne sont pas copiés dans l'app.
- Le module ui-dom (modale) n'est pas utilisé : la fenêtre de mise à jour est écrite dans `App.tsx`.

## Déploiement

- Pas de serveur : installeur `Convertisseur Setup.exe` (racine) ; les copies versionnées sont dans `release\`.
- Régénérer avant tout envoi : `npm run icon` puis `npm run dist`.
