// AUC de chaque trait stylométrique, seul (> 0,5 : plus élevé chez l'IA ; < 0,5 : plus élevé chez l'humain).
import fs from 'node:fs';
import { chemin } from '../src/config.js';
import { traits, NOMS_TRAITS } from '../src/stylometrie.js';
const lire = f => fs.existsSync(chemin('evaluation', 'donnees', f)) ? JSON.parse(fs.readFileSync(chemin('evaluation', 'donnees', f), 'utf8')) : [];
const H = lire('humains.json').map(x => traits(x.texte)), A = [...lire('ia-a.json'), ...lire('ia-b.json')].map(x => traits(x.texte));
const auc = (p, n) => { let s = 0; for (const a of p) for (const b of n) s += a > b ? 1 : a === b ? 0.5 : 0; return s / (p.length * n.length); };
const moy = (l, c) => (l.reduce((a, x) => a + x[c], 0) / l.length).toFixed(2);
console.log(`humains ${H.length}, IA ${A.length}`);
for (const t of NOMS_TRAITS) console.log(t.padEnd(18), 'AUC', auc(A.map(x => x[t]), H.map(x => x[t])).toFixed(3), ' moy. humains', moy(H, t), ' IA', moy(A, t));
