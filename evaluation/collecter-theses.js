// Collecte de résumés de thèses françaises ayant une version française ET anglaise (theses.fr),
// sur des sujets proches les uns des autres, pour mesurer la détection des traductions.
// node evaluation/collecter-theses.js  ->  evaluation/donnees/theses-bilingues.json
import fs from 'node:fs';
import { chemin, pause } from '../src/config.js';

const UA = { 'User-Agent': 'SknIADetector/1.3 (outil local, banc d\'essai)' };
const SUJETS = ['Burkina Faso', 'Sénégal', 'Côte d\'Ivoire', 'Cameroun', 'Bénin', 'Mali', 'paludisme', 'agriculture familiale', 'décentralisation', 'éducation de base'];
const res = new Map();
for (const s of SUJETS) {
  const d = await (await fetch(`https://theses.fr/api/v1/theses/recherche/?q=${encodeURIComponent('"' + s + '"')}&nombre=25&debut=0`, { headers: UA })).json();
  for (const t of d.theses || []) {
    if (res.has(t.id) || t.status !== 'soutenue') continue;
    try {
      const f = await (await fetch(`https://theses.fr/api/v1/theses/these/${t.id}`, { headers: UA })).json();
      const fr = f.resumes?.fr, en = f.resumes?.en;
      if (fr && en && fr.length > 600 && en.length > 600) res.set(t.id, { id: t.id, sujet: s, titre: t.titrePrincipal, fr, en });
    } catch { /* notice illisible : ignorée */ }
    await pause(150);
  }
  console.log(s, res.size);
}
fs.writeFileSync(chemin('evaluation', 'donnees', 'theses-bilingues.json'), JSON.stringify([...res.values()], null, 1));
console.log(`${res.size} thèses bilingues`);
