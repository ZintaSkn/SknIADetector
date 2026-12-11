// Repérage des marques d'écriture IA et indice par segment.
// L'indice combine la densité pondérée des marques et la régularité de longueur des phrases.
// Ce n'est pas une preuve : le SKILL.md (section Limites) rappelle que des humains écrivent aussi ainsi.
import path from 'node:path';
import { tousLesMarqueurs } from './marqueurs.js';
import { phrases, compterMots, paragraphes, sansAccents, dansZones, fusionnerZones } from './texte.js';
import { DATA, lireJSON, ecrireJSON, config } from './config.js';
import { statsPhrase, traitsFenetre, probabiliteIA } from './stylometrie.js';

// Modèle stylométrique appris sur des textes d'origine connue (evaluation/modele.js).
export function modeleIA() { return lireJSON(path.join(DATA, 'modele-ia.json'), null); }

const FICHIER_POIDS = path.join(DATA, 'poids-ia.json');
const POIDS_DEFAUT = { w0: -3, w1: 1.1, w2: 5, calibre: false };

export function poidsIA() { return { ...POIDS_DEFAUT, ...lireJSON(FICHIER_POIDS, {}) }; }

// Copie minuscule sans accents, de même longueur que l'original (positions conservées).
export function copieSansAccents(texte) {
  let res = '';
  for (const c of texte) {
    const s = sansAccents(c.toLowerCase());
    res += s.length === c.length ? s : c;
  }
  return res;
}

const MOTS_FR = new Set(['le', 'la', 'les', 'des', 'est', 'et', 'une', 'dans', 'du', 'que', 'qui', 'pour', 'sur', 'au', 'aux', 'ce', 'pas', 'sont']);
const MOTS_EN = new Set(['the', 'and', 'of', 'is', 'to', 'in', 'that', 'with', 'for', 'are', 'this', 'on', 'was', 'by', 'it', 'as']);

function langueDe(texte) {
  let fr = 0, en = 0;
  for (const m of texte.toLowerCase().match(/\p{L}+/gu) || []) { if (MOTS_FR.has(m)) fr++; if (MOTS_EN.has(m)) en++; }
  return en > fr * 1.3 ? 'en' : 'fr';
}

function titreEnTitleCase(ligne) {
  const t = ligne.trim();
  if (t.length > 120 || /[.!?;:,]$/.test(t)) return false;
  const ms = t.split(/\s+/).filter(m => m.length > 3);
  return ms.length >= 3 && ms.every(m => /^\p{Lu}/u.test(m)) && !/^[\p{Lu}\d\s\W]+$/u.test(t);
}

// Liste des marques trouvées : { debut, fin, nom, categorie, poids }.
export function detecterMarques(texte, zonesExclues = []) {
  const { termes, motifs } = tousLesMarqueurs();
  const copie = copieSansAccents(texte);
  const marques = [];
  // Expressions courantes et légitimes (« développement durable », « mots-clés ») : marques ignorées.
  const exceptions = [];
  for (const ex of config().ia?.exceptionsMarqueurs || []) {
    for (const m of copie.matchAll(new RegExp(`(?<![\\p{L}])${ex}(?![\\p{L}])`, 'giu'))) exceptions.push([m.index, m.index + m[0].length]);
  }
  const zonesEx = fusionnerZones(exceptions);
  const langues = paragraphes(texte).map(p => ({ ...p, langue: langueDe(p.texte) }));
  const langueA = pos => {
    let g = 0, d = langues.length - 1;
    while (g <= d) { const mi = (g + d) >> 1; if (pos < langues[mi].debut) d = mi - 1; else if (pos >= langues[mi].fin) g = mi + 1; else return langues[mi].langue; }
    return 'fr';
  };
  for (const mq of termes) {
    mq.re.lastIndex = 0;
    let m;
    while ((m = mq.re.exec(copie)) !== null) {
      if (mq.type !== 'residu') {
        if (mq.langue !== 'toutes' && mq.langue !== langueA(m.index)) continue;
        if (dansZones(m.index, zonesExclues) || dansZones(m.index, zonesEx)) continue;
      }
      marques.push({ debut: m.index, fin: m.index + m[0].length, nom: mq.terme, categorie: mq.categorie, poids: mq.poids, origine: mq.origine });
    }
  }
  for (const mo of motifs) {
    mo.re.lastIndex = 0;
    let m;
    while ((m = mo.re.exec(texte)) !== null) {
      if (mo.categorie !== 'residu' && dansZones(m.index, zonesExclues)) continue;
      const decal = m[0].length - m[0].trimStart().length;
      marques.push({ debut: m.index + decal, fin: m.index + m[0].length, nom: mo.nom, categorie: mo.categorie, poids: mo.poids, origine: 'motif' });
      if (m[0].length === 0) mo.re.lastIndex++;
    }
  }
  for (const p of paragraphes(texte)) {
    if (titreEnTitleCase(p.texte)) marques.push({ debut: p.debut, fin: p.fin, nom: 'titre en Title Case', categorie: 'forme', poids: 1, origine: 'motif' });
  }
  return marques.sort((a, b) => a.debut - b.debut);
}

function cvLongueurs(listePhrases) {
  const l = listePhrases.map(p => compterMots(p.texte)).filter(n => n >= 3);
  if (l.length < 3) return null;
  const moy = l.reduce((a, b) => a + b, 0) / l.length;
  const sd = Math.sqrt(l.reduce((a, b) => a + (b - moy) ** 2, 0) / l.length);
  return sd / moy;
}

export function caracteristiques(nbMots, listePhrases, marquesSegment) {
  const somme = marquesSegment.reduce((a, m) => a + m.poids, 0);
  const densite = nbMots ? (somme / nbMots) * 100 : 0;
  const cv = cvLongueurs(listePhrases);
  const regularite = Math.max(0, 0.6 - (cv ?? 0.6));
  return { densite, cv, regularite };
}

const sigmoide = x => 1 / (1 + Math.exp(-x));
export function scoreSegment(f, p = poidsIA()) { return sigmoide(p.w0 + p.w1 * f.densite + p.w2 * f.regularite); }

// Découpe en segments d'environ N mots, en respectant les phrases.
export function segmenter(texte, limite, taille) {
  const segs = [];
  let cour = null;
  for (const ph of phrases(texte.slice(0, limite))) {
    if (!cour) cour = { debut: ph.debut, fin: ph.fin, phrases: [], mots: 0 };
    cour.phrases.push(ph); cour.fin = ph.fin; cour.mots += compterMots(ph.texte);
    if (cour.mots >= taille) { segs.push(cour); cour = null; }
  }
  if (cour) {
    if (segs.length && cour.mots < taille / 3) { const d = segs[segs.length - 1]; d.phrases.push(...cour.phrases); d.fin = cour.fin; d.mots += cour.mots; }
    else segs.push(cour);
  }
  return segs;
}

export function analyserIA(texte, { finProse = texte.length, zonesCitations = [] } = {}) {
  const cfg = config();
  const taille = cfg.ia?.tailleSegment || 250;
  const modele = modeleIA();
  const seuil = modele ? modele.seuil : (cfg.seuils?.segmentIA ?? 0.5);
  const p = poidsIA();
  const marques = detecterMarques(texte, zonesCitations);
  const segments = segmenter(texte, finProse, taille);
  let i = 0, motsSignales = 0, motsTotal = 0, sommeScores = 0;
  for (const s of segments) {
    while (i < marques.length && marques[i].debut < s.debut) i++;
    let j = i; const ms = [];
    while (j < marques.length && marques[j].debut < s.fin) ms.push(marques[j++]);
    const f = caracteristiques(s.mots, s.phrases, ms);
    s.score = modele ? probabiliteIA(modele, traitsFenetre(s.phrases.map(x => statsPhrase(x.texte))), f.densite) : scoreSegment(f, p);
    Object.assign(s, f, { marques: ms });
    if (ms.some(m => m.categorie === 'residu')) s.score = Math.max(s.score, 0.99);
    delete s.phrases;
    motsTotal += s.mots; sommeScores += s.score * s.mots;
    if (s.score >= seuil) motsSignales += s.mots;
  }
  // Taux au niveau de la phrase : fenêtre d'environ `taille` mots centrée sur chaque phrase.
  // Une phrase compte si l'indice de sa fenêtre dépasse le seuil et qu'elle ou une voisine porte une marque,
  // ce qui évite d'attribuer à un passage humain l'indice d'un passage voisin.
  const ph = phrases(texte.slice(0, finProse)).map(x => ({ ...x, mots: compterMots(x.texte), poids: 0, n: 0, stats: modele ? statsPhrase(x.texte) : null }));
  let k = 0;
  for (const m of marques) {
    while (k < ph.length && ph[k].fin <= m.debut) k++;
    if (k < ph.length && m.debut >= ph[k].debut) { ph[k].poids += m.poids; ph[k].n++; if (m.categorie === 'residu') ph[k].residu = true; }
  }
  motsSignales = 0; motsTotal = 0;
  for (let a = 0; a < ph.length; a++) {
    let g = a, d = a, n = ph[a].mots;
    while (n < taille && (g > 0 || d < ph.length - 1)) {
      if (g > 0) n += ph[--g].mots;
      if (n < taille && d < ph.length - 1) n += ph[++d].mots;
    }
    const fen = ph.slice(g, d + 1);
    const f = caracteristiques(n, fen, []);
    f.densite = n ? (100 * fen.reduce((s, x) => s + x.poids, 0)) / n : 0;
    // Deux critères : le modèle stylométrique appris (la fenêtre seule décide), ou une forte densité
    // de marques du SKILL.md avec une marque dans la phrase ou chez ses deux voisines.
    const scoreMarques = scoreSegment(f, p);
    const voisinMarque = ph[a].n > 0 || (ph[a - 1]?.n > 0 && ph[a + 1]?.n > 0);
    const parModele = modele ? probabiliteIA(modele, traitsFenetre(fen.map(x => x.stats)), f.densite) >= seuil : false;
    const parMarques = voisinMarque && scoreMarques >= (modele ? (cfg.seuils?.marquesFortes ?? 0.8) : seuil);
    motsTotal += ph[a].mots;
    if (ph[a].residu || parModele || parMarques) { motsSignales += ph[a].mots; ph[a].signalee = true; }
  }
  const phrasesSignalees = ph.filter(x => x.signalee).map(x => [x.debut, x.fin]);

  const parCategorie = {}, parTerme = {};
  for (const m of marques) {
    parCategorie[m.categorie] = (parCategorie[m.categorie] || 0) + 1;
    parTerme[m.nom] = (parTerme[m.nom] || 0) + 1;
  }
  return {
    tauxIA: motsTotal ? (100 * motsSignales) / motsTotal : 0,
    indiceMoyen: motsTotal ? sommeScores / motsTotal : 0,
    motsAnalyses: motsTotal,
    densiteGlobale: motsTotal ? (100 * marques.reduce((a, m) => a + m.poids, 0)) / motsTotal : 0,
    marques,
    segments,
    phrasesSignalees,
    parCategorie,
    termesFrequents: Object.entries(parTerme).sort((a, b) => b[1] - a[1]).slice(0, 20),
    residus: marques.filter(m => m.categorie === 'residu').length,
    calibre: !!p.calibre, modele: modele ? { auc: modele.metriques.aucValidationCroisee, fauxPositifs: modele.metriques.fauxPositifs, detection: modele.metriques.detection, corpus: modele.metriques.corpus, date: modele.metriques.date } : null,
    seuil
  };
}

// ---------- Calibration sur des textes dont l'origine est connue ----------
function auc(scores, labels) {
  const paires = scores.map((s, i) => [s, labels[i]]).sort((a, b) => a[0] - b[0]);
  let rang = 0, sommeRangsPos = 0, nPos = 0;
  for (let i = 0; i < paires.length; i++) { rang = i + 1; if (paires[i][1]) { sommeRangsPos += rang; nPos++; } }
  const nNeg = paires.length - nPos;
  return nPos && nNeg ? (sommeRangsPos - (nPos * (nPos + 1)) / 2) / (nPos * nNeg) : NaN;
}

export function calibrer(textesHumains, textesIA) {
  const taille = config().ia?.tailleSegment || 250;
  const ex = [];
  for (const [liste, y] of [[textesHumains, 0], [textesIA, 1]]) {
    for (const t of liste) {
      const marques = detecterMarques(t);
      for (const s of segmenter(t, t.length, taille)) {
        const ms = marques.filter(m => m.debut >= s.debut && m.debut < s.fin);
        const f = caracteristiques(s.mots, s.phrases, ms);
        ex.push({ x: [1, f.densite, f.regularite], y });
      }
    }
  }
  if (ex.filter(e => e.y).length < 10 || ex.filter(e => !e.y).length < 10) throw new Error('Il faut au moins 10 segments de chaque classe (environ 2 500 mots par dossier).');
  // Mélange déterministe puis partage 80 / 20.
  let graine = 42; const alea = () => ((graine = (graine * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = ex.length - 1; i > 0; i--) { const j = Math.floor(alea() * (i + 1)); [ex[i], ex[j]] = [ex[j], ex[i]]; }
  const coupe = Math.floor(ex.length * 0.8);
  const app = ex.slice(0, coupe), test = ex.slice(coupe);
  let w = [0, 0, 0];
  for (let it = 0; it < 4000; it++) {
    const g = [0, 0, 0];
    for (const e of app) { const p = sigmoide(w[0] * e.x[0] + w[1] * e.x[1] + w[2] * e.x[2]); for (let k = 0; k < 3; k++) g[k] += (p - e.y) * e.x[k]; }
    for (let k = 0; k < 3; k++) w[k] -= (0.5 * g[k]) / app.length + 0.001 * (k ? w[k] : 0);
  }
  const predire = e => sigmoide(w[0] + w[1] * e.x[1] + w[2] * e.x[2]);
  const sTest = test.map(predire), yTest = test.map(e => e.y);
  const exactitude = sTest.filter((s, i) => (s >= 0.5) === !!yTest[i]).length / test.length;
  const vp = sTest.filter((s, i) => s >= 0.5 && yTest[i]).length;
  const fp = sTest.filter((s, i) => s >= 0.5 && !yTest[i]).length;
  const nNeg = yTest.filter(y => !y).length;
  const res = {
    w0: w[0], w1: w[1], w2: w[2], calibre: true, date: new Date().toISOString(),
    segmentsApprentissage: app.length, segmentsTest: test.length,
    aucTest: auc(sTest, yTest), exactitudeTest: exactitude,
    tauxFauxPositifsTest: nNeg ? fp / nNeg : null, precisionTest: vp + fp ? vp / (vp + fp) : null
  };
  ecrireJSON(FICHIER_POIDS, res);
  return res;
}
