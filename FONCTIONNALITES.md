# Fonctionnalités — Convertisseur

## Liste de fichiers

- Ajout par glisser-déposer ou bouton « Ajouter des fichiers ».
- Plusieurs fichiers à la fois, de types mélangés.
- Chaque ligne a son format de sortie.
- « Images vers » change le format de toutes les images de la liste.
- Miniature des images en entrée ; poids du fichier en entrée et en sortie (o, Ko, Mo, Go).
- Dupliquer une ligne : même source, autre format (ou autre passage audio).
- Retrait d'une ligne, des terminés, ou de toute la liste.

## Conversion par lot

- File de jobs : un fichier après l'autre, état et progression par ligne.
- « Annuler la suite » : le fichier en cours se termine, les suivants sont annulés.
- Dossier de sortie au choix (défaut : Documents\Convertisseur).
- Jamais d'écrasement : un nom déjà pris devient « nom (2).ext ».
- « Ouvrir le fichier » ouvre le résultat avec le logiciel par défaut.
- Corbeille : supprime le fichier créé (corbeille Windows) et remet la ligne en attente.

## Images

- Entrées : PNG, JPG, WebP, AVIF, GIF, TIFF, BMP, ICO (PNG intégré), SVG.
- Sorties : PNG, JPG, WebP, AVIF, GIF, TIFF, BMP, ICO.
- SVG en entrée seulement ; GIF animé : première image.
- JPG : fond blanc à la place de la transparence.
- ICO : 256 px au maximum, une seule taille.
- Redimensionnement : aucun, pixels (largeur et/ou hauteur), pourcentage ; ratio verrouillable.

## Texte vers PDF

- .txt et .md vers PDF A4, marges réglables (0 à 60 mm).
- Markdown : titres, listes, tableaux, code, images locales.

## PDF vers texte / Markdown

- PDF avec texte uniquement ; pas d'OCR (un PDF scanné donne une erreur claire).
- Markdown : titres détectés par la taille de la police ; les listes ne sont pas reconnues.

## Markdown vers EPUB

- EPUB 3 : titre, auteur, langue, couverture facultative.
- Images locales embarquées ; images distantes non téléchargées.
- Table des matières depuis les titres.

## Aperçu EPUB

- Bouton « Aperçu » sur un EPUB créé, ou sur un .epub ajouté à la liste (aperçu seulement, pas de conversion).
- Fenêtre séparée, une par livre ; fermée avec la fenêtre principale.
- Couverture en premier, puis un chapitre à la fois ; table des matières à gauche.
- Précédent / Suivant, et flèches gauche / droite du clavier.
- Images et styles du livre affichés ; scripts ignorés ; liens externes inactifs.
- EPUB 3 (nav) et EPUB 2 (toc.ncx).

## Audio

- Entrées : MP3, WAV, FLAC, OGG, M4A, AAC, OPUS, WMA ; son des vidéos MP4, MKV, MOV, AVI.
- Sortie MP3 au débit choisi (96, 128, 192, 256, 320 kbit/s ; défaut 192).
- « Même format » (audio seulement) : découpe sans réencodage, sans perte ; il faut un passage.
- Passage par ligne : début et fin (m:ss, h:mm:ss ou secondes) ; vides = tout le fichier.
- Durée affichée sur la ligne ; lecteur « Écouter » avec « Début ici » / « Fin ici ».
- Fichier sans son : erreur claire. FFmpeg embarqué dans l'app.

## Éditeur de découpe audio

- Bouton « ✂ Éditer » sur une ligne audio ou vidéo (son seulement) : fenêtre séparée, une par ligne.
- Onde du son (calculée par FFmpeg), règle des temps, morceaux gardés en couleur.
- Glisser sur l'onde : nouvelle zone ; plusieurs zones possibles ; bords ajustables à la souris.
- Clic sur une zone : la retire ; clic ailleurs : place la lecture.
- Bascule « Garder la sélection » / « Supprimer la sélection ».
- Liste des zones avec leurs temps (dixièmes de seconde) ; temps aussi affichés sous l'onde.
- Zoom : molette (autour du pointeur), boutons －／＋, « Tout voir » ; Maj + molette ou barre : défiler.
- « ▶ Lecture » depuis le curseur ; « ▶ Écouter le résultat » saute les zones supprimées ; Espace : lecture / pause.
- « Valider » : un seul morceau gardé remplit début / fin de la ligne ; plusieurs : « N morceaux gardés » (✖ pour effacer).
- Résultat : un seul fichier, morceaux mis bout à bout.
- MP3 : coupes exactes ; « Même format » : sans réencodage, coupes à la trame près.
- Format illisible par le lecteur intégré (ex. WMA, MKV, AVI) : onde et découpe utilisables, sans écoute.

## Application

- Toujours en thème sombre.
- Mise à jour automatique au démarrage (dossier `release\`, version installée seulement).
- Une seule fenêtre principale à la fois.
