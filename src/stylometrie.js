// Indices stylométriques indépendants de la liste de marques : régularité des phrases,
// densité de détails concrets (chiffres, sigles, parenthèses), diversité du vocabulaire, ponctuation.
import { phrases, mots } from './texte.js';

const PREMIERE_PERSONNE = /^(nous|notre|nos|on|je|j|we|our|i)$/;

export const NOMS_TRAITS = ['cvPhrases', 'longueurPhrase', 'chiffres', 'sigles', 'parentheses', 'virgulesParPhrase', 'diversite', 'longueurMot', 'premierePersonne', 'pointVirgule'];

// Comptes additifs d'une phrase, pour agréger rapidement des fenêtres de phrases.
export function statsPhrase(texte) {
  const ms = mots(texte);
  return {
    mots: ms.length,
    chiffres: ms.filter(m => /\d/.test(m.brut)).length,
    sigles: ms.filter(m => /^[A-Z]{2,}[a-z]?$/.test(m.brut)).length,
    parentheses: (texte.match(/\(/g) || []).length,
    virgules: (texte.match(/,/g) || []).length,
    lettres: ms.reduce((a, m) => a + m.brut.length, 0),
    premiere: ms.filter(m => PREMIERE_PERSONNE.test(m.norm)).length,
    pv: (texte.match(/[;:]/g) || []).length,
    normes: ms.map(m => m.norm)
  };
}

// Traits d'une fenêtre de phrases (mêmes définitions que traits()).
export function traitsFenetre(stats) {
  const somme = c => stats.reduce((a, s) => a + s[c], 0);
  const n = Math.max(1, somme('mots'));
  const longueurs = stats.map(s => s.mots).filter(x => x > 0);
  const moy = longueurs.reduce((a, x) => a + x, 0) / Math.max(1, longueurs.length);
  const et = Math.sqrt(longueurs.reduce((a, x) => a + (x - moy) ** 2, 0) / Math.max(1, longueurs.length));
  const normes = stats.flatMap(s => s.normes);
  let div = 0, fen = 0;
  for (let i = 0; i + 100 <= normes.length; i += 100) { div += new Set(normes.slice(i, i + 100)).size / 100; fen++; }
  return {
    cvPhrases: longueurs.length > 1 ? et / moy : 0, longueurPhrase: moy,
    chiffres: 100 * somme('chiffres') / n, sigles: 100 * somme('sigles') / n, parentheses: 100 * somme('parentheses') / n,
    virgulesParPhrase: somme('virgules') / Math.max(1, stats.length),
    diversite: fen ? div / fen : new Set(normes).size / n,
    longueurMot: somme('lettres') / n, premierePersonne: 100 * somme('premiere') / n, pointVirgule: 100 * somme('pv') / n
  };
}

// Probabilité « IA » donnée par le modèle appris (data/modele-ia.json), ou null sans modèle.
export function probabiliteIA(modele, t, densiteMarques) {
  if (!modele) return null;
  const x = [...NOMS_TRAITS.map(k => t[k]), densiteMarques];
  const z = modele.biais + x.reduce((a, v, j) => a + ((v - modele.moyennes[j]) / modele.ecarts[j]) * modele.poids[j], 0);
  return 1 / (1 + Math.exp(-z));
}

export function traits(texte) {
  const ph = phrases(texte).map(p => p.texte).filter(p => /\p{L}/u.test(p));
  const ms = mots(texte);
  const n = Math.max(1, ms.length);
  const longueurs = ph.map(p => (p.match(/[\p{L}\p{N}]+/gu) || []).length).filter(x => x > 0);
  const moy = longueurs.reduce((a, x) => a + x, 0) / Math.max(1, longueurs.length);
  const et = Math.sqrt(longueurs.reduce((a, x) => a + (x - moy) ** 2, 0) / Math.max(1, longueurs.length));
  // Diversité : proportion de mots distincts sur des fenêtres de 100 mots (insensible à la longueur).
  let div = 0, fen = 0;
  for (let i = 0; i + 100 <= ms.length; i += 100) { div += new Set(ms.slice(i, i + 100).map(m => m.norm)).size / 100; fen++; }
  return {
    cvPhrases: longueurs.length > 1 ? et / moy : 0,
    longueurPhrase: moy,
    chiffres: 100 * ms.filter(m => /\d/.test(m.brut)).length / n,
    sigles: 100 * ms.filter(m => /^[A-Z]{2,}[a-z]?$/.test(m.brut)).length / n,
    parentheses: 100 * (texte.match(/\(/g) || []).length / n,
    virgulesParPhrase: (texte.match(/,/g) || []).length / Math.max(1, ph.length),
    diversite: fen ? div / fen : new Set(ms.map(m => m.norm)).size / n,
    longueurMot: ms.reduce((a, m) => a + m.brut.length, 0) / n,
    premierePersonne: 100 * ms.filter(m => PREMIERE_PERSONNE.test(m.norm)).length / n,
    pointVirgule: 100 * (texte.match(/[;:]/g) || []).length / n
  };
}
