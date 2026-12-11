// Essai réel (facturé) de la réécriture assistée sur un seul passage court.
// node test/essai-reecriture.js
import fs from 'node:fs';
import path from 'node:path';
import { chemin } from '../src/config.js';
import { analyserDocument } from '../src/analyse.js';
import { passagesAReecrire, reecrireAvecClaude } from '../src/reecriture.js';
import { ecrireReecriture } from '../src/sorties.js';

const TMP = chemin('test', 'tmp');
fs.mkdirSync(TMP, { recursive: true });
const f = path.join(TMP, 'passage.txt');
fs.writeFileSync(f, "Nous avons interrogé 42 vendeuses du marché de Rood Woko entre mars et mai 2024.\n\nDans un paysage en constante évolution, le commerce urbain joue un rôle crucial et témoigne de la résilience des populations, soulignant ainsi leur capacité d'adaptation. De plus, il est important de noter que ces transformations mettent en lumière une véritable mutation des pratiques, une mutation indéniable. En conclusion, malgré ces défis, le marché continue de jouer un rôle essentiel et primordial dans la vie de la cité.", 'utf8');

const r = await analyserDocument(f, { web: false });
const el = passagesAReecrire(r.texte, r.ia, r.plan, r.similarite).slice(0, 1);
console.log(`Passages à réécrire : ${el.length}`);
const t0 = Date.now();
const res = await reecrireAvecClaude(r.texte, el, { autorisation: true, journal: console.log });
res.forEach(x => { if (x) x.modele = 'claude-opus-5-5'; });
console.log(`Durée : ${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (const x of res) {
  if (x.erreur) { console.log('ERREUR : ' + x.erreur); process.exitCode = 1; continue; }
  console.log('--- Proposition ---\n' + x.proposition + '\n--- Points à vérifier ---\n' + x.points + (x.tronque ? '\n(tronqué)' : ''));
}
console.log('Fichier : ' + ecrireReecriture(r, res, TMP));
