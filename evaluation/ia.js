// Banc d'essai des marques d'écriture IA : résumés humains HAL (2005-2019) contre résumés
// rédigés par deux modèles de langage à partir des mêmes titres.
// Mesures par texte : AUC, faux positifs (textes humains signalés), détection (textes IA signalés).
// node evaluation/ia.js  ->  evaluation/resultats-ia.json
import fs from 'node:fs';
import { chemin } from '../src/config.js';
import { analyserIA, detecterMarques } from '../src/marquesIA.js';

const lire = f => fs.existsSync(chemin('evaluation', 'donnees', f)) ? JSON.parse(fs.readFileSync(chemin('evaluation', 'donnees', f), 'utf8')) : [];
const humains = lire('humains.json');
const ia = [...lire('ia-a.json').map(x => ({ ...x, modele: 'A' })), ...lire('ia-b.json').map(x => ({ ...x, modele: 'B' }))];

function mesurer(t) {
  const r = analyserIA(t);
  const nbMots = t.split(/\s+/).length;
  const marques = detecterMarques(t);
  return { taux: r.tauxIA, indice: r.indiceMoyen, densite: r.densiteGlobale, marques: marques.length, parMilleMots: 1000 * marques.length / nbMots, termes: marques.map(m => m.nom) };
}
const H = humains.map(x => mesurer(x.texte)), A = ia.map(x => ({ ...mesurer(x.texte), modele: x.modele }));

// AUC : probabilité qu'un texte IA ait un score plus élevé qu'un texte humain.
function auc(pos, neg) {
  let s = 0;
  for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0;
  return s / (pos.length * neg.length);
}
const res = { effectifs: { humains: H.length, ia: A.length } };
for (const cle of ['taux', 'indice', 'densite']) res['auc_' + cle] = auc(A.map(x => x[cle]), H.map(x => x[cle]));
for (const s of [10, 20, 30, 50]) {
  res[`seuilTaux${s}`] = {
    fauxPositifsHumains: H.filter(x => x.taux >= s).length / H.length,
    detectionIA: A.filter(x => x.taux >= s).length / A.length,
    detectionModeleA: A.filter(x => x.modele === 'A' && x.taux >= s).length / Math.max(1, A.filter(x => x.modele === 'A').length),
    detectionModeleB: A.filter(x => x.modele === 'B' && x.taux >= s).length / Math.max(1, A.filter(x => x.modele === 'B').length)
  };
}
const moy = (l, c) => l.reduce((a, x) => a + x[c], 0) / Math.max(1, l.length);
res.moyennes = { humains: { taux: moy(H, 'taux'), marquesPourMilleMots: moy(H, 'parMilleMots') }, ia: { taux: moy(A, 'taux'), marquesPourMilleMots: moy(A, 'parMilleMots') } };
// Termes qui déclenchent le plus souvent sur des textes humains (fausses alertes à surveiller).
const compte = l => { const c = {}; for (const x of l) for (const t of new Set(x.termes)) c[t] = (c[t] || 0) + 1; return c; };
const cH = compte(H), cA = compte(A);
res.termesSurHumains = Object.entries(cH).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([t, n]) => ({ terme: t, textesHumains: n, textesIA: cA[t] || 0 }));
res.termesDiscriminants = Object.entries(cA).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([t, n]) => ({ terme: t, textesIA: n, textesHumains: cH[t] || 0 }));
fs.writeFileSync(chemin('evaluation', 'resultats-ia.json'), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
