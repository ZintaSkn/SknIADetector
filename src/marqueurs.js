// Construit la liste des marqueurs à partir du fichier SKILL.md (sknhumanizer),
// des marqueurs structurels décrits dans ce fichier et des marqueurs validés après mise à jour.
import fs from 'node:fs';
import { chemin, lireJSON, DATA } from './config.js';
import { echapperRegex, sansAccents } from './texte.js';
import path from 'node:path';

export const FICHIER_SKILL = chemin('data', 'SKILL.md');
export const FICHIER_VALIDES = path.join(DATA, 'marqueurs-valides.json');

const MOIS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };

function listeVirgules(s) {
  return s.split(/,\s*/).map(x => x.trim().replace(/^et\s+/, '')).filter(Boolean);
}

// Expression régulière tolérante pour un terme : flexions simples et accents facultatifs.
export function regexTerme(terme, langue) {
  const base = echapperRegex(sansAccents(terme.toLowerCase())).replace(/\s+/g, '\\s+').replace(/'/g, "['’]");
  const suffixe = langue === 'en' ? "(?:s|es|d|ed|ing|ly)?" : '(?:e|s|es|x|aux|ment)?';
  const simple = /[a-z]$/.test(base) && !/\s/.test(terme);
  const fin = simple ? suffixe : '';
  const corps = simple && langue !== 'en' && base.endsWith('al') ? `(?:${base}${fin}|${base.slice(0, -2)}aux)` : `${base}${fin}`;
  return new RegExp(`(?<![\\p{L}\\p{N}])${corps}(?![\\p{L}\\p{N}])`, 'giu');
}

export function lireSkill(fichier = FICHIER_SKILL) {
  const md = fs.readFileSync(fichier, 'utf8');
  const corps = md.replace(/^---[\s\S]*?---/, '');
  const marqueurs = [];
  const ajouter = (terme, categorie, langue, poids, origine = 'SKILL.md') => {
    if (!terme || terme.length < 2) return;
    marqueurs.push({ terme, categorie, langue, poids, origine, type: 'terme' });
  };

  // 1. Listes de mots « Évite : ... » et « En anglais : ... ».
  const m = corps.match(/Évite\s*:\s*([\s\S]*?)\.\s*En anglais\s*:\s*([\s\S]*?)\.(?:\s|$)/);
  if (m) {
    // Un terme suivi d'une précision entre parenthèses (« clé (adjectif) ») est ambigu : poids réduit.
    const mot = (t, langue) => /\(/.test(t) ? ajouter(t.replace(/\s*\(.*\)/, ''), 'vocabulaire', langue, 0.5) : ajouter(t, 'vocabulaire', langue, 1);
    listeVirgules(m[1]).forEach(t => mot(t, 'fr'));
    listeVirgules(m[2]).forEach(t => mot(t, 'en'));
  }

  // 2. Expressions entre guillemets, classées selon le paragraphe (Contenu., Langue., Forme., Sources.).
  for (const para of corps.split(/\n\s*\n/)) {
    const cat = (para.match(/^(Contenu|Langue|Forme|Sources|Faits|Travaux|Intégrité|Limites)\b/) || [])[1];
    if (!cat || cat === 'Intégrité' || cat === 'Limites' || cat === 'Travaux' || cat === 'Sources') continue;
    for (const g of para.matchAll(/«\s*([^«»]+?)\s*»/g)) {
      let t = g[1].replace(/\.\.\.|…/g, ' ').replace(/^[,.\s]+|[,.\s!?]+$/g, '').trim();
      const nbMots = t.split(/\s+/).length;
      if (/[\[\]]|XX|^Objet|\b[XY]\b/.test(t) || !/\p{L}{2}/u.test(t) || nbMots < 2 || nbMots > 8) continue;
      // « non seulement... mais aussi » et « ce n'est pas X, c'est Y » sont traités par des motifs.
      if (/^non seulement|^ce n'est pas/.test(t)) continue;
      const categorie = cat === 'Contenu' ? 'emphase' : cat === 'Forme' ? 'forme' : (/^(bien|certainement|j'espère|n'hésitez|souhaitez|dites|je peux|je ne peux)/i.test(t) ? 'chatbot' : 'formule');
      ajouter(t, categorie, 'fr', categorie === 'formule' ? 1 : 2);
    }
  }

  // 3. Résidus d'outils (« Supprime tout résidu d'outil : ... »).
  const r = corps.match(/résidu d'outil\s*:\s*([^.]*(?:\.[a-z]+[^.]*)*)\./);
  const residus = [];
  if (r) {
    for (const t of r[1].match(/[A-Za-z][\w]*(?:=[\w.]+)?/g) || []) {
      if (/[0-9_=]|[a-z][A-Z]/.test(t) && !/_$/.test(t) || /cite$/.test(t)) residus.push(t);
    }
  }
  residus.forEach(t => marqueurs.push({ terme: t, categorie: 'residu', langue: 'toutes', poids: 10, origine: 'SKILL.md', type: 'residu' }));

  // Date de prochaine révision du skill.
  let revision = null;
  const rv = corps.match(/Prochaine révision\s*:\s*(\p{L}+)\s+(\d{4})/u);
  if (rv) { const mo = MOIS[sansAccents(rv[1].toLowerCase())]; if (mo) revision = new Date(Number(rv[2]), mo - 1, 1); }

  return { marqueurs, revision };
}

// Motifs structurels décrits dans le SKILL.md (section Langue et Forme) et dans le guide Wikipédia.
export const MOTIFS = [
  { nom: 'non seulement... mais aussi', categorie: 'construction', poids: 2, re: /\bnon seulement\b[^.!?]{1,200}?\bmais (?:aussi|encore|également)\b/giu },
  { nom: "ce n'est pas X, c'est Y", categorie: 'construction', poids: 2, re: /\b(?:ce|il|cela) n['’]est pas (?:seulement |simplement |qu['’])?[^.!?]{1,120}?[,;:]\s*(?:c['’]est|mais)\b/giu },
  { nom: 'not just X, but Y', categorie: 'construction', poids: 2, re: /\bnot (?:just|only|merely)\b[^.!?]{1,150}?\bbut(?: also)?\b/giu },
  { nom: 'participe présent de commentaire en fin de phrase', categorie: 'construction', poids: 2, re: /,\s+(?:ainsi\s+|tout en\s+)?(?:soulignant|illustrant|témoignant|reflétant|mettant en (?:lumière|valeur|évidence)|renforçant|démontrant|contribuant|marquant|confirmant|consolidant|favorisant|highlighting|underscoring|emphasizing|reflecting|showcasing|ensuring|contributing|demonstrating)\b[^.!?]{0,160}[.!?]/giu },
  { nom: 'tiret long', categorie: 'ponctuation', poids: 1, re: /—/g },
  { nom: 'conclusion générique', categorie: 'formule', poids: 2, re: /(?:^|[.!?]\s+|\n)(?:en conclusion|en résumé|en somme|dans l['’]ensemble|in conclusion|in summary|overall),/giu },
  { nom: 'défis et perspectives', categorie: 'emphase', poids: 2, re: /\b(?:malgré (?:ces|ses|les) défis|despite (?:these|its) challenges)\b/giu },
  { nom: 'attribution vague', categorie: 'emphase', poids: 2, re: /\b(?:selon (?:les|certains|de nombreux) (?:experts|observateurs|spécialistes)|certains observateurs|experts (?:say|argue|believe)|some (?:critics|observers) (?:argue|say))\b/giu },
  { nom: 'gabarit non rempli', categorie: 'gabarit', poids: 5, re: /\[(?:nom|insérer|insere|ajouter|préciser|date|name|insert|add|your)[^\]\n]{0,60}\]|\b20\d\dXX-XX\b|\b20\d\d-XX-XX\b|\{\{\s*\w+\s*\}\}/giu },
  { nom: 'syntaxe Markdown', categorie: 'forme', poids: 3, re: /(?:^|\n)#{1,6}\s+\S|\*\*[^*\n]{2,80}\*\*/g },
  { nom: 'paramètre de suivi utm_', categorie: 'residu', poids: 10, re: /[?&]utm_[a-z]+=[^\s&)]*/gi },
  { nom: 'emoji', categorie: 'forme', poids: 2, re: /\p{Extended_Pictographic}/gu }
];

// Marqueurs validés après mise à jour (data/marqueurs-valides.json).
export function marqueursValides() {
  return lireJSON(FICHIER_VALIDES, []).map(v => ({ ...v, type: v.type || 'terme', poids: v.poids ?? 1 }));
}

let cache = null;
export function tousLesMarqueurs(forcer = false) {
  if (cache && !forcer) return cache;
  const { marqueurs, revision } = lireSkill();
  const vus = new Set();
  const liste = [];
  for (const mq of [...marqueurs, ...marqueursValides()]) {
    const cle = mq.type + '|' + sansAccents(mq.terme.toLowerCase());
    if (vus.has(cle)) continue;
    vus.add(cle);
    mq.re = mq.type === 'residu' ? new RegExp(echapperRegex(mq.terme), 'gi') : regexTerme(mq.terme, mq.langue);
    liste.push(mq);
  }
  cache = { termes: liste, motifs: MOTIFS, revisionSkill: revision };
  return cache;
}
