// Banc d'essai de la similitude de sens (traductions et paraphrases).
// Données : résumés de thèses de theses.fr rédigés par leurs auteurs en français ET en anglais,
// sur des sujets voisins (Afrique de l'Ouest et centrale, paludisme, agriculture, décentralisation...).
// - Traduction retrouvée : phrase française dont la meilleure correspondance, parmi les phrases anglaises de
//   toutes les thèses, est dans le résumé anglais de SA thèse, avec un score au-dessus du seuil.
//   (Les deux résumés ne se traduisent pas toujours phrase à phrase : ce taux est un minimum.)
// - Fausse alerte « traduction » : phrase française comparée aux résumés anglais des AUTRES thèses seulement.
// - Fausse alerte « paraphrase » : phrase française comparée aux résumés français des AUTRES thèses.
// node evaluation/semantique.js  ->  evaluation/resultats-semantique.json
import fs from 'node:fs';
import { chemin } from '../src/config.js';
import { encoder, phrasesSource } from '../src/semantique.js';

const theses = JSON.parse(fs.readFileSync(chemin('evaluation', 'donnees', 'theses-bilingues.json'), 'utf8'));
const FR = [], EN = [];
theses.forEach((t, i) => { for (const p of phrasesSource(t.fr)) FR.push({ t: i, p }); for (const p of phrasesSource(t.en)) EN.push({ t: i, p }); });
const t0 = Date.now();
const vF = await encoder(FR.map(x => x.p)), vE = await encoder(EN.map(x => x.p));
const D = 384;
const cos = (A, a, B, b) => { let s = 0; for (let j = 0; j < D; j++) s += A[a * D + j] * B[b * D + j]; return s; };

const pos = [], negTrad = [], negPara = [], idAutres = [], idPara = [];
for (let a = 0; a < FR.length; a++) {
  let meilleurTous = -1, theseTous = -1, meilleurAutres = -1, theseAutres = -1, meilleurPara = -1, thesePara = -1;
  for (let b = 0; b < EN.length; b++) {
    const s = cos(vF, a, vE, b);
    if (s > meilleurTous) { meilleurTous = s; theseTous = EN[b].t; }
    if (EN[b].t !== FR[a].t && s > meilleurAutres) { meilleurAutres = s; theseAutres = EN[b].t; }
  }
  for (let b = 0; b < FR.length; b++) if (FR[b].t !== FR[a].t) { const s = cos(vF, a, vF, b); if (s > meilleurPara) { meilleurPara = s; thesePara = FR[b].t; } }
  pos.push(theseTous === FR[a].t ? meilleurTous : -1);
  negTrad.push(meilleurAutres); negPara.push(meilleurPara); idAutres.push(theseAutres); idPara.push(thesePara);
}
const part = (l, s) => l.filter(x => x >= s).length / l.length;
const res = { theses: theses.length, phrasesFr: FR.length, phrasesEn: EN.length, secondes: (Date.now() - t0) / 1000, parSeuil: {} };
// Règle du logiciel : une phrase compte si une phrase voisine (à 3 phrases au plus, même document)
// correspond à la MÊME source au-dessus du seuil. Les correspondances isolées sont seulement listées.
const groupe = (scores, ids, s) => scores.map((x, a) => x >= s && scores.some((y, b) => b !== a && Math.abs(b - a) <= 3 && FR[b].t === FR[a].t && y >= s && ids[b] === ids[a]));
const idPos = FR.map(x => x.t);
const partB = l => l.filter(Boolean).length / l.length;
for (const s of [0.75, 0.8, 0.85, 0.88, 0.9, 0.92]) res.parSeuil[s] = {
  traductionRetrouvee: part(pos, s), fausseAlerteTraduction: part(negTrad, s), fausseAlerteParaphrase: part(negPara, s),
  avecRegleVoisines: { traductionRetrouvee: partB(groupe(pos, idPos, s)), fausseAlerteTraduction: partB(groupe(negTrad, idAutres, s)), fausseAlerteParaphrase: partB(groupe(negPara, idPara, s)) }
};
fs.writeFileSync(chemin('evaluation', 'resultats-semantique.json'), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
