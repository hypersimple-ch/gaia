# Logo gaia — fichiers et règles d'usage

*Ébauche, non validée. 13.11.2026. Logo W5B et typographie : choix de Gilbert, à confirmer par les associés. Recherche de marque non faite : ne rien déposer ni imprimer avant.*

*Mis à jour le 23.11.2026, à la demande de Gilbert : couleur des actions « nuit » (choisie le 17.11.2026) et graphie « Gaia » dans les textes (15.11.2026). La présentation pour les associés (`presentation/`) n'a pas été refaite : elle montre encore l'identité du 13.11.2026, sans la couleur « nuit » et avec des boutons rectangulaires.*

*Mis à jour le 13.11.2026 au soir : Gilbert a confirmé les tailles minimales, la zone de protection, les interdits, l'usage des fichiers, les graisses et les gris ; le fond de page a changé. Référence complète, avec la source de chaque valeur : `../../IDENTITE.md` ; décisions : `../../DECISIONS.md`, section « Fiche d'identité ».*

La présentation pour les associés est dans `presentation/presentation-logo-gaia.pdf` (huit pages, aussi en images `page-1.png` à `page-8.png`).

Le logo réunit un symbole (un anneau qui s'affine et un éclat) et le nom « gaia », dessiné en minuscules, en Outfit Medium.

## 1. Quel fichier prendre

| Besoin | Fichier |
|---|---|
| Usage courant (site, document, courriel) | `gaia-logo-horizontal.svg` |
| Format carré ou étroit | `gaia-logo-empile.svg` |
| Symbole seul, 32 px et plus | `gaia-symbole.svg` |
| Symbole seul, de 16 à 31 px | `gaia-symbole-petit.svg` |
| Nom seul (quand le symbole est déjà à côté) | `gaia-nom.svg` |
| Avatar de l'assistant, icône de l'application | `gaia-tuile.svg` |
| Favicon et icônes du site | dossier `web/` |

Chaque fichier existe en trois couleurs :
- sans suffixe : obsidienne `#0F1115`, pour les fonds clairs ;
- `-blanc` : blanc, pour les fonds sombres. Le trait du symbole y est aminci de 4 %, parce que le blanc paraît plus gras que le noir ;
- `-noir` : noir pur, pour l'impression en une couleur.

Le dossier `png/` contient les mêmes dessins en images à fond transparent, pour les outils qui n'acceptent pas le SVG.

## 2. Zone de protection

Autour du logo, laisser libre une marge égale à un cinquième de la hauteur du symbole. Les fichiers du logo horizontal, du logo empilé et du nom la contiennent déjà. Les fichiers du symbole seul n'ont pas de marge : il faut l'ajouter.

## 3. Tailles minimales à l'écran

| Version | Taille minimale |
|---|---|
| Symbole, dessin maître | 32 px |
| Symbole, dessin petit | 16 px |
| Logo horizontal | 120 px de large |
| Logo empilé | 72 px de large |

En dessous de 32 px, toujours le dessin petit : trait plus épais, ouvertures plus larges, éclat plus court. Tailles d'impression : à fixer après un essai chez l'imprimeur.

## 4. Couleurs

| Nom | Hex | RVB |
|---|---|---|
| Obsidienne | `#0F1115` | 15, 17, 21 |
| Blanc | `#FFFFFF` | 255, 255, 255 |
| Fond de page, haut | `#DDE4EC` | 221, 228, 236 |
| Nuit, couleur des actions | `#263E6C` | 38, 62, 108 |
| Nuit clair, la même sur fond sombre | `#A8BFE8` | 168, 191, 232 |

Le fond de page est un dégradé, de `#DDE4EC` en haut au blanc en bas, sans trame (13.11.2026 ; avant : `#F3F5F7` à trame). Le logo s'emploie en obsidienne sur fond clair, ou en blanc sur obsidienne. Une seule couleur, sans dégradé ni ombre. La couleur « nuit » est réservée à ce sur quoi on peut agir (boutons, liens, onglet choisi, anneau de focus) : le logo ne la prend jamais. Valeurs d'impression (CMJN, Pantone) : à fixer avec l'imprimeur.

## 5. La tuile

Le symbole blanc dans un carré obsidienne à angles vifs, comme le mot surligné de l'identité. Le symbole occupe 56 % de la tuile. Ne pas arrondir les coins soi-même ; pour une icône d'application, le système le fait.

## 6. À ne pas faire

- déformer le logo, le faire tourner, le pencher ;
- l'animer en rotation : il se lirait comme un indicateur de chargement ;
- le pâlir, le colorer, lui ajouter un contour, une ombre ou un dégradé ;
- changer la distance ou les proportions entre le symbole et le nom ;
- réécrire le nom dans une autre police, ou en capitales (le nom est dessiné, en Outfit Medium, en minuscules) ;
- le poser sur une image chargée sans la tuile.

## 7. Typographie

| Rôle | Police | Graisse |
|---|---|---|
| Nom du logo | Outfit | Medium |
| Titres, boutons | Outfit | SemiBold, Medium |
| Texte courant | Geist | Regular, Medium ; italique en Geist |
| Étiquettes, dates, codes | Geist Mono | Medium, en capitales espacées |

Les trois polices sont libres (SIL OFL 1.1, relevé les 12 et 13.11.2026) ; leurs fichiers et leurs licences sont dans `../construction/`. Espacement des titres : −0,02 em (confirmé par Gilbert le 13.11.2026).

Dans un texte, le nom s'écrit « Gaia », avec une majuscule (Gilbert, 15.11.2026). Le logotype, lui, reste « gaia », en minuscules.

## 8. Site

Copier le contenu de `web/` à la racine du site et coller `web/head-snippet.html` dans l'en-tête des pages. `favicon.svg` passe en blanc quand le navigateur est en thème sombre ; `favicon.ico` et les icônes sont sur tuile obsidienne. Le manifeste porte la couleur du haut du fond de page (`#DDE4EC`).

## 9. Refaire les fichiers

Voir `../brief-logo.md`, section « Refaire les fichiers ». Ne pas modifier ces fichiers à la main : ils sont produits par `../construction/kit.py` et `../construction/presentation.py`.
