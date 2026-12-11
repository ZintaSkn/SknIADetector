# Évaluation de SknIADetector

Date : 10 décembre 2026. Version 1.1.0.

Cette évaluation mesure ce que le logiciel trouve réellement, sur des textes dont on connaît l'origine. Les scripts et les données sont dans `evaluation/` ; `npm run evaluer` refait toutes les mesures.

## 1. Données

- Textes humains : 166 résumés en français déposés sur HAL entre 2005 et 2019, donc avant les grands modèles de langage. Douze disciplines (sociologie, économie, géographie, éducation, histoire, droit, médecine, agronomie, environnement, informatique, anthropologie, gestion), entre 120 et 450 mots chacun.
- Textes IA : 60 résumés rédigés par deux modèles Claude (30 chacun) à partir des titres de 60 de ces articles. Les modèles n'ont reçu aucune consigne de style.
- Deux paires de résumés humains sont des doublons réels sur HAL (mêmes auteurs). Le logiciel les a trouvées ; elles ont été retirées du banc de similitude pour ne pas fausser la vérité terrain.

## 2. Similitude

Méthode : 84 documents d'environ 1 300 mots fabriqués à partir de résumés originaux, dans lesquels on insère des passages de 80 autres résumés (le « corpus ») à un taux connu : 0, 5, 10, 15, 20, 25 ou 35 %. Chaque mot copié est connu, ce qui permet de mesurer précision et rappel mot par mot. Trois manières de copier :

- exacte : copier-coller ;
- légère : articles et mots de liaison changés, virgules retirées, « notamment » ajouté tous les dix mots, « est » et « sont » remplacés ;
- profonde : un mot sur trois modifié ou remplacé par un synonyme, ordre des deux moitiés inversé.

| Copie | Précision | Rappel | Erreur moyenne sur le taux | Verdict CAMES (20 %) juste |
|---|---|---|---|---|
| Exacte | 97,9 % | 94,8 % | 1,3 point | 27 sur 28 |
| Légère | 96,7 % | 57,3 % | 7,1 points (sous-estimation) | 21 sur 28 |
| Profonde | 93,5 % | 60,0 % | 6,5 points (sous-estimation) | 22 sur 28 |

Précision : part des mots signalés qui étaient vraiment copiés. Rappel : part des mots copiés que le logiciel a trouvés.

Lecture :

- Le copier-coller est trouvé de façon fiable. Le verdict au seuil de 20 % est juste dans 27 cas sur 28 ; le cas faux est un document proche du seuil.
- Une copie retouchée est trouvée à un peu plus de moitié. Le taux est alors sous-estimé d'environ 7 points : un document réellement à 25 % peut apparaître autour de 18 %. Avant cette évaluation, le rappel sur les copies légères était de 21 % ; il est passé à 57 % grâce à la nouvelle passe « graines et extension ».
- Entre textes humains indépendants (166 résumés comparés deux à deux), le logiciel trouve 8 passages, dont 7 viennent des deux paires de doublons réels. Il reste 1 rencontre fortuite (15 mots proches entre deux articles sur le même sujet), soit 1 résumé sur 166.

Ce banc ne mesure que l'algorithme de comparaison. Il ne mesure pas la couverture des sources : un texte copié d'une source que le logiciel ne consulte pas (base privée, mémoire non publié, article payant) ne sera jamais trouvé.

## 3. Texte généré par IA

### Ancien indice (marques du SKILL.md seules)

AUC de 0,48 : pas mieux que le hasard. Aucun des 60 résumés IA n'a été signalé, alors que 3 % des résumés humains l'étaient. Les expressions de la liste (« de plus », « en outre », « s'inscrit dans », « clé ») sont plus fréquentes chez les chercheurs de 2005-2019 que chez les modèles récents.

### Nouveau modèle stylométrique

Dix indices de style ont été mesurés un par un. Les plus nets, du côté humain : phrases de longueur irrégulière, parenthèses, chiffres, sigles, points-virgules et deux-points. Autrement dit, les textes humains donnent des détails concrets (effectifs, dates, sigles d'institutions, pourcentages) ; les résumés IA écrits à partir d'un titre restent généraux.

Ces indices sont combinés par une régression logistique, évaluée par validation croisée à 5 plis répétée 10 fois (le modèle n'est jamais jugé sur un texte qu'il a vu pendant l'apprentissage).

| Mesure | Valeur |
|---|---|
| AUC (validation croisée) | 0,90 (de 0,89 à 0,90 selon les tirages) |
| Seuil retenu | faux positifs limités à 5 % des textes humains |
| Textes IA repérés à ce seuil | 35 % |
| Seuil strict (1 % de faux positifs) | 7 % des textes IA repérés |

Le logiciel signale une phrase si le modèle la juge probable, ou si elle porte une forte densité de marques du SKILL.md (formules de chatbot, résidus d'outil). Avec ces deux critères, 4,8 % des résumés humains ont au moins une phrase signalée.

Lecture :

- Le modèle sépare bien les deux groupes en moyenne (AUC 0,90), mais à un seuil prudent il ne repère qu'un texte IA sur trois. Un taux IA de 0 % ne prouve donc pas qu'un texte est humain.
- Un texte humain sur vingt environ est signalé à tort. Un taux IA élevé ne prouve donc pas qu'un texte a été généré.
- Le modèle a appris sur des résumés. Sur d'autres genres (introduction de thèse, revue de littérature, entretiens retranscrits), sa précision n'est pas mesurée. Il apprend aussi que les textes humains contiennent des chiffres et des sigles : un chapitre théorique humain, sans données, risque d'être signalé plus souvent.
- Les textes IA viennent de deux modèles Claude seulement. Les textes d'autres outils, ou retouchés par un humain, n'ont pas été testés.

Pour l'adapter à une discipline, il suffit de remplacer les fichiers de `evaluation/donnees/` par des textes de cette discipline dont l'origine est connue, puis de lancer `node evaluation/modele.js`.

## 3 bis. Vérification des références

Script : `evaluation/references.js`. 60 références au format APA, sans DOI : 30 vraies (articles tirés au hasard dans Crossref) et 30 inventées. Les inventées reprennent de vrais auteurs, une vraie revue et une vraie année, avec un titre recomposé à partir de deux autres articles, comme le produisent les modèles de langue.

| Mesure | Résultat |
|---|---|
| Vraies références confirmées | 29 sur 30 |
| Références inventées signalées (introuvables ou à corriger) | 30 sur 30 |
| Durée | 65 s pour 60 références |

La vraie référence manquée est un article indonésien au titre long. Le test est favorable sur un point : les vraies références viennent de Crossref, où le logiciel les cherche en premier. Les références africaines francophones (rapports, thèses, revues non indexées) seront plus souvent « introuvables » ; ce statut demande donc une vérification à la main, pas une conclusion. Un DOI inexistant, lui, est une erreur certaine.

## 3 ter. Traductions et paraphrases (similitude de sens)

Modèle local : paraphrase-multilingual-MiniLM-L12-v2 (50 langues, 118 Mo, sans envoi du texte hors de l'ordinateur). Script : `evaluation/semantique.js`, résultats dans `evaluation/resultats-semantique.json`.

Données : 142 thèses de theses.fr dont l'auteur a rédigé un résumé en français et un en anglais, sur des sujets voisins (Burkina Faso, Sénégal, Côte d'Ivoire, Cameroun, Bénin, Mali, paludisme, agriculture familiale, décentralisation, éducation de base) : 1 354 phrases françaises, 1 370 phrases anglaises.

Règle retenue : une phrase compte si son score dépasse 0,80 (traduction) ou 0,85 (paraphrase dans la même langue) ET si une phrase voisine, à trois phrases au plus, correspond à la même source.

| Mesure, par phrase | Résultat |
|---|---|
| Phrases françaises dont la traduction anglaise est retrouvée | 66 % |
| Fausses alertes « traduction » (comparaison aux résumés anglais des autres thèses) | 0,15 % |
| Fausses alertes « paraphrase » (comparaison aux résumés français des autres thèses) | 0,15 % |

Les deux résumés d'une thèse ne se traduisent pas toujours phrase à phrase : 66 % est donc un minimum. Les paraphrases profondes n'ont pas pu être mesurées, faute de paires de référence ; seule leur absence de fausses alertes l'a été.

Limite importante : une traduction n'est repérée que si sa source fait partie des textes comparés. Le logiciel y ajoute les pages Wikipédia anglaises équivalentes aux pages françaises trouvées et des pages anglaises cherchées par les noms propres et sigles du document. Pour un article scientifique anglais, il faut le placer dans le dossier `corpus/`. Essai réel : sur quatre phrases traduites de Wikipédia anglais, deux ont été retrouvées ; Wikipédia avait limité les requêtes pendant l'essai.

Ces phrases ne sont pas ajoutées au taux de similitude du CAMES : elles sont signalées à part et le bilan ne peut pas être « conforme » tant qu'il en reste.

## 3 quater. Ruptures de style entre chapitres

Script : `evaluation/ruptures.js`, résultats dans `evaluation/resultats-ruptures.json`. Données : 200 documents de six chapitres, chaque chapitre fait de cinq résumés HAL de sciences humaines et sociales ; un document sur deux a un chapitre remplacé par cinq résumés rédigés par IA. Le modèle stylométrique est réappris à chaque pli sans les textes de test (validation croisée à deux plis).

| Mesure, par chapitre | Résultat |
|---|---|
| Chapitres IA repérés | 88 % |
| Chapitres humains signalés par l'indice IA | 0,3 % |
| Chapitres humains signalés au total (indice IA ou écart de style) | 1,6 % |

L'écart de style seul (longueur des phrases, ponctuation, vocabulaire) ne repère aucun chapitre IA dans ce test ; il est gardé comme simple information, au seuil où il produit 1,4 % de signalements. Limite : dans ce banc d'essai, chaque chapitre mêle cinq auteurs, alors qu'une vraie thèse n'en a qu'un. Les annexes et les entretiens retranscrits peuvent aussi paraître atypiques.

## 3 quinquies. Nouvelles sources

- theses.fr : recherche dans les notices des thèses françaises, puis comparaison aux résumés français et anglais. Essai réel : une phrase copiée d'un résumé de thèse est retrouvée en 1,5 s.
- CORE : agrégateur de dépôts en libre accès qui fournit le texte intégral. Il exige une clé gratuite (`web.coreCle` dans `config.json`) ; sans clé, il n'est pas consulté et le rapport le dit. Non testé faute de clé.
- HAL : son API ne cherche que dans les notices et les résumés (essai fait sur des phrases du corps d'articles : aucune trouvée), et le téléchargement des PDF est protégé contre les robots. Le logiciel ne contourne pas cette protection.
- OpenEdition, Persée et AJOL n'offrent pas d'interface de recherche ouverte utilisable ici ; une partie de leurs contenus passe par CORE.

## 4. Formats, volume et vitesse

- Word, PDF, LaTeX (avec `\input`, accents, formules et citations retirées) et texte : 30 essais automatiques, tous réussis (`npm test`).
- Un PDF de 1 501 pages est refusé ; un texte de 1 439 pages (431 529 mots) est analysé en 6 secondes sans le web.
- Recherche web en mode standard : un document d'essai est analysé en moins de 20 secondes ; au plus 4 minutes pour un long document (400 phrases), 30 minutes en mode approfondi (3 000 phrases).

## 5. Sécurité

Vérifiée par des requêtes réelles contre le serveur :

- accès refusé sans le code de session (API et rapports : 403) ;
- en-tête Host étranger refusé (421), contre le « DNS rebinding » ;
- fichier .exe refusé, traversée de chemin vers `config.json` refusée (404) ;
- seuls les liens Google Docs sont acceptés ;
- un `\input{../secret}` dans un fichier LaTeX n'est pas suivi ;
- en-têtes CSP et anti-iframe présents.

Le serveur n'est conçu que pour un usage local, sur l'ordinateur de l'utilisateur. Il n'a ni comptes, ni limitation de débit, ni isolation entre utilisateurs : il ne doit pas être exposé tel quel sur Internet.

## 5 bis. Audit de la version 1.3.0 et corrections (1.3.1)

L'audit a porté sur les essais automatiques, des cas limites fabriqués, la relecture du code de sécurité et trois analyses réelles faites par l'utilisateur. Il a trouvé onze écarts, tous corrigés en 1.3.1 et couverts par un essai automatique :

| Écart constaté en 1.3.0 | Correction en 1.3.1 |
|---|---|
| Document vide déclaré « Conforme » | Refus sous 50 mots lisibles |
| Taux IA de 100 % sur le texte « Bonjour. » | Taux IA non calculé sous 150 mots de prose |
| Taux IA de 0 % sur un texte anglais, sans avertissement | Taux IA non calculé hors du français, le rapport le dit |
| Notes de bas de page et de fin Word ignorées | Notes lues et analysées |
| Fichiers .txt Windows-1252 illisibles (« �l�ves ») | UTF-8, UTF-16 et Windows-1252 reconnus |
| « Conforme » sans recherche web | « Analyse limitée au corpus local » |
| Wikipédia ralenti (attente de 14 s après 7 requêtes) : analyse réelle de 32 pages en 9 min, Wikipédia arrêté à 100 phrases sur 270 | Identifiant conforme aux règles de Wikimedia : aucune attente imposée sur les essais suivants |
| « 4 min au plus » alors que l'analyse complète en prenait 9 | Durées décrites pour la seule recherche web |
| Fichier Word annoncé à 1 page pour 4 189 mots | Plus grand du nombre annoncé et de l'estimation |
| Archive .zip piégée décompressée avant contrôle de taille | Contrôle avant décompression |
| Rapports (texte complet des documents) conservés sans limite | Suppression après 30 jours, réglable |

Limite : le gain de vitesse sur Wikipédia a été mesuré sur quelques dizaines de requêtes, pas sur une nouvelle analyse complète d'un long document. Sur trois passages complets de la suite d'essais avec le web, un a échoué une fois à retrouver la copie de Wikipédia (coupure réseau probable) ; les deux suivants ont réussi.

## 6. Ce que cette évaluation ne couvre pas

- La couverture des sources par rapport à Compilatio ou Turnitin : impossible à mesurer sans accès à leurs bases.
- La recherche web au-delà du document d'essai : Wikipédia limite le nombre de requêtes par poste, OpenAlex exige maintenant une clé.
- La réécriture assistée par Claude : non testée en conditions réelles, faute de clé API valide.

## 7. Conclusion

SknIADetector est fiable pour repérer le copier-coller dans les sources qu'il consulte, et il donne un verdict juste au seuil de 20 % du CAMES dans presque tous les cas de copie directe. Il sous-estime les copies retouchées d'environ 7 points. Son taux IA est un indice de relecture : utile pour désigner des passages, insuffisant pour conclure. Aucune décision disciplinaire ne devrait reposer sur ce seul taux.
