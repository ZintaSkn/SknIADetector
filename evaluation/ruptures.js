// Banc d'essai des ruptures de style : documents de 6 chapitres faits de résumés humains HAL
// (sciences humaines et sociales), dont un chapitre sur deux documents est remplacé par des résumés rédigés par IA.
// Le modèle stylométrique est réappris à chaque pli SANS les textes qui servent à fabriquer les documents
// de test (validation croisée à 2 plis) : les chiffres portent sur des textes jamais vus.
// Mesures : part des chapitres humains signalés (fausses alertes) et part des chapitres IA signalés.
// node evaluation/ruptures.js  ->  evaluation/resultats-ruptures.json
import fs from 'node:fs';
import { chemin } from '../src/config.js';
import { rupturesStyle } from '../src/ruptures.js';
import { apprendre, vecteur } from './apprentissage.js';

const lire = f => JSON.parse(fs.readFileSync(chemin('evaluation', 'donnees', f), 'utf8'));
const humains = lire('humains.json');
const ia = [...lire('ia-a.json'), ...lire('ia-b.json')];
const PAR_CHAP = 5, CHAPS = 6, DOCS_PAR_PLI = 100;

let graine = 42;
const alea = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
const melanger = l => { const c = [...l]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(alea() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return c; };

// Deux plis : chaque texte appartient à un seul pli.
const pliH = new Map(melanger(humains).map((x, i) => [x, i % 2]));
const pliA = new Map(melanger(ia).map((x, i) => [x, i % 2]));
const mesures = [];
let rates = 0;
for (const pli of [0, 1]) {
  const tr = [...humains.filter(x => pliH.get(x) !== pli).map(x => [x.texte, 0]), ...ia.filter(x => pliA.get(x) !== pli).map(x => [x.texte, 1])];
  const modele = apprendre(tr.map(([t]) => vecteur(t)), tr.map(([, c]) => c));
  const H = humains.filter(x => pliH.get(x) === pli && x.discipline.startsWith('shs'));
  const A = ia.filter(x => pliA.get(x) === pli);
  for (let d = 0; d < DOCS_PAR_PLI; d++) {
    const h = melanger(H);
    const chapitres = Array.from({ length: CHAPS }, (_, c) => ({ ia: false, textes: h.slice(c * PAR_CHAP, (c + 1) * PAR_CHAP) }));
    if (d % 2) chapitres[1 + Math.floor(alea() * (CHAPS - 1))] = { ia: true, textes: melanger(A).slice(0, PAR_CHAP) };
    const texte = chapitres.map((c, i) => `Chapitre ${i + 1}\n` + c.textes.map(x => x.texte).join('\n')).join('\n');
    const r = rupturesStyle(texte, texte.length, { modele });
    if (!r.applicable || r.parties.length !== CHAPS) { rates++; continue; }
    r.parties.forEach((p, i) => mesures.push({ ia: chapitres[i].ia, rupture: p.rupture, style: p.ruptureStyle, parIA: p.ruptureIA, distance: p.distance }));
  }
}
const H = mesures.filter(x => !x.ia), A = mesures.filter(x => x.ia);
const part = (l, c) => l.filter(x => x[c]).length / l.length;
const res = {
  documents: 2 * DOCS_PAR_PLI, chapitresParDocument: CHAPS, resumesParChapitre: PAR_CHAP, decoupageRate: rates,
  chapitresHumains: H.length, chapitresIA: A.length,
  fausseAlerteParChapitreHumain: part(H, 'rupture'), detectionChapitreIA: part(A, 'rupture'),
  detail: { indiceIA: { fausseAlerte: part(H, 'parIA'), detection: part(A, 'parIA') }, style: { fausseAlerte: part(H, 'style'), detection: part(A, 'style') } },
  date: new Date().toISOString().slice(0, 10)
};
fs.writeFileSync(chemin('evaluation', 'resultats-ruptures.json'), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
