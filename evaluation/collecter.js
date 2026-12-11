// Collecte de résumés humains en français sur HAL, publiés avant 2020 (avant les grands modèles de langage).
// node evaluation/collecter.js  ->  evaluation/donnees/humains.json
import fs from 'node:fs';
import { chemin, config } from '../src/config.js';

const DISCIPLINES = ['shs.socio', 'shs.eco', 'shs.geo', 'shs.edu', 'shs.hist', 'shs.droit', 'sdv.mhep', 'sdv.sa', 'sde', 'info', 'shs.anthro-se', 'shs.gestion'];
const ua = config().web.userAgent;
const res = [];
for (const d of DISCIPLINES) {
  const url = `https://api.archives-ouvertes.fr/search/?q=*:*&fq=language_s:fr&fq=domain_s:(%220.${d}%22 OR %221.${d}%22)&fq=producedDateY_i:[2005 TO 2019]&fq=docType_s:(ART OR THESE OR COMM)&fl=docid,title_s,fr_abstract_s,producedDateY_i&rows=40&sort=docid asc&wt=json`;
  const r = await (await fetch(url, { headers: { 'User-Agent': ua } })).json();
  let n = 0;
  for (const doc of r.response?.docs || []) {
    const t = (doc.fr_abstract_s || [])[0];
    if (!t) continue;
    const mots = t.split(/\s+/).length;
    if (mots < 120 || mots > 450) continue;
    res.push({ id: 'hal:' + doc.docid, discipline: d, annee: doc.producedDateY_i, titre: (doc.title_s || [''])[0], texte: t.replace(/\s+/g, ' ').trim() });
    if (++n >= 20) break;
  }
  console.log(d, n);
}
fs.mkdirSync(chemin('evaluation', 'donnees'), { recursive: true });
fs.writeFileSync(chemin('evaluation', 'donnees', 'humains.json'), JSON.stringify(res, null, 1));
console.log('Total', res.length);
