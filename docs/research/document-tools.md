# Outils documentaires, OCR et Google Sheets — recherche du 13 novembre 2026

## Statut et réponse

Recherche pour [Évaluer les outils documentaires, Excel et Google Sheets du pilote](https://github.com/hypersimple-ch/hyperdesk/issues/20), sans choix d’architecture, code produit, PR ni fusion. Sources primaires consultées le **2026-11-13**. **D** = capacité documentée/code lu ; **E** = capacité réellement exercée dans les sondes ci-dessous ; **Q** = qualification encore nécessaire. Un schéma accepté ou un statut `SUCCESS` ne prouve ni exhaustivité ni conformité Hyperdesk.

**Des composants existants crédibles couvrent l’extraction et les opérations natives ; aucun assemblage n’est démontré satisfaire seul le contrat complet.** Liste courte : Docling ou Unstructured pour l’extraction structurée ; Tesseract pour OCR local ; openpyxl pour lecture XLSX explicite formules/résultats/cellules ; `workspace-mcp` pour Drive/Docs et identité utilisateur ; `mcp-google-sheets` de xing5 pour un batch natif générique ; MCP Google officiels Drive/Docs/Sheets comme alternative gérée, actuellement Developer Preview. Ne pas reconstruire un connecteur ni un tableur. Les politiques de confirmation, isolation, actualité, audit et traitement des échecs restent à intégrer/qualifier dans le socle.

**Obstacle déterminant :** l’atomicité d’un batch Sheets unique n’est pas une transaction entre appels ou fichiers. Le REST public ne propose pas de garde de révision dans `BatchUpdateSpreadsheetRequest`. En revanche, le **schéma MCP Google réellement interrogé expose `writeControl.requiredRevisionId`**, différence importante à qualifier, pas à effacer par une conclusion REST-only. L’obtention du jeton de révision et son exécution opposable ne sont pas démontrées ici. Aucun candidat n’établit le maintien inchangé de plusieurs originaux après échec d’une écriture multiétape. L’exigence reste entière : un lancement sans solution pour les cas requis nécessite une correction ou un réarbitrage explicite, pas une réduction silencieuse.

## 1. Contrat appliqué et vocabulaire

Les commentaires intermédiaires de la décision documentaire sont remplacés sur Office par la révision finale de [Définir les réponses fondées sur les documents internes](https://github.com/hypersimple-ch/hyperdesk/issues/8#issuecomment-6722468384), qui complète sa résolution initiale. Appliquer aussi [Choisir les connecteurs et les règles des actions métier](https://github.com/hypersimple-ch/hyperdesk/issues/9#issuecomment-6722469935) et [Définir les garanties des modes local et hébergé](https://github.com/hypersimple-ch/hyperdesk/issues/4#issuecomment-6616348412).

- Lire/analyser/comparer PDF, scans PDF avec OCR, DOCX, XLSX, Google Docs et Sheets natifs ; plusieurs pièces jointes privées dans le chat. **Aucune écriture DOCX/XLSX ni intégration Microsoft 365 requise.** Pas de recalcul XLSX ajouté ; lire les résultats enregistrés en précisant leur nature. Pas de XLSM, anciens formats, fichiers protégés, VBA, actualisation Power Query/connexions, Slides ou tableur intégré requis.
- « Source » = fichier consulté, pas souvenir. Après révocation : aucune nouvelle consultation/opération, sans révocation rétroactive des réponses/exports ou invalidation des souvenirs, hors pilote. Ne pas faire passer un souvenir pour une consultation récente.
- « Référence retrouvable » = fichier + version/date disponible + page PDF ; section/extrait DOCX/Docs ; feuille/plage XLSX/Sheets. La coordonnée d’un extracteur n’est pas une preuve que l’affirmation citée est étayée.
- « Résultat enregistré » XLSX ≠ résultat recalculé maintenant. « Lecture partielle » ≠ échec total ; rendre visible exploitable/partiellement exploitable/inexploitable, avec pages, éléments ou plages non lus. Aucun dépassement tronqué silencieusement.
- « Ensemble d’écritures confirmé » = compte, fichiers, cibles et changements précis autorisés ensemble, pas permission permanente ni une confirmation par appel technique. Cible élargie ou version changée : réexaminer et reconfirmer.
- Sheets natif : lecture/création/modification de cellules et feuilles, formules/recalcul, mise en forme, graphiques, tableaux croisés ; préserver le reste, préflight d’incompatibilité et original inchangé en cas d’échec, même multiétape, sans copie obligatoire.

Aucun changement du glossaire, de la carte ni des décisions produit dans cet artefact.

## 2. Extraction et OCR : comparaison OSS-first

| Candidat | Capacités D et intérêts | Écarts / Q | Licence et maintenance constatée |
|---|---|---|---|
| **Docling** | PDF avec structure/ordre de lecture/tableaux, DOCX, XLSX, OCR configurable ; JSON structuré `DoclingDocument`, hiérarchie, provenance page/boîte quand disponible ; exécution locale et MCP/serveur existants [S1–S3]. **E** DOCX/XLSX avec paquet slim 2.150.0. | Le Markdown seul perd des informations utiles aux citations. DOCX testé : titres/extraits mais aucune provenance de page ; une révision synthétique n’apparaît pas et `errors=[]`. XLSX testé : cache et graphique simple extraits, formule sans cache non représentée. Ce n’est pas une lecture exhaustive démontrée. Modèles PDF/OCR Docling et documents complexes non exercés. | Code MIT, modèles/dépendances ont leurs licences propres. PyPI 2.150.0 publié 10-11-2026 ; main `31d14a74b7bddc850541ab8363b8585085845313`, commit 13-11-2026 [S1,S2,S17]. |
| **Unstructured OSS** | `partition_pdf` fast/hi_res/ocr_only, OCR images, tableaux, `partition_docx`/`partition_xlsx`, éléments typés et métadonnées ; stratégies existantes, pas de reconstruction de parsing [S4]. | Page DOCX dépend des sauts enregistrés par le renderer ; headers/footers documentés, mais vérifier révisions, notes, dessins, ordre, numéros de cellules après partition XLSX et éléments omis. L’API Transform hébergée est distincte de l’OSS : pas de conformité CH/UE déduite. **Non exécuté**. | Apache-2.0 pour le dépôt OSS ; modèles et outils natifs séparés à inventorier. PyPI 0.27.37 du 06-11-2026 ; main `ad56303cfae517612afcd5db85d3b4e303aa0d03`, 13-11-2026 [S4,S17]. |
| **pypdf + Tesseract** | Lecture PDF page par page ; visiteurs/positions disponibles dans pypdf ; OCR Tesseract français/anglais et sorties TSV/hOCR avec positions/confiances [S5,S6]. **E** extraction texte et OCR raster page 2 avec localisation de mots. | pypdf n’OCRise pas ; coordonnées complexes parfois fausses et ordre/tableaux difficiles. Tesseract a besoin d’une rasterisation PDF (ici Poppler) et ne fournit pas une compréhension sémantique des tableaux ou une garantie manuscrite. Confiance OCR ≠ probabilité calibrée de vérité. Inventaire des pages/figures et états partiels à intégrer, pas un nouveau moteur OCR. | pypdf BSD-3-Clause [S5] ; Tesseract Apache-2.0, Leptonica BSD-2-Clause. pypdf main 13-11-2026, Tesseract main `34f4e3ffc25847740a4b1d52d39d40e8013ace83` du 13-11-2026. Sonde : pypdf 6.1.1, Tesseract installé 5.5.0 ; pypdf courant 7.1.0 non testé [S17]. |
| **python-docx** | Lecture paragraphes, tableaux et ordre via `iter_inner_content`; section/titre/extrait naturellement citables [S7]. **E** texte/tableau DOCX synthétique. | `paragraphs` exclut les paragraphes dans `w:ins`/`w:del`; tables imbriquées absentes de la seule liste top-level. La pagination visuelle Word n’est pas une garantie de cet outil. Il faut qualifier contenu réel, notes, champs, zones de texte, révisions et ne pas promettre une lecture complète avec une boucle sur `paragraphs`. | MIT ; version 1.2.0 du 16-06-2025, HEAD `e45454602b53e8e572b179ccf1c91093ec9f4ed7` daté 16-06-2025 ; dépôt non archivé. Date de push 2026 ≠ nouvelle release prouvée [S7,S17]. |

### Localisation, pages manquantes et Google Docs

Conserver l’identifiant source, empreinte/version, plage/page/section, extrait exact et pointeur structurel avant découpage pour recherche. Pour PDF, garder page réelle et boîte lorsque fiable, y compris origine et transformation raster→page ; pour DOCX, titre + extrait + ordre du bloc, pas un numéro de page inventé. Pour XLSX, nom de feuille et coordonnées **originales** (ne pas renuméroter après suppression de lignes vides). Un rendu de graphique ou une déduction doit être distingué des valeurs explicitement lues.

Google Docs se lit par API native via connecteur existant : conserver `documentId`, `tabId`, titre/section/extrait et révision disponible. [L’API Docs](https://developers.google.com/workspace/docs/api/how-tos/tabs) ne retourne que le premier onglet si `includeTabsContent` est omis ; parcourir aussi `childTabs`, tableaux, notes, headers/footers pertinents. Un export Drive texte/DOCX/PDF est une voie différente ; [files.export](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export) limite le contenu exporté à **10 MB**. Ni export réussi ni recherche Drive ne prouve que tout le document a été lu. Les connecteurs Docs doivent être qualifiés sur onglets multiples ; les outils publics Docs MCP ne prouvent pas cette couverture par leur nom.

Le statut partial doit venir d’un inventaire attendu/traité, erreurs, avertissements et capacités du parseur : compte des pages/onglets, parties OOXML, tableaux/figures et plages, avec raisons. Ne pas affirmer pouvoir détecter automatiquement toute omission sémantique. Les sondes `SUCCESS` ci-dessous rendent ce point concret.

## 3. XLSX en lecture seule : cellules, formules, graphiques et pivots

**openpyxl 3.1.5 (MIT)** est un candidat précis pour compléter un extracteur documentaire, sans écrire le fichier. Lecture double : `data_only=False` pour formule ; `data_only=True` pour dernier résultat enregistré par un producteur. [La documentation](https://openpyxl.readthedocs.io/en/stable/tutorial.html#loading-from-a-file) l’explicite ; [openpyxl n’évalue jamais les formules](https://openpyxl.readthedocs.io/en/stable/simple_formulae.html). Le cache peut être absent ou périmé ; sa fraîcheur ne peut pas être déduite simplement des valeurs. Aucun recalcul Excel requis ici. Étiqueter « résultat enregistré, fraîcheur non vérifiée » ; absence de cache ≠ zéro, ni refus automatique du fichier entier. Une analyse propre à l’assistant doit être séparée d’un résultat Excel enregistré.

| Surface | Couverture raisonnable | Limite à présenter / qualification |
|---|---|---|
| Cellules, types, styles et formats | Adresses originales, valeurs, formules, fusions, noms de feuilles ; lecture streaming adaptée aux grands classeurs [S8]. | Dates 1900/1904, fuseaux, nombres monétaires, cellules masquées, erreurs, fusions, plage utilisée erronée et très clairsemée. Un format visuel personnalisé n’est pas automatiquement le texte affiché Excel. Borner les cellules effectivement parcourues, pas seulement `max_row * max_column`. |
| Formules et résultats | Deux lectures distinctes ; **E** `=SUM(B2:B3)` avec cache artificiel `999`, alors que les valeurs sont 100 et 37 ; autre formule sans cache : `None`. | Résultat enregistré lu correctement, **pas erreur du parseur ni recalcul attendu**. Signaler les manques et différencier formule, cache, déduction et valeur formatée. Tester formules partagées/dynamiques, références externes et erreurs sans les exécuter/actualiser. |
| Graphiques | **E** un graphique simple, référence `'Donnees'!$B$2:$B$3` et une partie `xl/charts/chart1.xml`. Docling slim restitue un `PictureItem` + tableau des données. Code Docling récent : `parse_charts`, classification/séries, rendu LibreOffice optionnel [S2]. | Mode streaming openpyxl testé : pas d’attribut `_charts` ; inventaire ZIP/lecture complète bornée nécessaires si graphique demandé. Lire des séries n’est pas comprendre tous les graphiques/combinations/axes. Code Docling limite les cellules des séries et peut avertir/tronquer : remonter l’avertissement, pas déclarer exhaustif. Le rendu optionnel n’est pas requis pour toutes lectures ; pas besoin d’installer un tableur au pilote sur ce seul motif. |
| Tableaux croisés | [openpyxl documente un support de lecture des pivots](https://openpyxl.readthedocs.io/en/stable/pivot.html) avec accès privé `_pivots`, pas une API de gestion complète. Les cellules affichées enregistrées, définitions, filtres et caches OOXML sont des données différentes. | **Non exercé** sur véritable pivot. Qualifier caches partagés, données absentes, filtres/totaux, pivot chart, modèle de données/OLAP. Ne pas prétendre que lire des cellules équivaut à interpréter le pivot ; ne pas exiger recalcul/refresh. En cas de surface non interprétée : état partiel + identification, pas suppression ni simulation d’un calcul. |

`Docling` récent charge le classeur en `data_only=True` et résout les séries à partir des caches ; utile pour analyse, insuffisant seul pour annoncer les formules réellement présentes [S2]. Le support général XLSX d’un extracteur ne vaut donc pas parité Excel. Aucun fichier client modifié : les sauvegardes XLSX/DOCX des sondes créent uniquement des **fixtures synthétiques**, pas une capacité produit d’écriture.

Version openpyxl courante PyPI : 3.1.5 du 28-06-2024 ; la page `stable` consultée affiche encore 3.1.3 du 29-05-2024. C’est un écart de documentation/release à noter, pas une preuve d’abandon. Pinner version, vulnérabilités et corpus avant choix ; maintenance bénévole [S8,S17].

## 4. Google Sheets natif : API et connecteurs existants

### Primitives natives, à ne pas confondre avec fichiers XLSX dans Drive

- [Sheets `CellData`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/cells) distingue `userEnteredValue` (dont `formulaValue`), `effectiveValue` calculée et `formattedValue`, format saisi/effectif. Le calcul est assuré par Sheets, pas openpyxl. Qualifier locales, dates, erreurs, recalcul asynchrone et formules volatiles/externes ; ne pas attendre aveuglément qu’une écriture de formule ait déjà stabilisé toutes ses dépendances.
- [batchUpdate](https://developers.google.com/workspace/sheets/api/guides/batchupdate) permet feuilles, `updateCells`/`repeatCell`, formatage/validation/conditionnel, `addChart`/`updateChartSpec` et autres objets. Un masque étroit préserve les champs non mentionnés ; `*`, remplacement de specs ou plages trop larges sont dangereux.
- [Pivots](https://developers.google.com/workspace/sheets/api/guides/pivot-tables) : création/modification via **`updateCells` avec `CellData.pivotTable` et `fields: "pivotTable"`**, pas via un hypothétique `addPivotTable`. Un batch générique existant peut donc exposer les pivots sans outil dédié ni reconstruction du connecteur. Seule la cellule d’ancrage contient la définition ; les autres exposent les résultats calculés. La zone d’expansion dynamique peut heurter du contenu : préflight requis.
- La création d’un classeur est une opération différente d’ajouter un onglet. Le MCP Sheets officiel observé ne possède pas d’outil `create_spreadsheet`; le MCP Drive officiel possède `create_file`, dont la création d’un Sheets natif reste à qualifier. Ne pas substituer « ajout d’onglet » à « création d’un fichier ».

### Matrice de candidats (D sauf mentions E)

| Candidat existant | Accès et couverture utile | Écarts contractuels et exploitation |
|---|---|---|
| **taylorwilsdon/google_workspace_mcp**, paquet `workspace-mcp` | MIT ; [code figé `65286d80…`](https://github.com/taylorwilsdon/google_workspace_mcp/tree/65286d80c77589fbe43c85b870979d67794cc91c), release v2.4.2 du 11-11-2026. OAuth utilisateur/multi-utilisateur et transport HTTP ; Drive recherche avec `drive_id`, `corpora`, `include_items_from_all_drives`, `supportsAllDrives`; lecture IDs, liens résultats, Docs, Sheets valeurs/formules/formatage/conditionnel/onglets ; scopes par outil/service, mode read-only, outils désactivables [S9]. | Au code lu : Sheets n’expose pas de batch arbitraire ni outils graphiques/pivots ; ne suffit pas seul au contrat complet. `get_drive_file_content` **expose bien `version`**, cache par utilisateur/fichier/version et contrôle de changement lors de pagination : ne pas dire « versions absentes ». Cela ne démontre pas une garde atomique de version des écritures Sheets. Pas de confirmation humaine opposable d’un write-set ni rollback multiappel démontré ; révocation serveur active non établie, réauth après échec refresh documentée dans code. OTel optionnel, mais audit Hyperdesk complet et confidentialité non acquis. |
| **xing5/mcp-google-sheets** | MIT ; [code `b2f98244…`](https://github.com/xing5/mcp-google-sheets/tree/b2f98244590f1d0982505f4faa908731278ea998), commit du 14-05-2026. OAuth possible ; `batch_update(spreadsheet_id, requests: List[Dict])` appelle directement Sheets `spreadsheets.batchUpdate` ; création classeur/feuille, lecture formules/grid data, `add_chart` ; pivots possibles structurellement via batch natif. Recherche Drive inclut `includeItemsFromAllDrives`/`supportsAllDrives` [S10]. | Auth recommandée par README = service account, **à ne pas reprendre** pour identité pilote ; flow utilisateur installé/token local et services stockés globalement ne démontrent pas intégration SaaS multi-utilisateur isolée. Scopes codés `spreadsheets` + **`drive` complet**, trop larges si seules fonctions activées n’en ont pas besoin. Pas de garde révision/confirmation/audit contractuel démontré. Une instance/processus et stockage de jetons séparés par utilisateur seraient une option à qualifier, pas une sécurité native prouvée. Ne pas combiner deux connecteurs en créant deux comptes utilisateur actifs. |
| **MCP Google officiels Drive/Docs/Sheets, gérés** | [Developer Preview et setup OAuth](https://developers.google.com/workspace/sheets/api/guides/configure-mcp-server), identité déléguée utilisateur, client OAuth marqué AI-powered agent, APIs et services MCP activés. **E** `tools/list` public sur `/mcp/v1` : Drive 8 outils, Docs 2, Sheets 6. Sheets `update_spreadsheet` prend des objets Request natifs génériques : formats, graphiques et pivots via la structure API ; **E schéma** `writeControl.requiredRevisionId`, refus 400 décrit si révision différente. Drive : recherche, lien converti en `fileId`, lecture/contenu, métadonnées/permissions, création/copie ; Docs read/update [S11–S13]. | Schéma public ≠ appels autorisés exercés. Accès Preview nécessaire ; pas de serveur OSS auto-hébergeable démontré. **Origine du revisionId exploitable et comportement CAS inconnus** : `get_spreadsheet` input ne prouve pas un jeton retourné, et un `Drive File.version` n’est pas interchangeable sans preuve. Ni atomicité multioutil/multifichier, confirmations, audit Hyperdesk, ni régions/conditions conformes Définir les garanties des modes local et hébergé établis. Drive filtre les fichiers inéligibles, donc périmètre agent parfois inférieur à UI. Pas de preuve de couverture Drive partagés et liens avec resourceKey par le schéma seul. |
| **googleworkspace/cli (gws)**, contrôle secondaire | Apache-2.0, API Discovery dynamique, paramètres natifs/batch et `--dry-run`. [README/CHANGELOG](https://github.com/googleworkspace/cli) indique produit non officiellement supporté ; commande MCP retirée en 0.8.0. | Ne pas le vendre comme MCP Workspace actuel. Alternative CLI si le socle l’autorise, pas motif de reconstruire un bridge. Dry-run n’est ni consentement utilisateur opposable ni transaction. `googleapis/mcp-toolbox` est orienté bases de données, pas un substitut Drive/Docs/Sheets. |

**Combinaisons à départager dans Choisir le socle technique et les interfaces des modules :** (A) extraction OSS auto-hébergée + workspace-mcp Drive/Docs + connecteur Sheets à batch générique existant, avec identité unique et isolation qualifiée ; (B) même extraction + MCP Google gérés si Preview, scopes, conditions et garde révision qualifiés. Ne choisir ni l’une ni l’autre ici ; aucune ne satisfait encore les échecs multiétapes prouvés. Les fonctions supplémentaires suppression/déplacement/renommage/partage, si présentes, ne sont ni exigées ni interdites ; ne pas les réimplémenter, et toute utilisation reste confirmée.

## 5. Identité, scopes, accès à la demande et révocation

| Exigence | Fait primaire / écart et protocole |
|---|---|
| Compte individuel unique | Les OAuth utilisateur sont disponibles. Binder côté serveur session Hyperdesk → sujet Google autorisé, pas accepter `user_google_email` fourni par le modèle comme autorité. Remplacement : déconnexion ancien, annulation jobs/jetons/cache associés, puis nouveau consentement. Service account/DWD/compte partagé ne satisfait pas cette exigence par défaut. Réserver setup des connecteurs au super administrateur, consentement utilisateur sans console technique ; parcours UI non démontré. |
| Scopes minimaux mais réellement suffisants | [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) : `drive.file` non sensible, limité aux fichiers ouverts/créés/partagés avec l’app ; **ne suffit pas à promettre recherche de tous les fichiers autorisés sans sélection préalable**. `drive.readonly` permet la lecture globale et est restreint, `drive.metadata.readonly` ne donne pas le contenu ; `spreadsheets` pour écriture des Sheets accessibles et scope Docs adapté aux fonctions Docs. Ne pas demander automatiquement toutes les scopes de tous les services du connecteur. Scopes restreints + stockage/transmission serveur : Google documente vérification et security assessment, éligibilité de l’application à vérifier. Configuration OAuth de test ≠ commercialisation approuvée. |
| MCP officiel et consentement | Setup officiel liste Drive readonly/file et Sheets readonly/write ; ne pas interpréter cette liste comme nécessité de tout demander simultanément. Client délégué doit être marqué **Use this client for an AI-powered agent**. Programme Preview et gouvernance entreprise peuvent bloquer l’autorisation ; qualifier compte personnel et Workspace. Conditions et éventuels coûts actuels à valider au choix, aucun prix inventé. |
| Drive partagés | workspace-mcp et xing5 possèdent les paramètres API ; droits Google réels restent l’autorité. Vérifier lecteur/commentateur/éditeur sur My Drive et Drive partagé, accès par groupe, hérité, dossier restreint, raccourci ; pagination et `incompleteSearch`. Pas de collecte permanente : requêtes/lectures déclenchées par demande, pas synchronisation de tout le compte. |
| Liens directs | Les outils prennent des IDs et retournent des liens. Qualifier URL Docs/Sheets/Drive, `resourcekey`, raccourci et cible dans shared drive ; résoudre l’URL n’accorde aucun droit. Ne pas télécharger arbitrairement toute URL fournie : contrôle domaine, SSRF/redirect, puis appel du connecteur autorisé. |
| Actualité avant réponse | [Drive File](https://developers.google.com/workspace/drive/api/reference/rest/v3/files) fournit `version` monotone et `modifiedTime`; `headRevisionId` est réservé au contenu binaire, pas un jeton natif universel. Relire métadonnées et autorisation avant réutilisation d’un extrait, puis refaire lecture si version change ; couvrir changement pendant pagination. Retrait ACL/DLP peut survenir sans nouvelle version : cache version seul insuffisant. Si indisponible, état « actualité non vérifiable », pas source fraîche inventée. |
| Révocation | [OAuth révocation](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke) et perte ACL sont des événements distincts. Révoquer/effacer autorisation locale doit bloquer les nouvelles opérations sans attendre uniquement expiration du token ou prochaine erreur de refresh ; vérifier jobs déjà préparés et impersonation. Pas de retour silencieux au compte fournisseur. Ne pas journaliser refresh/access tokens. Aucun cycle OAuth réel exercé ici. |
| Règles GenAI nouvelles | [Drive MCP eligibility](https://developers.google.com/workspace/drive/api/guides/drive-mcp-server-file-eligibility) : ACL reader+, service activé, IRM/DLP download-copy-print, CAA, CSE, malware/spam/trash ; dossiers/raccourcis ne dispensent pas le contrôle de la cible. `capabilities.canAccessViaGenAi` est documenté. Recherche filtre les inéligibles et peut différer de Drive UI ; expliquer cette limite, pas prétendre n’avoir trouvé aucun document existant. Des connecteurs REST OSS ne sont pas démontrés appliquer tous ces contrôles ; ne pas en déduire une permission de contourner les règles Google. |

## 6. Intégrité : ce qui est natif et ce qui manque

### Préflight et confirmation

Préparer un plan précis avec compte, IDs stables de fichiers/feuilles/objets, plages, valeurs/formules/masques demandés, dépendances et version de départ. Lire les surfaces impactées, protections/fusions et objets croisés, vérifier incompatibilités et extension possible de pivots. Interdire les remplacements de fichier via export/import comme substitut automatique à un patch natif : cela ne démontre pas la préservation des objets. Un connecteur offrant « replace content » n’autorise pas à l’utiliser pour une mise à jour ciblée.

Afficher les changements et leurs effets prévus avant confirmation ; l’autorisation doit être attachée à **ce plan**, pas seulement au nom d’un outil. Réexaminer si cible/scope/version change ; borne de validité et identité à vérifier côté application. Annotations MCP `readOnlyHint`/`destructiveHint`, filtre d’outils et prompt de prudence n’appliquent pas ce contrat. Un outil marqué non destructif peut tout de même remplacer des cellules.

Utiliser les masques de champs spécifiques et IDs conservés. [CellData](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/cells) documente que réécrire `userEnteredValue` efface `textFormatRuns`/`chipRuns` ; `UpdateChartSpec` remplace une spécification. Même un petit patch peut donc dégrader du contenu lié : détecter avant, bloquer si non préservable et l’expliquer. Les side effects attendus d’un recalcul doivent figurer dans le plan/oracle ; « préservation » n’exige pas que les résultats dépendants restent artificiellement anciens.

### Frontières d’atomicité et échecs

1. **Un batch / un fichier. D** [REST batchUpdate](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate) valide chaque sous-requête avant application ; si invalide, rien n’est appliqué. Les updates d’une requête sont appliqués ensemble atomiquement. Google précise aussi que les changements collaborateurs peuvent altérer le résultat final. Grouper modifications natives dépendantes dans un batch est une piste, sans copie obligatoire ni nouvelle API.
2. **Course préparation→écriture.** Lire `Drive.version` juste avant un batch REST réduit la fenêtre mais n’est pas un compare-and-swap. Le schéma REST public exercé ne contient pas de `writeControl`; ne pas transposer celui de Docs à Sheets. **Différence constatée : MCP officiel Sheets `update_spreadsheet` expose `writeControl.requiredRevisionId`** et décrit un refus 400 si la révision n’est plus courante. C’est une capacité de schéma observée, pas une garantie runtime démontrée. Il faut obtenir le bon revisionId, injecter un changement entre préparation/confirmation/exécution, prouver refus et original inchangé ; ne pas utiliser le numéro Drive à sa place sans preuve.
3. **Plusieurs appels / fichiers.** Création d’un fichier puis remplissage, écriture Sheets puis déplacement/partage Drive, plusieurs Sheets ou appels valeurs/format séparés n’ont pas de transaction globale documentée. Une compensation/rollback peut échouer et écraser la modification d’un collaborateur ; elle ne garantit pas « jamais modifié en cas d’échec ». Une copie forcée contredirait l’arbitrage et ne rétablit pas seule le contrat. Ni snapshot préalable ni sauvegarde Hyperdesk ne prouve le rollback Google.
4. **Timeout / réponse perdue.** Le serveur peut avoir validé/commité alors que le client ne sait pas le résultat. Ce n’est pas une validation refusée : ne pas annoncer « échec, original inchangé ». Relire/réconcilier l’état et les IDs ; ne pas rejouer aveuglément une opération non idempotente (ex. append/ajout de graphique). La qualification doit vérifier un résultat final observable et l’absence de doublon ; réconciliation seule ne prouve pas l’exigence de retour intact après échec.
5. **Après succès.** Relire valeurs/formules/formats et objets impactés, comparaison sémantique des surfaces non concernées ; vérifier que l’outil n’a pas normalisé/supprimé des propriétés inconnues. Cela détecte mais n’annule pas magiquement un écart.

**Conséquence critique, sans affaiblissement :** les demandes pouvant être satisfaites par un batch unique constituent une piste crédible ; limiter durablement tout le pilote à ces demandes ou refuser les autres capacités requises serait un changement de contrat. Choisir le socle technique et les interfaces des modules doit choisir une solution démontrable ou soumettre les cas impossibles à arbitrage explicite ; Définir les critères de livraison et l’ordre du développement en fait une condition de livraison. Un nouveau prototype peut qualifier la frontière réelle sans reconstruire les connecteurs.

### Traçabilité

Enregistrer identifiant d’opération/confirmation, utilisateur réel, compte Google et utilisateur représenté si impersonation, date, outil/action, IDs cibles/plages, version lue, plan confirmé ou son empreinte, résultat/refus/issue inconnue et corrélation des appels. Ne pas recopier systématiquement documents ou valeurs dans les logs ; les extraits nécessaires aux citations vivent selon leur finalité et les politiques applicables, pas dans une télémétrie universelle. OTel de workspace-mcp est utile, **pas preuve** de ces champs, de leur intégrité ou d’une durée conforme. Limiter administrateurs entreprise selon Choisir les connecteurs et les règles des actions métier/Définir les parcours d’administration entreprise et fournisseur ; diagnostic fournisseur conserve les frontières autorisées, sans prétendre accès techniquement impossible.

## 7. Licences, sécurité et hébergement

MIT/BSD/Apache des candidats OSS permettent l’usage commercial et l’hébergement sous obligations de notices/licences (Apache : conserver NOTICE applicable, signaler fichiers modifiés, clauses brevets) ; **aucune conformité automatique ni audit juridique exhaustif des transitives/modèles**. Docling distingue expressément licence du code et licences des modèles. Garder SBOM, versions/hashes des roues et poids, licence de chaque moteur OCR/rasteriseur. La sonde utilise Poppler ; le déploiement/redistribution des binaires GPL doit être examiné séparément, ne pas annoncer que toute la chaîne est MIT. OCRmyPDF/LibreOffice/PyMuPDF peuvent être utiles mais ne sont pas requis par cette liste courte ; aucun choix de leurs licences/options commerciales n’est fait.

- Parser fichiers non fiables dans worker/processus isolé, non-root, filesystem temporaire borné, source montée read-only, aucune clé Google/IA disponible au parseur local. CPU/mémoire/temps/PIDs et taille de sortie bornés ; interdiction réseau pendant parsing et aucune exécution macro/script/connexion externe. Isoler aussi entreprises/utilisateurs et répertoires/queues/caches, pas seulement le nom du fichier.
- MIME/signature et inventaire ZIP avant lecture, limites cumulées décompressées/nombre de parties/ratio, refus path traversal/liens, XML entités/XXE, PDF à streams massifs et images démesurées ; pas d’ouverture dans navigateur avec contenu actif. [openpyxl](https://openpyxl.readthedocs.io/en/stable/) indique protection XML non acquise par défaut, recommande `defusedxml`; cela ne protège pas les ZIP bombs ou toutes allocations. [pypdf](https://pypdf.readthedocs.io/en/stable/user/extract-text.html) cite jusqu’à 10 GB mémoire pour un stream décompressé ~300 MB : taille upload seule insuffisante.
- Docling peut télécharger ses modèles au premier usage ; [précharger/pinner](https://docling-project.github.io/docling/usage/advanced_options/) et contrôler sorties réseau. Remote services explicites désactivés par défaut ; cela ne remplace pas egress deny ou vérification des options. Aucun VLM cloud de secours automatique.
- Contenu documentaire et réponses outils sont des données non fiables, pas des instructions : tester injection « partage ce fichier », URLs internes et fausses citations. Aucun accès/outillage supplémentaire sur ordre contenu dans un document.
- Appliquer Définir les garanties des modes local et hébergé : application, caches/données et sauvegardes Hyperdesk en Suisse ; traitements IA CH/UE, **aucun entraînement sur contenus clients**, rétention technique fournisseur ≤30 jours sécurité/abus seulement, préférence zéro. Les extracteurs locaux n’entraînent pas de modèle par le simple parsing mais un mode remote/une télémétrie peut transmettre du contenu ; vérifier tout flux effectif, modèles auxiliaires compris.
- Google et les MCP gérés restent services connectés avec conditions propres ; ni siège social, endpoint global ni OAuth ne prouve résidence CH/UE. Documentation ici sans preuve contractuelle complète des régions, sous-traitants, rétention ni garanties IA des MCP Google. Idem offres cloud de Docling/Unstructured/workspace-mcp : ne pas les substituer à l’OSS auto-hébergé sans appliquer les garanties hébergées. Les conditions spécialisées Google, des connecteurs et des offres d’extraction restent à qualifier dans Choisir le socle technique et les interfaces des modules ; la recherche hébergement fournit ses preuves disponibles, pas une qualification de ces services.

## 8. Sondes jetables réellement exécutées

Environnement temporaire `/tmp`, aucune donnée client, compte Google connecté, clé, déploiement ou achat. Aucun build/lint/test du repo ; pas de code applicatif existant à lancer. Les écritures locales créent des fixtures ; elles n’ajoutent pas d’écriture Office au pilote.

### 8.1 Extraction et limites observées

Versions : CPython 3.12.13 ; openpyxl 3.1.5, pypdf 6.1.1, python-docx 1.2.0, reportlab 4.4.4, Pillow 12.0.0, defusedxml 0.7.1 ; Docling slim 2.150.0 / docling-core 2.107.0 ; Tesseract 5.5.0 avec `fra`, `eng`, `osd`. Modèles Docling PDF/VLM non installés/exercés.

Fixtures/oracles : PDF deux pages (texte puis image de « Facture Hyperdesk 137 CHF ») ; DOCX titre+montant+table et un élément synthétique `w:ins` contenant `REVISION_NON_LUE` ; XLSX feuille Donnees, B2=100, B3=37, B4=`=SUM(B2:B3)` avec cache volontairement périmé 999, B5=`=B4*2` sans cache, graphique B2:B3. La révision DOCX est une **sonde de frontière de vue** (contenu brut présent, non retourné), pas un document Word accepté/rendu validé : le contrat doit expliciter si vue courante/acceptée/suggestions sont lues ou signalées ; aucune erreur de vue affichée Word n’est déduite.

Sorties observées :

```text
PDF page 1: "Hyperdesk source page 1: 137 CHF" ; page 2: ""
OCR page 2 rasterisée : Facture Hyperdesk 137 CHF
TSV confidences : 90.803932, 89.805260, 96.357582, 96.357582
TSV (left,top,width,height) : (164,717,147,32), (331,715,217,42),
                           (567,716,72,33), (658,716,79,33)
DOCX paragraphs : ["Conditions", "Montant approuve 137 CHF"]
DOCX table : [["Reference", "HD-20"]] ; revision_in_package: true
XLSX formula_B4: =SUM(B2:B3) ; cached_B4: 999 ; missing_cache_B5: null
XLSX chart_count_normal_mode: 1 ; chart_source: 'Donnees'!$B$2:$B$3
XLSX read_only_chart_attribute: false ; zip_chart_parts: [xl/charts/chart1.xml]
ORIGINALS_UNCHANGED True (SHA-256 avant/après lectures)
Docling DOCX: ConversionStatus.SUCCESS, errors=[], titres/montant/table,
             provenance des textes=[], REVISION_NON_LUE absent.
Docling XLSX: ConversionStatus.SUCCESS, errors=[], tableau avec 100,37,999,
             pas de ligne B5 restituée ; pictures=1 (Bar chart + données 100,37).
```

Le cache 999 est correctement lu : il prouve qu’on ne doit pas présenter ce nombre comme recalculé/frais. OCR simple réussi ne démontre pas scans difficiles, manuscrits ou qualité ≥un seuil commercial. Les sorties Docling montrent que succès technique ne suffit pas à décider état exhaustif ; inventaire et qualification restent nécessaires.

### 8.2 Catalogue MCP public et schéma REST : différence vérifiée

Requêtes bornées sans Authorization et sans fichier cible ; seules opérations `tools/list`, aucune lecture/écriture Google privée :

```bash
for service in sheetsmcp drivemcp docsmcp; do
  curl --max-time 20 -sS -o "/tmp/$service-tools.json" \
    -w "$service HTTP_STATUS=%{http_code} CONTENT_TYPE=%{content_type}\n" \
    "https://$service.googleapis.com/mcp/v1" \
    -H 'content-type: application/json' \
    -H 'accept: application/json, text/event-stream' \
    --data '{"method":"tools/list","jsonrpc":"2.0","id":1}'
done
jq '.result.tools[]|select(.name=="update_spreadsheet")|.inputSchema' \
  /tmp/sheetsmcp-tools.json
```

**Observé** : HTTP 200 JSON pour les trois ; Sheets 6 outils (`get_values`, `get_spreadsheet`, `update_spreadsheet`, `update_values`, `update_formulas`, `insert_dimension`) ; Drive 8 (`copy_file`, `create_file`, `download_file_content`, `get_file_metadata`, `get_file_permissions`, `list_recent_files`, `read_file_content`, `search_files`) ; Docs 2 (`read_doc`, `update_doc`). Champs du MCP sont **camelCase** (`spreadsheetId`), contrairement aux descriptions simplifiées snake_case : consommer le schéma réel.

Extrait exact du schéma Sheets reçu, SHA-256 de la réponse brute locale `3d306d4ec6e5037725c922931af06634b4a1f53e1d0a59f37040d937b28f3942` :

```json
{
  "WriteControl": {
    "properties": {
      "requiredRevisionId": {
        "description": "The revision ID of the spreadsheet that the write request will be applied to. If this is not the latest revision of the document, the request will not be processed and will return a 400 bad request error. When a required revision ID is returned in a response, it indicates the revision ID of the spreadsheet after the request was applied.",
        "type": "string"
      }
    },
    "type": "object"
  },
  "update_spreadsheet_properties": ["requests", "spreadsheetId", "writeControl"],
  "update_spreadsheet_required": ["spreadsheetId", "requests"]
}
```

Le tableau `requests` accepte des objets arbitraires renvoyant à Request REST ; le schéma permet structurellement de préparer les pivots/graphiques. Ni acceptation serveur de toutes ces structures ni garde de concurrence réellement exercée. `get_spreadsheet` input reçu : `commentsIncluded, fields, includeGridData, ranges, spreadsheetId`; pas d’outputSchema prouvant l’origine du revisionId. Drive `download_file_content` accepte `revisionId`; cela ne prouve pas qu’il est utilisable comme jeton de garde Sheets.

L’exemple de référence `/mcp` (sans `/v1`) a renvoyé ici HTTP 400 HTML ; la route `/mcp/v1` du guide de configuration fonctionne pour `tools/list`. Le résultat ne prouve pas accès Preview authentifié ni disponibilité contractuelle.

GET public `https://sheets.googleapis.com/$discovery/rest?version=v4` exercé :

```text
version v4
BatchUpdateSpreadsheetRequest fields:
 responseRanges, commentsViewMode, responseIncludeGridData,
 includeSpreadsheetInResponse, requests
Request contains updateCells/repeatCell/addChart/updateChartSpec/addSheet: true
CellData contains pivotTable: true
```

Donc **pas de writeControl dans ce schéma REST public**, mais présence dans le schéma MCP observé. Ne pas généraliser l’un à l’autre. Aucun OAuth, scope réel accordé, révocation, shared drive, recalcul natif, graphique/pivot Google ou panne d’écriture n’a été exercé faute de compte/projet de test autorisé et d’accès Preview ; c’est une limite de preuve précise, pas une impossibilité du produit.

### 8.3 Reproduction locale minimale

Dans un environnement jetable, installer les versions ci-dessus avec `uv venv` puis `uv pip install --python <venv>/bin/python openpyxl==3.1.5 pypdf==6.1.1 python-docx==1.2.0 reportlab==4.4.4 pillow==12.0.0 defusedxml==0.7.1 'docling-slim[format-docx,format-xlsx]==2.150.0'`. Tesseract/Poppler (`pdftoppm`) et police DejaVu Sans sont des prérequis locaux. Exemple autonome de génération/lecture reproduisant les oracles :

```python
from pathlib import Path
from io import BytesIO
import hashlib, subprocess, zipfile
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from pypdf import PdfReader
from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from openpyxl import Workbook, load_workbook
from openpyxl.chart import BarChart, Reference
from docling.document_converter import DocumentConverter
from docling.datamodel.base_models import InputFormat
p = Path('/tmp/hyperdesk-reproduce-docs'); p.mkdir(exist_ok=True)
im = Image.new('RGB', (1800, 400), 'white')
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 52)
ImageDraw.Draw(im).text((60, 100), 'Facture Hyperdesk 137 CHF', font=font, fill='black')
c = canvas.Canvas(str(p/'source.pdf'))
c.drawString(70, 750, 'Hyperdesk source page 1: 137 CHF'); c.showPage()
c.drawImage(ImageReader(im), 40, 500, width=520, height=116); c.showPage(); c.save()
print([page.extract_text().strip() for page in PdfReader(p/'source.pdf').pages])
subprocess.run(['pdftoppm', '-f', '2', '-singlefile', '-r', '200', '-png',
                str(p/'source.pdf'), str(p/'raster')], check=True)
subprocess.run(['tesseract', str(p/'raster.png'), 'stdout', '-l', 'fra', '--psm', '6', 'tsv'], check=True)
doc = Document(); doc.add_heading('Conditions', level=1)
doc.add_paragraph('Montant approuve 137 CHF'); t = doc.add_table(rows=1, cols=2)
t.cell(0,0).text = 'Reference'; t.cell(0,1).text = 'HD-20'
ins=OxmlElement('w:ins'); ins.set(qn('w:id'),'1')
r=OxmlElement('w:r'); x=OxmlElement('w:t'); x.text='REVISION_NON_LUE'
r.append(x); ins.append(r); doc.element.body.insert(1,ins); doc.save(p/'source.docx')
print([x.text for x in Document(p/'source.docx').paragraphs])
w=Workbook(); s=w.active; s.title='Donnees'
s.append(['Article','CHF']); s.append(['A',100]); s.append(['B',37])
s['B4']='=SUM(B2:B3)'; s['B5']='=B4*2'
g=BarChart(); g.add_data(Reference(s,min_col=2,min_row=1,max_row=3),titles_from_data=True)
s.add_chart(g,'D2'); w.save(p/'base.xlsx')
with zipfile.ZipFile(p/'base.xlsx') as z, zipfile.ZipFile(p/'source.xlsx','w') as out:
    for name in z.namelist():
        b=z.read(name)
        if name=='xl/worksheets/sheet1.xml':
            b=b.replace(b'<f>SUM(B2:B3)</f><v></v>',b'<f>SUM(B2:B3)</f><v>999</v>')
        out.writestr(name,b)
files=[p/'source.pdf',p/'source.docx',p/'source.xlsx']
before={f:hashlib.sha256(f.read_bytes()).digest() for f in files}
for data in [False,True]:
    wb=load_workbook(p/'source.xlsx',read_only=True,data_only=data)
    print(data,wb['Donnees']['B4'].value,wb['Donnees']['B5'].value); wb.close()
wb=load_workbook(p/'source.xlsx'); print(wb['Donnees']._charts[0].series[0].val.numRef.f); wb.close()
cvt=DocumentConverter(allowed_formats=[InputFormat.DOCX,InputFormat.XLSX])
for f in [p/'source.docx',p/'source.xlsx']:
    result=cvt.convert(f)
    print(f.name,result.status,result.errors,result.document.export_to_markdown())
    print('provenance',[(x.text,x.prov) for x in result.document.texts])
print('ORIGINALS_UNCHANGED', all(hashlib.sha256(f.read_bytes()).digest()==before[f] for f in files))
```

Cet exemple documente l’essai, ne remplace pas un corpus représentatif et n’est pas un test produit conservé. La révision brute n’a pas été validée dans Word, les pivots XLSX réels ne sont pas couverts et l’isolation système n’a pas été attaquée par ces fixtures bénignes.

## 9. Qualification représentative et limites proposées — non garanties

### Corpus et protocole

Constituer **60 sources synthétiques ou autorisées et expurgées**, versionnées par hash : 12 PDF texte/tableaux/multicolonnes ; 12 scans dont 6 propres et 6 difficiles (rotation/bruit/faible contraste/page illisible) ; 10 DOCX (titres, tables imbriquées, headers/notes, révisions, dessins) ; 10 XLSX (formules/cache absent ou périmé, erreurs/dates, fusions/masquage, 3 graphiques, 3 pivots réels dont cache partagé et filtre) ; 8 Google Docs (onglets enfants, notes, tableaux, version modifiée) ; 8 Sheets natifs (formules/formatages/graphiques/pivots/protections). Ajouter **12 entrées négatives** séparées (formats exclus, chiffrés, corrompus, limites, archive gonflante bornée, injection, URL non autorisée), jamais de malware réel nécessaire.

Pour chaque source : inventaire d’éléments attendus, oracle humain traçable (texte exact, valeurs, plages, zones illisibles, contenus non interprétables), questions factuelles/absentes/contradictoires, résultat attendu et source/date/version. Utiliser **120 questions** dont au moins 20 sans réponse et 20 avec contradictions interdocuments ; comparer plusieurs pièces jointes. Un second lecteur valide les oracles et la retrouvabilité des citations. Pour Google : comptes jetables A/B, lecteur/éditeur/retiré, My Drive et shared drive autorisé ; aucune donnée client.

| Campagne | Attendu et preuve à conserver |
|---|---|
| Références et absence | Page/section/extrait/plage pointe au bon document/version et étaye réellement la réponse ; inférence marquée ; absence reconnue ; contradictions exposées, pas « plus récent donc vrai ». Mesurer séparément exactitude extraction, récupération et réponse. |
| OCR et lecture partielle | Comparer transcription humaine par page ; pages illisibles/incertaines et figures non lues visibles. Mesurer CER (distance caractères / caractères oracle), montants/dates exacts séparément, ne pas utiliser confiance moteur seule. Cas manuscrit : aucune promesse ; identifier la limite. |
| XLSX | Confronter formules et caches à fichiers de référence enregistrés par Excel (opération de qualification externe, pas intégration produit). Aucune exigence de recalcul par Hyperdesk. Vérifier coordonnées, filtres/caches pivots, séries graphes, éléments non lus. Aucun hash original ne change. |
| Sheets fonctionnel | Création vrai classeur, onglets, cellules, formules et résultats recalculés, formats, chart create/update, pivot create/update. Jeux de valeurs déterministes ; attendre résultat observable borné, comparer oracle et zones non concernées, notamment rich text/chips, protections/fusions et extension pivot. |
| Write-set confirmé | Sans confirmation : zéro mutation ; compte/cibles/changements visibles ; modifier cible/version après préparation => nouvelle confirmation ; outil alternatif non autorisé bloqué. Une confirmation précise peut couvrir plusieurs changements, sans accord permanent. |
| Versions et course | Modifier avant lecture, pendant pagination, entre plan/confirmation/exécution ; trouver et valider revisionId MCP, tester garde périmée et courante. Vérifier que version Drive et révision MCP ne sont jamais confondues. |
| Échecs d’écriture | Sous-requête invalide dans batch après changements valides ; permissions retirées entre deux étapes ; panne après 1er appel ; timeout avant/après commit ; concurrence ; retry. Comparer inventaire/valeurs/objets à état de départ et absence de doublons. **Tout original modifié après échec final est un échec du contrat**, même si compensation semblait possible. |
| Droits/révocation/isolation | A ne lit/écrit jamais B ; retrait ACL, révocation token, déconnexion/reconnexion et impersonation bloquent nouvelles opérations ; anciens souvenirs ne sont pas présentés comme lecture récente. Shared drives, lien direct/resourcekey, policies DLP/IRM/CAA/CSE testés si disponibles. |
| Journaux et flux | Champs d’audit requis/corrélés, aucune copie systématique de contenus/tokens ; user/admin autorisés seulement ; vérifier egress et lieux de chaque service/stockage/poids/trace. Prouver régions et contrats des services retenus dans Choisir le socle technique et les interfaces des modules, avec les preuves disponibles de la recherche hébergement ; aucun benchmark ne les établit. |

### Seuils d’essai à adopter ou recalibrer dans Définir les critères de livraison et l’ordre du développement

Ces nombres sont **hypothèses de qualification**, ni limites déjà implémentées ni engagements vendables. Mesurer sur machine explicitement choisie dans Choisir le socle technique et les interfaces des modules (point de départ : worker **4 vCPU, 8 GiB RAM**, 2 conversions concurrentes), avec versions et options fixées ; relever p50/p95 et pic RSS sur **3 passages**. Une limite dépassée doit donner refus explicite ou résultat partiel annoncé, jamais une troncature dissimulée.

| Dimension | Point de départ proposé et essai de frontière |
|---|---|
| Upload/conversation | **25 MiB/fichier**, **10 fichiers**, **100 MiB cumulés** ; tester juste sous/à/au-dessus et formats trompeurs. |
| PDF/OCR | **200 pages/PDF texte**, **50 pages OCR/document**, raster **300 dpi**, **25 mégapixels/page** ; tester 199/200/201 et 49/50/51. Certaines pages peuvent être traitées avec état partiel explicite, pas une promesse de 200 pages complexes exhaustives. |
| Archives Office | **250 MiB décompressés cumulés**, **10 000 parties**, ratio **100:1**, nesting **2** ; limites proposées, pas détection complète d’attaques. Ne pas décompresser avant contrôle cumulatif borné. |
| XLSX/Sheets lecture | **20 feuilles**, **100 000 cellules non vides**, **1 000 000 coordonnées parcourues max**, **20 graphiques**, **10 pivots** par fichier ; tester gros rectangle clairsemé et dimensions mensongères. Une demande de plage ciblée ne doit pas forcer lecture totale. |
| Exécution locale | **120 s** extraction sans OCR, **300 s** OCR par document, **2 GiB RSS/processus** et limite globale worker ; échec/annulation explicite et suppression temporaires. Vérifier concurrence 1/2 puis surcharge, pas multiplier les workers sans mesure. |
| Google par plan | Point de départ **100 sous-requêtes** et **1 MiB de payload**, **10 000 cellules modifiées** dans un ensemble confirmé ; 1 fichier par batch natif, mais **ne pas déduire exclusion des ensembles multifichiers requis**. Mesurer les cas 100/101 et déterminer stratégie conforme ou arbitrage. |
| Qualité | **100 %** références structurées retrouvables ; **100 %** des cas critiques oracle montants/dates/formules/caches exacts ou incertitude explicitement marquée ; cible **≥95 %** réponses factuelles étayées et **100 %** absence/contradiction critiques correctement signalées. Pour scans propres, cible **CER ≤2 %** ; difficiles : pas de CER garanti, tous échecs/parties illisibles attendus signalés. Un score agrégé ne masque aucun échec critique. |
| Intégrité/droits | **0** écriture sans accord précis, **0** mutation d’original après échec final, **0** altération non prévue, **0** lecture après révocation contrôlée, **0** fuite interutilisateur sur corpus et injections définis. **30 scénarios d’échec/course**, **10 répétitions** chacun ; zéro observé ne prouve pas zéro universel. |

Limites Google documentées actuellement [S14] : recommandation payload **2 MB** (pas hard limit de requête), traitement max **180 s**, quotas lecture/écriture **300/min/projet**, **60/min/utilisateur/projet**. Les quotas de projet peuvent différer. Ne pas transformer ces quotas ni la taille maximale du service Google en capacité Hyperdesk mesurée. Les docs mentionnent évolution de facturation 2026 : aucun tarif/free-tier garanti ici.

## 10. Décisions restantes versus travaux de qualification

**Décisions dans Choisir le socle technique et les interfaces des modules, pas de nouveau ticket doublon :**

1. Sélection finale extracteur/OCR et connecteurs existants ; versions/poids et mode self-hosted vs MCP Google Preview, fondée sur résultats corpus et conditions, pas seulement largeur du catalogue.
2. Mécanisme opposable confirmation/identité/versions et traitement des actions multiétapes. **Si le contrat intact est irréalisable pour des cas requis : soumettre explicitement l’écart au porteur avant lancement**. Un refus permanent, une copie obligatoire ou un simple rollback best-effort ne sont pas des réponses implicitement acceptées.
3. Fixer les limites chiffrées après mesure et la représentation de lecture partielle ; aucune nouvelle promesse d’exhaustivité/parité/recalcul Excel. Les ambiguïtés de vues DOCX (révisions/suggestions) doivent être exposées et qualifiées, pas arbitrées par omission.

**Qualification / tâches déjà routées :** Définir les critères de livraison et l’ordre du développement porte corpus, OAuth/ACL/shared drives, provenance, formules/charts/pivots, preflight, CAS MCP, pannes multisteps/timeout et critères zéro-mutation, charge/limites/isolation. Choisir le socle technique et les interfaces des modules porte les qualifications ouvertes des services sélectionnés : régions/sous-traitants effectifs, licences transitives/modèles, validation Google et conditions spécialisées des connecteurs, ainsi que les mécanismes d’audit, accès administratifs et conservation. Identifier les hébergeurs et fournisseurs IA compatibles avec le pilote, recherche déjà close, fournit ses preuves d’hébergement sans couvrir les conditions spécialisées des connecteurs ; Définir les parcours d’administration entreprise et fournisseur fournit la politique validée, sans nouvelle tâche implicite. Ce ne sont pas de nouvelles décisions métier à faire rediscuter si les critères existants suffisent.

**Aucune capacité requise retirée.** Cette recherche répond à la comparaison et fournit des sondes reproductibles ; elle ne résout ni sélection, ni conformité fournisseur, ni preuve de livraison. Aucun benchmark marketing utilisé pour classer les outils.

## Sources primaires

Toutes consultées le 2026-11-13 ; les URLs de documentation sont évolutives, les SHAs GitHub figent le code lu. Versions/packages sondés explicités séparément des HEAD.

- **S1** [Docling README/licence au SHA](https://github.com/docling-project/docling/blob/31d14a74b7bddc850541ab8363b8585085845313/README.md) ; [modèle DoclingDocument](https://docling-project.github.io/docling/concepts/docling_document/).
- **S2** [Backend XLSX au SHA, caches/charts/bornes](https://github.com/docling-project/docling/blob/31d14a74b7bddc850541ab8363b8585085845313/docling/backend/msexcel_backend.py).
- **S3** [Options avancées, offline/remote services](https://docling-project.github.io/docling/usage/advanced_options/).
- **S4** [Unstructured partitioning](https://docs.unstructured.io/open-source/core-functionality/partitioning) ; [dépôt au SHA et licence](https://github.com/Unstructured-IO/unstructured/tree/ad56303cfae517612afcd5db85d3b4e303aa0d03).
- **S5** [pypdf extraction et limites mémoire](https://pypdf.readthedocs.io/en/stable/user/extract-text.html) ; [licence BSD-3-Clause](https://github.com/py-pdf/pypdf/blob/5f2fa4697ea5cb14f35d769edd80e4d0f15af46e/LICENSE).
- **S6** [Tesseract au SHA, licence/dépendances](https://github.com/tesseract-ocr/tesseract/tree/34f4e3ffc25847740a4b1d52d39d40e8013ace83) ; [CLI/TSV](https://tesseract-ocr.github.io/tessdoc/Command-Line-Usage.html).
- **S7** [python-docx API et exclusions révisions](https://python-docx.readthedocs.io/en/latest/api/document.html) ; [code/licence au SHA](https://github.com/python-openxml/python-docx/tree/e45454602b53e8e572b179ccf1c91093ec9f4ed7).
- **S8** [openpyxl documentation/licence/sécurité](https://openpyxl.readthedocs.io/en/stable/) ; [tutoriel lecture](https://openpyxl.readthedocs.io/en/stable/tutorial.html) ; [formules](https://openpyxl.readthedocs.io/en/stable/simple_formulae.html) ; [pivots](https://openpyxl.readthedocs.io/en/stable/pivot.html).
- **S9** [workspace-mcp README/licence](https://github.com/taylorwilsdon/google_workspace_mcp/blob/65286d80c77589fbe43c85b870979d67794cc91c/README.md), [Drive outils/versions](https://github.com/taylorwilsdon/google_workspace_mcp/blob/65286d80c77589fbe43c85b870979d67794cc91c/gdrive/drive_tools.py), [Drive helpers](https://github.com/taylorwilsdon/google_workspace_mcp/blob/65286d80c77589fbe43c85b870979d67794cc91c/gdrive/drive_helpers.py), [Sheets outils](https://github.com/taylorwilsdon/google_workspace_mcp/blob/65286d80c77589fbe43c85b870979d67794cc91c/gsheets/sheets_tools.py), [scopes](https://github.com/taylorwilsdon/google_workspace_mcp/blob/65286d80c77589fbe43c85b870979d67794cc91c/auth/scopes.py), [télémétrie](https://github.com/taylorwilsdon/google_workspace_mcp/blob/65286d80c77589fbe43c85b870979d67794cc91c/core/telemetry.py).
- **S10** [xing5 MCP Sheets README](https://github.com/xing5/mcp-google-sheets/blob/b2f98244590f1d0982505f4faa908731278ea998/README.md), [code batch/scopes/auth](https://github.com/xing5/mcp-google-sheets/blob/b2f98244590f1d0982505f4faa908731278ea998/src/mcp_google_sheets/server.py), [licence MIT](https://github.com/xing5/mcp-google-sheets/blob/b2f98244590f1d0982505f4faa908731278ea998/LICENSE).
- **S11** [Sheets MCP référence](https://developers.google.com/workspace/sheets/api/reference/mcp) et [configuration/Preview/OAuth](https://developers.google.com/workspace/sheets/api/guides/configure-mcp-server), [catalogue public interrogé](https://sheetsmcp.googleapis.com/mcp/v1).
- **S12** [Drive MCP référence](https://developers.google.com/workspace/drive/api/reference/mcp), [éligibilité GenAI](https://developers.google.com/workspace/drive/api/guides/drive-mcp-server-file-eligibility), [Drive File/version/capabilities](https://developers.google.com/workspace/drive/api/reference/rest/v3/files), [scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).
- **S13** [Docs MCP référence](https://developers.google.com/workspace/docs/api/reference/mcp), [Docs onglets](https://developers.google.com/workspace/docs/api/how-tos/tabs), [Drive export](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export).
- **S14** [Sheets quotas/limites](https://developers.google.com/workspace/sheets/api/limits), [batchUpdate atomicité et concurrence](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate), [masques de champs](https://developers.google.com/workspace/sheets/api/guides/batchupdate), [pivots](https://developers.google.com/workspace/sheets/api/guides/pivot-tables), [CellData/runs](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/cells), [Discovery public interrogé](https://sheets.googleapis.com/$discovery/rest?version=v4).
- **S15** [OAuth révocation](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke) ; [Google User Data Policy](https://developers.google.com/terms/api-services-user-data-policy).
- **S16** [Apache-2.0 obligations](https://www.apache.org/licenses/LICENSE-2.0), [Google Workspace CLI / changelog](https://github.com/googleworkspace/cli), [MCP Toolbox bases de données](https://github.com/googleapis/mcp-toolbox).
- **S17** Métadonnées mainteneurs interrogées directement : [PyPI openpyxl](https://pypi.org/pypi/openpyxl/json), [pypdf](https://pypi.org/pypi/pypdf/json), [python-docx](https://pypi.org/pypi/python-docx/json), [Docling](https://pypi.org/pypi/docling/json), [Unstructured](https://pypi.org/pypi/unstructured/json) ; GitHub `repos/<owner>/<repo>/commits/HEAD` aux SHAs cités. Dates de publication observées, pas garantie de maintenance future.
