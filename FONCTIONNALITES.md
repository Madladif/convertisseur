# Fonctionnalités — Convertisseur

## Liste de fichiers

- Ajout par glisser-déposer ou bouton « Ajouter des fichiers ».
- Plusieurs fichiers à la fois, de types mélangés.
- Chaque ligne a son format de sortie.
- « Images vers » change le format de toutes les images de la liste.
- Retrait d'une ligne, des terminés, ou de toute la liste.

## Conversion par lot

- File de jobs : un fichier après l'autre, état et progression par ligne.
- « Annuler la suite » : le fichier en cours se termine, les suivants sont annulés.
- Dossier de sortie au choix (défaut : Documents\Convertisseur).
- Jamais d'écrasement : un nom déjà pris devient « nom (2).ext ».
- « Afficher le fichier » ouvre l'Explorateur sur le résultat.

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

## Application

- Thème sombre / clair, mémorisé avec les réglages.
- Mise à jour automatique au démarrage (dossier `release\`, version installée seulement).
- Une seule fenêtre à la fois.
