// Évalue la vérification des références : node evaluation/references.js
// Vraies références : 30 articles tirés au hasard dans Crossref (avec auteurs, titre, revue), présentées en APA sans DOI.
// Références inventées : 30, avec de vrais noms d'auteurs et de revues mais un titre recomposé à partir de deux autres articles,
// comme le font les modèles de langue. Mesure : part des vraies confirmées, part des inventées signalées.
import fs from 'node:fs';
import { verifierReferences, analyserReference } from '../src/references.js';
import { apa } from '../src/citations.js';
import { config } from '../src/config.js';

const ua = config().web.userAgent;
const N = 30;
async function echantillon() {
  const res = [];
  while (res.length < 3 * N) {
    const d = await (await fetch(`https://api.crossref.org/works?sample=100&filter=type:journal-article,has-abstract:true&select=title,author,issued,container-title,volume,issue,page`, { headers: { 'User-Agent': ua } })).json();
    for (const it of d.message.items) {
      const titre = (it.title || [])[0] || '';
      if (!it.author?.[0]?.family || !it['container-title']?.[0] || titre.split(' ').length < 5 || /[<>]/.test(titre)) continue;
      res.push({ auteurs: it.author.slice(0, 3).map(a => ({ nom: a.family, prenom: a.given || '' })), annee: it.issued?.['date-parts']?.[0]?.[0], titre, revue: it['container-title'][0], volume: it.volume || '', numero: it.issue || '', pages: it.page || '' });
    }
  }
  return res;
}
const melange = (a, b) => { const x = a.split(' '), y = b.split(' '); return [...x.slice(0, Math.ceil(x.length / 2)), ...y.slice(Math.floor(y.length / 2))].join(' '); };

const ex = await echantillon();
const vraies = ex.slice(0, N);
const inventees = ex.slice(N, 2 * N).map((m, i) => ({ ...m, titre: melange(m.titre, ex[2 * N + i].titre) }));
const refs = [...vraies, ...inventees].map(m => analyserReference({ texte: apa(m), debut: 0 }));
const t0 = Date.now();
const r = await verifierReferences(refs, { journal: console.log, dureeMax: 600 });
const st = r.references.map(x => x.statut);
const conf = st.slice(0, N).filter(s => s === 'confirmee').length;
const signalees = st.slice(N).filter(s => s !== 'confirmee').length;
const fauxConf = st.slice(N).filter(s => s === 'confirmee').length;
const res = {
  date: new Date().toISOString(), n: N, duree: (Date.now() - t0) / 1000,
  vraiesConfirmees: conf / N, vraiesSignaleesATort: (N - conf) / N,
  inventeesSignalees: signalees / N, inventeesConfirmeesATort: fauxConf / N,
  detail: r.references.map((x, i) => ({ vraie: i < N, statut: x.statut, base: x.base || '', texte: x.texte.slice(0, 140) }))
};
fs.writeFileSync(new URL('./resultats-references.json', import.meta.url), JSON.stringify(res, null, 1));
console.log(`Vraies confirmées : ${conf}/${N} ; inventées signalées : ${signalees}/${N} ; ${res.duree.toFixed(0)} s`);
for (const d of res.detail.filter(d => (d.vraie && d.statut !== 'confirmee') || (!d.vraie && d.statut === 'confirmee'))) console.log(d.vraie ? 'VRAIE non confirmée' : 'INVENTÉE confirmée', d.statut, '|', d.texte);
