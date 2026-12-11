// Apprend le modèle stylométrique (régression logistique régularisée) et l'évalue par validation
// croisée stratifiée à 5 plis, répétée 10 fois. Le seuil retenu limite les faux positifs à 5 %
// sur les textes humains jamais vus pendant l'apprentissage.
// node evaluation/modele.js  ->  data/modele-ia.json et evaluation/resultats-modele.json
import fs from 'node:fs';
import { chemin, DATA } from '../src/config.js';
import { NOMS_TRAITS } from '../src/stylometrie.js';
import { apprendre, vecteur } from './apprentissage.js';

const lire = f => JSON.parse(fs.readFileSync(chemin('evaluation', 'donnees', f), 'utf8'));
const NOMS = [...NOMS_TRAITS, 'densiteMarques'];
const X = [], y = [];
for (const x of lire('humains.json')) { X.push(vecteur(x.texte)); y.push(0); }
for (const f of ['ia-a.json', 'ia-b.json']) for (const x of lire(f)) { X.push(vecteur(x.texte)); y.push(1); }

const predire = (m, x) => 1 / (1 + Math.exp(-(m.biais + x.reduce((a, v, j) => a + ((v - m.moyennes[j]) / m.ecarts[j]) * m.poids[j], 0))));
const auc = (p, n) => { let s = 0; for (const a of p) for (const b of n) s += a > b ? 1 : a === b ? 0.5 : 0; return s / (p.length * n.length); };

let graine = 7; const alea = () => ((graine = (graine * 1103515245 + 12345) % 2147483648) / 2147483648);
const aucs = [], scoresH = [], scoresA = [];
for (let rep = 0; rep < 10; rep++) {
  const pli = y.map(() => 0);
  for (const c of [0, 1]) { const idx = y.map((v, i) => [v, i]).filter(([v]) => v === c).map(([, i]) => i).sort(() => alea() - 0.5); idx.forEach((i, k) => pli[i] = k % 5); }
  const sH = [], sA = [];
  for (let k = 0; k < 5; k++) {
    const tr = X.map((_, i) => i).filter(i => pli[i] !== k), te = X.map((_, i) => i).filter(i => pli[i] === k);
    const m = apprendre(tr.map(i => X[i]), tr.map(i => y[i]));
    for (const i of te) (y[i] ? sA : sH).push(predire(m, X[i]));
  }
  aucs.push(auc(sA, sH)); scoresH.push(...sH); scoresA.push(...sA);
}
// Seuil : 95e centile des scores humains hors apprentissage (5 % de faux positifs au plus).
const tri = scoresH.slice().sort((a, b) => a - b);
const seuil = tri[Math.floor(0.95 * tri.length)];
const seuil1 = tri[Math.floor(0.99 * tri.length)];
const metriques = {
  textes: { humains: y.filter(v => !v).length, ia: y.filter(Boolean).length },
  aucValidationCroisee: aucs.reduce((a, x) => a + x, 0) / aucs.length,
  aucMin: Math.min(...aucs), aucMax: Math.max(...aucs),
  seuil, fauxPositifs: scoresH.filter(s => s >= seuil).length / scoresH.length, detection: scoresA.filter(s => s >= seuil).length / scoresA.length,
  seuilStrict: seuil1, fauxPositifsStrict: scoresH.filter(s => s >= seuil1).length / scoresH.length, detectionStrict: scoresA.filter(s => s >= seuil1).length / scoresA.length,
  date: new Date().toISOString().slice(0, 10),
  corpus: 'Résumés HAL en français 2005-2019 (humains) ; résumés rédigés par deux modèles Claude à partir des mêmes titres (IA)'
};
const final = { noms: NOMS, ...apprendre(X, y), seuil, metriques };
fs.writeFileSync(`${DATA}/modele-ia.json`, JSON.stringify(final, null, 1));
fs.writeFileSync(chemin('evaluation', 'resultats-modele.json'), JSON.stringify(metriques, null, 1));
console.log(JSON.stringify(metriques, null, 1));
console.log('Poids :', NOMS.map((n, j) => `${n} ${final.poids[j].toFixed(2)}`).join(', '));
