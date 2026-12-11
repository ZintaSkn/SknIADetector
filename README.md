# SknIADetector : similitude et marques d'écriture IA

Logiciel local qui analyse un mémoire, une thèse ou un rapport (Word, PDF, LaTeX, Google Docs, 1 500 pages au plus) et donne trois résultats : le taux de similitude avec des sources existantes, la part du texte qui présente des marques d'écriture IA, et des propositions de réécriture pour passer sous le seuil de similitude du CAMES. Les marques d'écriture IA viennent du fichier `data/SKILL.md` (skill sknhumanizer) et des termes validés après chaque mise à jour depuis Wikipédia.

## Installation

**Windows, sans installation :** décompressez `SknIADetector-1.2.0-windows.zip` puis double-cliquez sur `Lancer SknIADetector.cmd`. Node.js est fourni dans le dossier `node`, et l'interface s'ouvre dans le navigateur. Cette archive se fabrique avec `node outils/paquet.js` puis `node outils/windows.js`.

**Autres systèmes :** Node.js 20 ou plus récent est nécessaire (testé avec Node.js 26).

```powershell
npm install
```

## Utilisation

Interface dans le navigateur (http://127.0.0.1:8765) :

```powershell
npm start
```

Ligne de commande :

```powershell
node src/cli.js analyser "C:\chemin\memoire.docx"
```

```powershell
node src/cli.js analyser "https://docs.google.com/document/d/IDENTIFIANT/edit"
```

Chaque analyse écrit quatre fichiers dans `rapports/` : le rapport HTML annoté, un résumé JSON, un fichier de conseils passage par passage et une version de travail où seules les corrections sans risque sont appliquées (résidus d'outils, paramètres `utm_`, tirets longs, Markdown, formules de chatbot).

Formats acceptés : `.docx`, `.pdf` (avec couche texte ; un PDF scanné doit d'abord passer par un OCR), `.tex` (les `\input` et `\include` sont suivis ; dans l'interface, envoyez le projet LaTeX en `.zip`), `.txt`, lien Google Docs partagé en lecture pour « tous les utilisateurs disposant du lien ». Les `.doc` (Word 97-2003) sont refusés : enregistrez-les en `.docx`.

## Ce que mesurent les chiffres

Taux de similitude. Le texte est découpé en suites de 5 mots normalisés, hachées puis sélectionnées par winnowing (Schleimer, Wilkerson et Aiken, SIGMOD 2003). Toute copie de 8 mots ou plus présente dans une source consultée est retrouvée. Le taux est la part des mots du document couverts par ces copies. Le rapport donne aussi le taux hors citations entre guillemets et hors bibliographie.

Sources consultées : les documents que vous placez dans `corpus/` (anciens mémoires, articles, cours ; sous-dossiers compris), puis, si la recherche web est active, Wikipédia en français et en anglais et les résumés indexés par OpenAlex et HAL. Pour la recherche web, le logiciel choisit jusqu'à 60 phrases réparties dans tout le document et envoie pour chacune ses 8 mots les plus distinctifs. Aucun autre extrait ne quitte l'ordinateur.

Seuil CAMES. Le Guide d'évaluation des enseignants-chercheurs et chercheurs (GEE-CC) 2024-2028 du CAMES déclare irrecevable un dossier dont une production présente un taux de plagiat ou de similitude égal ou supérieur à 20 %. Le logiciel vise par défaut 10 % (`seuils.similariteCible` dans `config.json`) pour garder une marge, car les plateformes exigées par le CAMES (Compilatio, e-plagiat) consultent des bases que ce logiciel ne voit pas. Le CAMES ne fixe pas de seuil pour le texte généré par IA.

Marques d'écriture IA. Chaque phrase reçoit l'indice d'une fenêtre d'environ 250 mots centrée sur elle. L'indice combine la densité pondérée des marques (vocabulaire, formules, constructions, résidus d'outils) et la régularité de longueur des phrases. Une phrase est comptée si cet indice dépasse 0,5 et qu'elle porte elle-même une marque, ou que ses deux voisines en portent. Un résidu d'outil (`oaicite`, `utm_source=chatgpt.com`...) suffit à signaler sa phrase. Les expressions courantes en sciences sociales et en développement (« développement durable », « mots-clés ») sont ignorées ; la liste est dans `config.json`, rubrique `ia.exceptionsMarqueurs`.

Cet indice signale des passages à relire. Il ne prouve pas qu'un texte a été généré, comme le rappelle la section Limites du SKILL.md.

## Rendre l'indice IA plus rigoureux : la calibration

Les poids par défaut sont fixés à la main. Pour les ajuster et mesurer leur précision, réunissez deux dossiers de textes de votre discipline dont l'origine est connue (au moins 2 500 mots chacun) :

```powershell
node src/cli.js calibrer --humain "C:\textes\humains" --ia "C:\textes\generes"
```

Le logiciel apprend les poids sur 80 % des segments, puis affiche l'AUC, l'exactitude et le taux de faux positifs mesurés sur les 20 % restants. Les poids sont enregistrés dans `data/poids-ia.json` et le rapport indique ensuite « indice calibré ».

## Mise à jour automatique des marqueurs

Le serveur vérifie au démarrage puis toutes les 6 heures si la dernière mise à jour date de plus de 7 jours (`miseAJour.joursEntreMAJ`). Elle lit la page Wikipedia:Signs of AI writing par l'API MediaWiki, extrait les termes de chaque bloc « Words to watch » avec le nombre de références qui les appuient, et les place en attente de validation. Elle relève aussi les publications récentes sur arXiv et OpenAlex (onglet Veille de l'interface).

Les termes ne deviennent actifs qu'après validation, dans l'interface ou en ligne de commande :

```powershell
node src/cli.js candidats
```

```powershell
node src/cli.js valider ID1 ID2
```

Le SKILL.md demande qu'un marqueur soit vérifiable et documenté : validez en priorité les termes appuyés par au moins une référence, et rejetez les mots trop généraux (« moment », « represents »). Pour tout valider sans relecture, mettez `miseAJour.validationAutomatique` à `true` : seuls les termes appuyés par une référence passeront alors.

Pour une mise à jour hebdomadaire même sans ouvrir l'interface, créez une tâche Windows (remplacez le chemin) :

```powershell
schtasks /Create /SC WEEKLY /D MON /ST 09:00 /TN "MAJ marqueurs IA" /TR "node C:\chemin\detecteur-ia-plagiat\src\cli.js maj"
```

D'autres pages peuvent être ajoutées dans `miseAJour.sourcesMarqueurs` : type `mediawiki` (API et titre de page) ou type `web` (URL ; le logiciel propose alors les expressions entre guillemets proches des mots IA, AI, LLM ou ChatGPT). Wikimedia demande un User-Agent qui permet de vous contacter : vous pouvez ajouter une adresse ou une URL dans `web.userAgent`.

Le SKILL.md fixe sa prochaine révision à juin 2027 ; le logiciel l'affiche quand cette date est dépassée. Pour changer de version du skill, remplacez `data/SKILL.md`.

## Réécriture assistée (facultative)

Le rapport et le fichier de conseils proposent déjà, sans IA, une correction pour chaque passage : citer entre guillemets avec la référence, ou reformuler avec vos mots en gardant l'appel de citation. Le plan de réduction classe les passages à traiter en premier pour passer sous la cible.

La réécriture assistée envoie en plus les passages signalés à l'API d'Anthropic (modèle `claude-opus-5-5`, avec le SKILL.md comme consigne). Elle garde les idées, résultats et références, n'ajoute aucun fait, met des crochets là où une information manque, et liste les points à vérifier. Elle relève de la production substantielle : elle ne démarre que si l'auteur confirme que le règlement de son établissement l'autorise et qu'il la déclarera (cases à cocher dans l'interface, option `--autorise` en ligne de commande). Identifiants :

```powershell
ant auth login
```

ou une variable `ANTHROPIC_API_KEY`. Une variable `ANTHROPIC_AUTH_TOKEN` passe avant la connexion `ant` : si elle ne vient pas de la Console Anthropic, supprimez-la. Pour vérifier la configuration sur un seul passage court (appel facturé) : `node test/essai-reecriture.js`. N'envoyez pas de passages contenant des données personnelles d'enquêtés non anonymisées.

## Limites

Documents refusés ou traités à part : moins de 50 mots lisibles (document vide, scanné ou protégé) : analyse refusée. Moins de 150 mots de prose, ou document qui n'est pas en français : le taux IA n'est pas calculé, car le modèle a été appris et validé sur des fenêtres de 250 mots de prose française ; le rapport le dit. Les notes de bas de page et de fin des fichiers Word sont analysées, placées avant la bibliographie. Les fichiers .txt et .tex enregistrés en Windows-1252 (Bloc-notes) ou en UTF-16 sont lus correctement. Le nombre de pages retenu pour un fichier Word est le plus grand entre celui que Word annonce (pas toujours à jour) et l'estimation à 300 mots par page.

Sans recherche web, le bilan n'est jamais « conforme » : il indique « Analyse limitée au corpus local ».

Un taux bas ici ne garantit pas un taux bas sur Compilatio ou Turnitin : leurs bases privées, les mémoires non mis en ligne et le texte intégral des articles payants ne sont pas consultés. Ajoutez dans `corpus/` les documents de votre domaine que vous avez le droit de conserver.

La recherche web porte sur un échantillon de phrases. Augmenter `web.requetesMax` élargit l'échantillon et allonge l'analyse (environ 3 à 4 secondes par requête depuis une connexion lente).

Un document placé dans `corpus/` et analysé ensuite se retrouve à 100 % de similitude avec lui-même : ne mettez pas le document à analyser dans ce dossier. L'option `similarite.archiverSoumissions` copie chaque document analysé dans `corpus/archives` pour les comparaisons suivantes ; elle est désactivée par défaut.

## Essais

```powershell
npm test
```

Fabrique des documents Word, PDF et LaTeX d'essai (copie d'un mémoire du corpus, copie de Wikipédia, citation, passage à marques, texte de 1 439 pages, PDF de 1 501 pages) et vérifie 38 résultats attendus avec la recherche web, 37 sans (dont reformulation légère, absence de faux positif, bilan, inclusion LaTeX hors projet, extraction et vérification des références, formats APA et ISO 690, traduction d'un texte anglais, chapitre écrit par IA, résumé de thèse de theses.fr). Ajoutez `-- --sans-web` pour sauter la recherche en ligne.

## Traductions et paraphrases

Un modèle multilingue local (paraphrase-multilingual-MiniLM-L12-v2, 118 Mo) compare les phrases par leur sens, quelle que soit leur langue. Il repère une phrase traduite de l'anglais ou paraphrasée en profondeur, que les empreintes ne voient pas. Le texte ne quitte pas l'ordinateur.

- Le modèle est téléchargé une fois depuis Hugging Face dans `~/.sknia/modeles` (dossier court : le moteur ONNX refuse les chemins Windows de plus de 260 caractères). Sans connexion, lancez d'abord `node src/cli.js modele`.
- Il compare le document aux sources web retrouvées, aux pages Wikipédia anglaises correspondantes et à tout le dossier `corpus/`. Pour vérifier une traduction d'un article anglais, placez cet article dans `corpus/`.
- Une phrase compte seulement si une phrase voisine correspond à la même source. Ces phrases sont signalées à part, sans s'ajouter au taux du CAMES, et le bilan passe en « à vérifier ».
- Mesure : 66 % des phrases traduites retrouvées, 0,15 % de fausses alertes (voir EVALUATION.md).

## Ruptures de style entre chapitres

Le document est découpé en chapitres (« Chapitre 1 », « Partie II »...), sinon en grandes sections (Introduction, Méthodologie, Résultats...), sinon en blocs de 1 500 mots. Pour chaque partie, le logiciel calcule l'indice IA du modèle stylométrique et compare ses habitudes d'écriture à celles des autres parties. Une partie dont l'indice IA dépasse nettement celui du reste est signalée : 88 % des chapitres IA repérés, 0,3 % de chapitres humains signalés à tort. Un écart de style fort est affiché comme simple information.

## Sources consultées

Wikipédia (fr, en), OpenAlex, HAL, theses.fr (résumés des thèses françaises) et CORE (texte intégral de dépôts en libre accès, clé gratuite à mettre dans `web.coreCle`). L'API de HAL ne cherche que dans les résumés, et ses PDF sont protégés contre les robots : le logiciel ne contourne pas cette protection.

## Références bibliographiques et citations

La bibliographie (section titrée « Bibliographie », « Références »... dans la seconde moitié du document) est découpée en références. Quand la recherche web est cochée :

- un DOI est vérifié auprès de doi.org, qui couvre tous les organismes d'enregistrement : un DOI inexistant est une erreur certaine ;
- sans DOI, la référence est cherchée dans Crossref, HAL puis OpenLibrary (livres). Elle est « confirmée » si au moins 75 % des mots du titre trouvé figurent dans la référence et que l'année (à un an près) et le premier auteur concordent ; « à corriger » si le titre correspond mais pas l'année ou l'auteur ; « introuvable » sinon.

Une référence introuvable n'est pas forcément fausse : rapports, lois, mémoires et ouvrages locaux sont rarement indexés. Le logiciel contrôle aussi, sans connexion, la cohérence entre les citations auteur-date du texte et la bibliographie (citées mais absentes, présentes mais jamais citées).

Pour chaque source retrouvée par la similitude, et pour chaque référence confirmée, le rapport donne la citation en APA 7 et en ISO 690. Mesure : `node evaluation/references.js` (voir EVALUATION.md).

## Sécurité

- Le serveur n'écoute que sur 127.0.0.1 et refuse toute requête dont l'en-tête Host n'est pas 127.0.0.1 ou localhost.
- Un jeton aléatoire est créé à chaque démarrage et inséré dans la page. Sans lui, l'API et les rapports répondent 403 : un autre site ouvert dans le navigateur ne peut ni lancer d'analyse ni lire un rapport.
- Envois limités à 300 Mo (`securite.televersementMaxMo`), extensions filtrées, fichiers temporaires effacés après l'analyse, une analyse à la fois.
- Archives .zip LaTeX : seuls les fichiers .tex, .bib, .sty, .cls et .txt sont extraits, sans sortir du dossier temporaire, 5 000 fichiers et 200 Mo au plus. La taille est contrôlée avant la décompression : une archive piégée est refusée sans saturer la mémoire.
- `\input` et `\include` ne peuvent pas lire un fichier situé hors du dossier du document.
- PDF lus sans évaluation de code (`isEvalSupported: false`) ; .docx dont le contenu décompressé dépasse 1 Go refusés.
- Seuls les liens `https://docs.google.com/document/d/...` sont acceptés.
- Les rapports contiennent le texte des documents analysés : ils sont supprimés après 30 jours (`rapports.conservationJours` dans config.json, 0 pour les garder).

## Vitesse, couverture et bilan

- Mode standard : jusqu'à 400 phrases testées sur le web, recherche web limitée à 4 minutes. Mode approfondi (case dans l'interface, ou `--approfondi`) : jusqu'à 3 000 phrases, recherche web limitée à 30 minutes. La vérification des références et la comparaison par le sens s'y ajoutent : sur un document de 30 pages et une connexion lente, l'analyse complète a pris 9 minutes. Les phrases sont testées dans un ordre réparti sur tout le document : si le temps manque, ce qui a été testé couvre quand même l'ensemble.
- Wikipédia et HAL reçoivent plusieurs phrases par requête (opérateur OR), ce qui divise le nombre de requêtes.
- Deux passes de comparaison : copie exacte, puis reformulation légère (mots de liaison, accords, élisions ou ponctuation changés).
- Une source qui refuse les requêtes (quota, trop de requêtes) est retirée de l'analyse et signalée. Si Wikipédia ou HAL manque, le bilan affiche « Analyse incomplète » au lieu de « Conforme ».
- OpenAlex demande une clé gratuite quand le quota partagé de l'adresse IP est épuisé : la mettre dans `web.openalexCle`.
- Le bilan (état, chiffres, sources principales, couverture réelle, actions à mener) s'affiche dans l'interface à la fin de l'analyse, en tête du rapport HTML et dans la ligne de commande. Couleurs : vert sous la cible de 10 %, jaune entre la cible et le seuil du CAMES ou si l'analyse est incomplète, rouge au-delà de 20 %.

## Évaluation

Les mesures de précision (similitude et texte IA, sur 166 résumés HAL humains et 60 résumés écrits par IA) sont dans [EVALUATION.md](EVALUATION.md). `npm run evaluer` les refait.

