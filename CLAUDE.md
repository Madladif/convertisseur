# Convertisseur

Application Windows (Electron) pour convertir des fichiers par lot : images, texte, PDF, EPUB, audio, vidéos YouTube.
Interface en français, charte Merle.

## État

- 2026-11-24 : version 0.1.1, premier lot complet (toutes les conversions du ROADMAP).
- 2026-11-27 : aperçu EPUB (fenêtre séparée) et audio (FFmpeg embarqué) ; roadmap entièrement cochée.
- Installeur à la racine : `Convertisseur Setup.exe` (copié depuis `release\`).
- 2026-11-27 : éditeur de découpe audio (onde, zones à la souris, écoute du résultat).
- 2026-12-01 : Image → PDF et YouTube (MP4, MP3, image à un instant) ; roadmap cochée.
- 2026-12-02 : « Convertir » par ligne, réglages par ligne, entête réduit, fenêtre Paramètres (panneau de droite supprimé).
- Prochaine étape : essai réel YouTube (non testé en lot : pas de réseau), vrais EPUB, MP3 longs, puis retours de Benjamin.

## Décisions (2026-11-24, toutes les recommandations de QUESTIONS.md)

- Desktop Electron + TypeScript + Vite + React.
- Redimensionnement : images seulement (px, pourcentage, ratio verrouillable).
- Images : PNG, JPG, WebP, AVIF, GIF, TIFF, BMP, ICO ; SVG en entrée seulement.
- Texte → PDF : .txt et .md, A4, marges réglables.
- PDF → texte / Markdown : PDF avec texte seulement, pas d'OCR.
- Markdown → EPUB : titre, auteur, langue, couverture, images locales, table des matières.
- Sortie : dossier au choix (défaut Documents\Convertisseur), jamais d'écrasement (« nom (2).ext »).

## Décisions (2026-11-27, QUESTIONS.md : recommandations + réponses de Benjamin)

- Thème : toujours sombre (plus de bascule).
- Aperçu EPUB : EPUB créés et .epub ajoutés ; fenêtre séparée ; chapitre par chapitre, table des matières, couverture en premier.
- .epub ajouté à la liste : aperçu seulement, pas de conversion.
- Audio : FFmpeg embarqué (`ffmpeg-static`).
- Entrées : MP3, WAV, FLAC, OGG, M4A/AAC, OPUS, WMA + son des vidéos MP4, MKV, MOV, AVI.
- Sortie : MP3 seulement (débit 96 à 320 kbit/s, défaut 192), ou « même format » pour découper sans réencoder.
- Découpe : un passage (début / fin en m:ss) par ligne ; durée affichée et lecteur pour relever les temps.
- `scripts/_tmp_edit.py` (vide) : on le laisse.

## Décisions (2026-11-27, éditeur de découpe : toutes les recommandations)

- Fenêtre séparée (comme l'aperçu EPUB), adresse `#editor`.
- Bascule « Garder / Supprimer la sélection » ; plusieurs zones (glisser = ajouter, clic = retirer).
- Plusieurs morceaux gardés : un seul fichier, mis bout à bout.
- Écoute du résultat : saute les zones supprimées.
- « Même format » gardé avec plusieurs morceaux (coupes à la trame près).
- Champs début / fin gardés : remplis si un seul morceau, sinon « N morceaux gardés ».
- Zoom molette + temps affichés ; pas de fondu aux raccords.
- Vidéos : même éditeur, son seulement.

## Décisions (2026-12-01, QUESTIONS.md : toutes les recommandations)

- Image → PDF : un PDF par image, A4, image centrée et ajustée aux marges (réglage commun avec Texte → PDF).
- Orientation automatique (paysage si l'image est plus large que haute) ; image sans perte ; redimensionnement ignoré et masqué.
- YouTube : yt-dlp embarqué, bouton « Mettre à jour l'outil YouTube ».
- Champ « Coller un lien YouTube » : une ligne dans la même liste, même file de jobs.
- Sorties : MP4 (1080p au plus), MP3, image PNG / JPG à un instant.
- Image : vidéo téléchargée d'abord, fenêtre « Choisir l'image » (image par image) ; un instant par ligne, « Dupliquer » pour un autre.
- Découpe : MP3 = éditeur de découpe ; MP4 = début / fin.
- Pas de sortie MP4 pour les vidéos locales (YouTube seulement).

## Décisions (2026-12-02, QUESTIONS.md : toutes les recommandations)

- « Convertir » par ligne : cette ligne seule ; grisé tant qu'un lot tourne.
- Réglages propres à chaque ligne (dépliés par « Réglages »), valeurs de départ = derniers réglages utilisés (mémorisés).
- « Images vers » déplacé dans Paramètres (format d'image par défaut des nouveaux ajouts).
- Panneau de droite supprimé ; Paramètres = fenêtre modale (format d'image, conversions possibles, outil YouTube).
- Dossier de sortie reste en bas ; « tout cider » lu comme « Tout vider ».

## Structure

- `src/main/` : processus principal (fenêtre, IPC, file de jobs `jobs.ts`).
- `src/main/converters/` : un fichier par type de conversion.
- `src/renderer/` : interface React (`App.tsx`, `style.css`, `merle-ui.css`).
- `src/renderer/Preview.tsx` + `epub/reader.ts` : fenêtre d'aperçu EPUB (même page, adresse `#preview`).
- `src/renderer/Editor.tsx` : fenêtre de l'éditeur de découpe audio (adresse `#editor`).
- `src/renderer/Frame.tsx` : fenêtre « Choisir l'image » d'une vidéo YouTube (adresse `#frame`).
- `tools/get-yt-dlp.mjs` : récupère `vendor\yt-dlp.exe` (non suivi par git), lancé par `npm run dist`.
- `src/shared/` : formats et types communs (`formats.ts` = table des conversions, `audioEdit.ts` = zones et morceaux gardés).
- `src/modules/mise-a-jour-auto/` : module copié (ne pas modifier ici).
- `scripts/` : scripts du module scripts-electron (ne pas modifier ici).

## Commandes

- `npm run build` : compile main + interface.
- `npm test` : tests des convertisseurs (sans Electron).
- `npm run smoke` : test avec Electron (PDF fabriqué puis relu, interface capturée dans `dist\interface.png`, journal `dist\smoke.log`).
- `npm run icon` puis `npm run dist` : icône et installeur (rafraîchit yt-dlp s'il a plus de 7 jours).
- `npm run ytdlp` : récupère yt-dlp seul (`-- --force` pour forcer).

## Pièges

- `marked` est un module ESM : toujours via `converters/markdown.ts` (import dynamique).
- `sharp` est natif : `asarUnpack` dans `package.json`, ne pas le retirer.
- `ffmpeg-static` (ffmpeg.exe, ~80 Mo) : aussi dans `asarUnpack` ; `ffmpegPath()` remplace `app.asar` par `app.asar.unpacked`.
- La fenêtre cachée d'impression PDF se ferme après chaque conversion : l'app ne doit quitter que sur `window-all-closed`. Les fenêtres d'aperçu EPUB se ferment avec la fenêtre principale (`main.ts`).
- Aperçu EPUB : chapitre dans un cadre `srcdoc` sans scripts ; les clics sur les liens sont gérés par la fenêtre (attributs `data-chapter`).
- Les EPUB créés par l'app tiennent en un seul fichier de texte : l'aperçu les montre en une page (couverture + texte), la table des matières y sert d'ancres.
- Éditeur : l'onde vient de FFmpeg (côté main, `audioPeaks`), pas du lecteur ; le lecteur intégré (Chromium) ne lit pas WMA, MKV, AVI : l'éditeur reste utilisable sans écoute.
- Plusieurs morceaux en « même format » : copie de chaque morceau dans le dossier temporaire, puis recollage (concat FFmpeg).
- Electron n'écrit pas toujours dans la console : le smoke écrit dans un fichier.
- Dossier de publication des mises à jour : `release\` du projet, en dur dans `main.ts` (`publishFolder`).
- Paquet npm `yt-dlp-exec` inutilisable (exige Python à l'installation) : yt-dlp vient de `tools/get-yt-dlp.mjs`, livré par `extraResources`.
- yt-dlp : copie de travail dans les données de l'app (`outils\`), seule mise à jour par `-U` ; recopiée si l'app livre plus récent.
- YouTube exige un moteur JavaScript : yt-dlp reçoit `--js-runtimes node:<electron.exe>` avec `ELECTRON_RUN_AS_NODE=1` (vérifié par le smoke).
- Image → PDF : PDF écrit à la main (`imageToPdf.ts`), pas d'impression Chromium, pour garder l'image sans perte.

## Dette

- `vite.config.ts` est chargé en CommonJS (avertissement de Vite, sans effet) : à renommer en `.mts`.
- Modules : les tests du module mise-a-jour-auto ne sont pas copiés dans l'app.
- Le module ui-dom (modale) n'est pas utilisé : la fenêtre de mise à jour est écrite dans `App.tsx`.

## Déploiement

- Pas de serveur : installeur `Convertisseur Setup.exe` (racine) ; les copies versionnées sont dans `release\`.
- Régénérer avant tout envoi : `npm run icon` puis `npm run dist`.
