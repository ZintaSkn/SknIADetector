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

## 6. Ce que cette évaluation ne couvre pas

- La couverture des sources par rapport à Compilatio ou Turnitin : impossible à mesurer sans accès à leurs bases.
- La recherche web au-delà du document d'essai : Wikipédia limite le nombre de requêtes par poste, OpenAlex exige maintenant une clé.
- La réécriture assistée par Claude : non testée en conditions réelles, faute de clé API valide.

## 7. Conclusion

SknIADetector est fiable pour repérer le copier-coller dans les sources qu'il consulte, et il donne un verdict juste au seuil de 20 % du CAMES dans presque tous les cas de copie directe. Il sous-estime les copies retouchées d'environ 7 points. Son taux IA est un indice de relecture : utile pour désigner des passages, insuffisant pour conclure. Aucune décision disciplinaire ne devrait reposer sur ce seul taux.
