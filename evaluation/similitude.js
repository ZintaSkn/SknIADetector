// Banc d'essai de la similitude : documents fabriqués à partir de vrais résumés HAL,
// avec une part de copie connue, mot par mot. Mesure précision, rappel, erreur sur le taux
// et justesse du verdict au seuil de 20 % du CAMES.
// node evaluation/similitude.js  ->  evaluation/resultats-similitude.json
import fs from 'node:fs';
import { chemin, config } from '../src/config.js';
import { comparer, empreintesTexte, empreintesReformulation } from '../src/similarite.js';
import { mots } from '../src/texte.js';

// Doublons réels de HAL (mêmes auteurs) retirés : ils fausseraient la vérité terrain.
const DOUBLONS = new Set(['hal:1005366', 'hal:1001775']);
const humains = JSON.parse(fs.readFileSync(chemin('evaluation', 'donnees', 'humains.json'), 'utf8')).filter(x => !DOUBLONS.has(x.id));
// Générateur pseudo-aléatoire reproductible.
let graine = 42; const alea = () => ((graine = (graine * 1103515245 + 12345) % 2147483648) / 2147483648);
const melanger = l => l.map(x => [alea(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

const tous = melanger(humains);
const sources = tous.slice(0, 80), originaux = tous.slice(80);
const cfg = config().similarite;
const index = { documents: Object.fromEntries(sources.map(s => [s.id, { empreintes: [...empreintesTexte(s.texte, cfg)], empreintesR: [...empreintesReformulation(s.texte, cfg, 1)] }])) };

// Transformations appliquées au passage copié.
const LEGERE = [[/\bles\b/g, 'ces'], [/\bdes\b/g, 'de ces'], [/\bet\b/g, 'ainsi que'], [/\bun\b/g, 'le'], [/\bune\b/g, 'la'], [/,/g, ''], [/\bsont\b/g, 'apparaissent'], [/\best\b/g, 'reste']];
const legere = t => { let s = t; for (const [a, b] of LEGERE) s = s.replace(a, b); return s.replace(/(\S+ \S+ \S+ \S+ \S+ \S+ \S+ \S+ \S+ \S+)/g, '$1 notamment'); };
const SYN = { 'étude': 'recherche', 'analyse': 'examen', 'résultats': 'conclusions', 'permet': 'autorise', 'montre': 'indique', 'méthode': 'démarche', 'travail': 'ouvrage', 'données': 'informations', 'effet': 'impact', 'développement': 'essor', 'importante': 'notable', 'nombreux': 'multiples', 'objectif': 'but', 'question': 'problème', 'article': 'texte', 'approche': 'perspective' };
const profonde = t => { const ms = t.split(' '); for (let i = 0; i < ms.length; i++) { const k = ms[i].toLowerCase(); if (SYN[k]) ms[i] = SYN[k]; else if (i % 3 === 0 && ms[i].length > 5) ms[i] = ms[i].slice(0, -1) + 'e'; } return [...ms.slice(ms.length / 2), ...ms.slice(0, ms.length / 2)].join(' '); };
const MODES = { exacte: t => t, legere, profonde };

const TAUX = [0, 5, 10, 15, 20, 25, 35];
const resultats = [];
for (const mode of Object.keys(MODES)) for (const cible of TAUX) for (let rep = 0; rep < 4; rep++) {
  // Corps original d'environ 1 200 mots.
  const base = melanger(originaux).slice(0, 6).map(x => x.texte);
  const nbBase = base.join(' ').split(' ').length;
  const motsCopie = Math.round(nbBase * cible / (100 - cible));
  // Passages copiés : phrases de sources, par blocs de 25 à 60 mots.
  const morceaux = [];
  let restant = motsCopie;
  while (restant > 0) {
    const s = sources[Math.floor(alea() * sources.length)].texte.split(' ');
    const n = Math.min(restant, 25 + Math.floor(alea() * 36), s.length);
    const d = Math.floor(alea() * (s.length - n));
    morceaux.push(s.slice(d, d + n).join(' '));
    restant -= n;
  }
  // Insertion entre les paragraphes, avec marquage des positions copiées.
  const paras = base.map(t => ({ t, copie: false }));
  for (const m of morceaux) paras.splice(Math.floor(alea() * (paras.length + 1)), 0, { t: MODES[mode](m), copie: true });
  let texte = '', zones = [];
  for (const p of paras) { const d = texte.length; texte += p.t + '\n\n'; if (p.copie) zones.push([d, d + p.t.length]); }
  const ms = mots(texte);
  const vrai = ms.map(m => zones.some(([a, b]) => m.debut >= a && m.fin <= b));
  const r = comparer(texte, [], index, {});
  const detecte = ms.map(m => r.passages.some(p => m.debut >= p.debut && m.fin <= p.fin));
  let vp = 0, fp = 0, fn = 0;
  for (let i = 0; i < ms.length; i++) { if (detecte[i] && vrai[i]) vp++; else if (detecte[i]) fp++; else if (vrai[i]) fn++; }
  const tauxReel = 100 * vrai.filter(Boolean).length / ms.length;
  resultats.push({ mode, cible, tauxReel, tauxMesure: r.tauxSimilarite, vp, fp, fn, mots: ms.length });
}

const synth = {};
for (const mode of Object.keys(MODES)) {
  const l = resultats.filter(x => x.mode === mode);
  const vp = l.reduce((a, x) => a + x.vp, 0), fp = l.reduce((a, x) => a + x.fp, 0), fn = l.reduce((a, x) => a + x.fn, 0);
  const verdictOk = l.filter(x => (x.tauxReel >= 20) === (x.tauxMesure >= 20)).length;
  synth[mode] = {
    documents: l.length,
    precision: vp / Math.max(1, vp + fp), rappel: vp / Math.max(1, vp + fn),
    erreurMoyenneTaux: l.reduce((a, x) => a + Math.abs(x.tauxMesure - x.tauxReel), 0) / l.length,
    sousEstimationMoyenne: l.reduce((a, x) => a + (x.tauxReel - x.tauxMesure), 0) / l.length,
    verdictCAMESJuste: `${verdictOk}/${l.length}`,
    fauxPositifsSurOriginaux: l.filter(x => x.cible === 0 && x.tauxMesure > 0).length + '/' + l.filter(x => x.cible === 0).length
  };
}
fs.writeFileSync(chemin('evaluation', 'resultats-similitude.json'), JSON.stringify({ synth, resultats }, null, 1));
console.table(Object.fromEntries(Object.entries(synth).map(([k, v]) => [k, { ...v, precision: v.precision.toFixed(3), rappel: v.rappel.toFixed(3), erreurMoyenneTaux: v.erreurMoyenneTaux.toFixed(2), sousEstimationMoyenne: v.sousEstimationMoyenne.toFixed(2) }])));
