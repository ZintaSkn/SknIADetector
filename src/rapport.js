// Rapport HTML autonome (un seul fichier, sans dépendance externe).
import { echapperHtml as e } from './texte.js';

const pct = x => `${x.toFixed(1).replace('.', ',')} %`;

// Surlignage : découpe le texte aux bornes des annotations.
function texteAnnote(texte, annotations, debut = 0, fin = texte.length) {
  const bornes = new Set([debut, fin]);
  const ann = annotations.filter(a => a.fin > debut && a.debut < fin);
  for (const a of ann) { bornes.add(Math.max(debut, a.debut)); bornes.add(Math.min(fin, a.fin)); }
  const b = [...bornes].sort((x, y) => x - y);
  let html = '', k = 0;
  const tri = ann.slice().sort((x, y) => x.debut - y.debut);
  for (let i = 0; i + 1 < b.length; i++) {
    const [d, f] = [b[i], b[i + 1]];
    while (k < tri.length && tri[k].fin <= d) k++;
    const actives = [];
    for (let j = k; j < tri.length && tri[j].debut < f; j++) if (tri[j].fin > d && tri[j].debut <= d) actives.push(tri[j]);
    const morceau = e(texte.slice(d, f));
    if (!actives.length) { html += morceau; continue; }
    const cls = [...new Set(actives.map(a => a.cls))].join(' ');
    const titre = actives.map(a => a.titre).join(' | ');
    html += `<mark class="${cls}" title="${e(titre)}">${morceau}</mark>`;
  }
  return html.replace(/\n/g, '<br>');
}

const LIB = { confirmee: ['confirmée', 'ok'], divergente: ['à corriger', 'jaune'], introuvable: ['introuvable', 'ko'], doi_invalide: ['DOI inexistant', 'ko'], non_verifiee: ['non vérifiée', ''] };
function blocReferences(R) {
  if (!R || !R.total) return '<p class="note">Aucune bibliographie détectée (titre « Bibliographie » ou « Références » attendu dans la seconde moitié du document).</p>';
  const C = R.coherence || {};
  let h = R.enLigne
    ? `<p>${R.total} référence(s) trouvée(s), ${R.verifiees} vérifiée(s) dans Crossref, HAL, OpenLibrary et doi.org : <span class="ok">${R.confirmees} confirmée(s)</span>, ${R.divergentes} à corriger, <span class="ko">${R.introuvables} introuvable(s)</span>, <span class="ko">${R.doiInvalides} DOI inexistant(s)</span>${R.nonVerifiees ? `, ${R.nonVerifiees} non vérifiée(s)` : ''}.</p>`
    : `<p>${R.total} référence(s) trouvée(s). Vérification en ligne désactivée.</p>`;
  h += '<p class="note">Une référence introuvable n\'est pas forcément fausse : rapports, lois, mémoires et ouvrages locaux sont rarement indexés. Un DOI inexistant, en revanche, est une erreur certaine.</p>';
  const lignes = (R.references || []).filter(x => x.statut !== 'confirmee' || x.apa);
  if (lignes.length) h += `<div class="tw"><table><tr><th>Référence citée</th><th>Statut</th><th>Détail ou forme normalisée (APA 7)</th></tr>${(R.references || []).map(x => `<tr><td>${e(x.texte.slice(0, 260))}</td><td class="${(LIB[x.statut] || [])[1] || ''}">${(LIB[x.statut] || [x.statut])[0]}${x.base ? ` <span class="note">(${e(x.base)})</span>` : ''}</td><td>${e(x.detail || '')}${x.apa ? `<br><span class="note">${e(x.apa)}</span>` : ''}</td></tr>`).join('')}</table></div>`;
  if (C.style === 'auteur-date') {
    h += `<h3>Cohérence texte et bibliographie</h3><p>${C.citees} citation(s) auteur-date dans le texte.</p>`;
    if (C.absentesBiblio?.length) h += `<p class="ko">Citées dans le texte mais absentes de la bibliographie : ${C.absentesBiblio.map(x => e(x.citation)).join(', ')}.</p>`;
    if (C.jamaisCitees?.length) h += `<p class="jaune">Dans la bibliographie mais jamais citées dans le texte :</p><ul>${C.jamaisCitees.map(x => `<li>${e(x.reference)}</li>`).join('')}</ul>`;
    if (!C.absentesBiblio?.length && !C.jamaisCitees?.length) h += '<p class="ok">Toutes les citations du texte figurent dans la bibliographie, et inversement.</p>';
  } else if (C.style) h += `<p class="note">Citations numériques ([1], [2]...) : ${C.citees} appel(s) ; contrôle de cohérence non appliqué à ce style.</p>`;
  return h;
}

function blocSens(S, texte) {
  if (!S) return '';
  if (!S.actif) return `<p class="note">Non calculée${S.erreur ? ` : ${e(S.erreur)}` : ''}.</p>`;
  let h = `<p>${S.phrasesComparees} phrase(s) du document comparées par leur sens à ${S.phrasesSources} phrases de sources (web, pages Wikipédia en anglais, corpus local). Une phrase n'est retenue que si une phrase voisine correspond à la même source.</p>`;
  if (!S.passages.length) h += '<p class="ok">Aucune phrase traduite ou paraphrasée de près retrouvée.</p>';
  else {
    h += `<p><b>${pct(S.taux)}</b> du texte (dont traductions ${pct(S.tauxTraduction)}).</p>`;
    h += `<div class="tw"><table><tr><th>Phrase du document</th><th>Phrase de la source</th><th>Type</th><th>Score</th></tr>${S.passages.slice(0, 150).map(p => `<tr><td>${e(texte.slice(p.debut, p.fin).slice(0, 300))}</td><td>${e(p.phraseSource.slice(0, 300))}<br><span class="note">${p.source?.url ? `<a href="${e(p.source.url)}" target="_blank" rel="noopener">${e(p.source.titre)}</a>` : e(p.source?.titre || '')}</span></td><td>${p.type}</td><td class="n">${p.score.toFixed(2).replace('.', ',')}</td></tr>`).join('')}</table></div>`;
  }
  if (S.rapprochementsIsoles?.length) h += `<p class="note">${S.rapprochementsIsoles.length} rapprochement(s) isolé(s), sans phrase voisine de la même source, non comptés : souvent une idée banale ou une coïncidence.</p>`;
  h += '<p class="note">Mesure sur 142 thèses de theses.fr (résumés français et anglais) : 66 % des phrases traduites retrouvées, 0,15 % de fausses alertes. Les paraphrases profondes n\'ont pas pu être mesurées faute de données de référence.</p>';
  return h;
}

function blocRuptures(R) {
  if (!R) return '';
  if (!R.applicable) return `<p class="note">Non recherchées : ${e(R.raison || '')}.</p>`;
  const lib = { chapitres: 'chapitres', sections: 'grandes sections', blocs: 'blocs réguliers d\'environ 1 500 mots (aucun titre de chapitre reconnu)' };
  return `<p>${R.parties.length} parties comparées (${lib[R.methode] || R.methode}). Indice IA médian du document : ${R.indiceIAMedian === null ? 'n.d.' : R.indiceIAMedian.toFixed(2).replace('.', ',')}.</p>
<div class="tw"><table><tr><th>Partie</th><th>Mots</th><th>Indice IA</th><th>Écart de style</th><th>Constat</th></tr>${R.parties.map(p => `<tr><td>${e(p.titre)}</td><td class="n">${p.mots}</td><td class="n ${p.ruptureIA ? 'ko' : ''}">${p.indiceIA === null ? 'n.d.' : p.indiceIA.toFixed(2).replace('.', ',')}</td><td class="n ${p.ruptureStyle ? 'jaune' : ''}">${p.distance.toFixed(1).replace('.', ',')}</td><td>${p.ruptureIA ? '<span class="ko">indice IA nettement plus élevé que le reste</span>' : p.ruptureStyle ? `<span class="jaune">style différent : ${e(p.ecarts.map(x => x.libelle).join(', '))}</span>` : (p.ecarts.length ? `<span class="note">${e(p.ecarts.map(x => x.libelle).join(', '))}</span>` : '')}</td></tr>`).join('')}</table></div>
<p class="note">Mesure sur 200 documents fabriqués à partir de résumés HAL : 88 % des chapitres écrits par IA repérés, 1,6 % de chapitres humains signalés (0,3 % par l'indice IA, le reste par l'écart de style). Une partie atypique peut aussi être une annexe, un entretien retranscrit ou un texte d'un autre auteur : c'est une invitation à relire, pas une preuve.</p>`;
}

export function genererRapport(r, b = null) {
  const { document: d, similarite: s, ia, plan, verdictCAMES: v } = r;
  const annotations = [
    ...(r.sens?.passages || []).map(p => ({ debut: p.debut, fin: p.fin, cls: 'sens', titre: `${p.type === 'traduction' ? 'Traduction probable' : 'Paraphrase proche'} (score ${p.score.toFixed(2)}) : ${p.source?.titre || ''}` })),
    ...s.passages.map(p => ({ debut: p.debut, fin: p.fin, cls: p.citation ? 'sim-cit' : p.bibliographie ? 'sim-bib' : 'sim', titre: `${p.mots} mots ${p.reformulation ? 'proches (reformulation légère)' : 'identiques'} : ${s.sourcesInfos[p.source]?.titre}` })),
    ...ia.marques.map(m => ({ debut: m.debut, fin: m.fin, cls: m.categorie === 'residu' ? 'ia-residu' : 'ia', titre: `Marque IA : ${m.nom} (${m.categorie})` }))
  ];
  const segmentsForts = ia.segments.filter(x => x.score >= ia.seuil).sort((a, b) => b.score - a.score).slice(0, 15);
  const texteComplet = d.mots <= 80000;

  const corps = texteComplet
    ? `<div class="texte">${texteAnnote(r.texte, annotations)}</div>`
    : `<p class="note">Document de ${d.mots.toLocaleString('fr-FR')} mots : seuls les passages signalés sont affichés.</p>` +
      r.conseils.slice(0, 400).map(c => {
        const deb = Math.max(0, c.debut - 150), fin = Math.min(r.texte.length, c.fin + 150);
        return `<div class="extrait">…${texteAnnote(r.texte, annotations, deb, fin)}…</div>`;
      }).join('');

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SknIADetector : rapport d'analyse</title>
<style>
:root{--fond:#f6f7f2;--surface:#fff;--texte:#1b1f1a;--doux:#5a6157;--ligne:#dfe3d8;--sim:#f6c9c4;--simcit:#d3ecd9;--simbib:#e6e8e2;--ia:#ffe9a3;--residu:#e8786b;--ok:#1e7b3c;--ko:#c0392b;--jaune:#e3a800;--acc:#1e7b3c}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--fond:#121512;--surface:#1b201b;--texte:#e8ece5;--doux:#a3ab9f;--ligne:#2f372e;--sim:#6b2a24;--simcit:#1d4429;--simbib:#33382f;--ia:#5a4a12;--residu:#8e3227;--ok:#5cc27f;--ko:#f07a6c;--jaune:#f2c443;--acc:#5cc27f}}
body::before{content:"";display:block;height:6px;background:linear-gradient(90deg,var(--ok) 0 33.3%,var(--jaune) 33.3% 66.6%,var(--ko) 66.6%)}
.carte{border-left:5px solid var(--ligne)}.carte.ok{border-left-color:var(--ok)}.carte.ko{border-left-color:var(--ko)}.carte.jaune{border-left-color:var(--jaune)}
.bilan{padding:12px 16px;border-radius:10px;border:1px solid var(--ligne);border-left:6px solid var(--jaune);background:var(--surface)}.bilan.conforme{border-left-color:var(--ok)}.bilan.irrecevable{border-left-color:var(--ko)}
*{box-sizing:border-box}body{margin:0;background:var(--fond);color:var(--texte);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1050px;margin:0 auto;padding:24px 16px 64px}h1{font-size:1.5rem;margin:0 0 4px}h2{font-size:1.15rem;margin:36px 0 10px;border-bottom:1px solid var(--ligne);padding-bottom:6px}
.meta{color:var(--doux);font-size:.9rem}.chiffres{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-top:18px}
.carte{background:var(--surface);border:1px solid var(--ligne);border-radius:10px;padding:14px 16px}.carte .v{font-size:2rem;font-weight:650;font-variant-numeric:tabular-nums}.carte .l{color:var(--doux);font-size:.88rem}
.ok{color:var(--ok)}.ko{color:var(--ko)}td.jaune,p.jaune{color:var(--jaune)}.verdict{margin-top:14px;padding:12px 14px;border-radius:10px;border:1px solid var(--ligne);background:var(--surface)}
table{width:100%;border-collapse:collapse;background:var(--surface);font-size:.9rem}th,td{text-align:left;padding:7px 9px;border-bottom:1px solid var(--ligne);vertical-align:top}th{color:var(--doux);font-weight:600}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.tw{overflow-x:auto}.texte,.extrait{background:var(--surface);border:1px solid var(--ligne);border-radius:10px;padding:16px;font-family:Georgia,serif;line-height:1.7}.extrait{margin:8px 0;padding:10px 14px}
mark{color:inherit;border-radius:2px}mark.sim{background:var(--sim)}mark.sim-cit{background:var(--simcit)}mark.sim-bib{background:var(--simbib)}mark.ia{background:var(--ia)}mark.ia-residu{background:var(--residu)}mark.sens{background:transparent;border-bottom:3px solid var(--ko)}mark.sim.ia{background:linear-gradient(var(--sim),var(--ia))}
.legende span{display:inline-block;margin-right:14px;font-size:.85rem}.legende i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px;vertical-align:-1px}
.note{color:var(--doux);font-size:.9rem}ul.lim li{margin:4px 0}pre{white-space:pre-wrap;background:var(--surface);border:1px solid var(--ligne);border-radius:10px;padding:12px;font-size:.9rem}
a{color:var(--acc)}
</style></head><body><main>
<p class="meta">SknIADetector</p><h1>Rapport d'analyse : ${e(d.nom)}</h1>
<div class="meta">${e(d.format)} · ${d.pages} pages${d.pagesEstimees ? ' (estimation)' : ''} · ${d.mots.toLocaleString('fr-FR')} mots · analysé le ${new Date(r.date).toLocaleString('fr-FR')} en ${Math.round(r.dureeSecondes)} s</div>

<div class="chiffres">
 <div class="carte ${!v.conforme ? 'ko' : s.tauxSimilarite > plan.cible ? 'jaune' : 'ok'}"><div class="v ${v.conforme ? 'ok' : 'ko'}">${pct(s.tauxSimilarite)}</div><div class="l">Taux de similitude (seuil CAMES : ${v.seuil} %)</div></div>
 <div class="carte"><div class="v">${pct(s.tauxHorsCitationsBiblio)}</div><div class="l">Similitude hors citations entre guillemets et bibliographie</div></div>
 <div class="carte"><div class="v">${ia.tauxIA == null ? 'non calculé' : pct(ia.tauxIA)}</div><div class="l">${ia.tauxIA == null ? `Taux IA non calculé : ${e(ia.nonCalcule || '')}` : `Texte présentant des marques d'écriture IA (phrases marquées dont l'indice local dépasse ${ia.seuil})`}</div></div>
 <div class="carte"><div class="v">${ia.densiteGlobale.toFixed(2).replace('.', ',')}</div><div class="l">Marques pondérées pour 100 mots${ia.residus ? ` · <b class="ko">${ia.residus} résidu(s) d'outil</b>` : ''}</div></div>
</div>
<div class="verdict ${v.conforme ? 'ok' : 'ko'}">${e(v.texte)}</div>
${b ? `<h2>Bilan</h2><div class="bilan ${b.etat}">
<p class="${b.etat === 'irrecevable' ? 'ko' : b.etat === 'conforme' ? 'ok' : ''}"><b>${e(b.titre)}</b></p>
<p>Dont reformulations légères d'une source : ${pct(b.chiffres.reformulation)}. Similitude de sens (traductions, paraphrases), comptée à part : ${pct(b.chiffres.sens)}. Parties au style atypique : ${b.chiffres.partiesAtypiques}.</p>
<h3>À faire</h3><ol>${b.actions.map(a => `<li>${e(a)}</li>`).join('')}</ol>
<h3>Couverture de la recherche</h3><ul>${b.couverture.map(a => `<li>${e(a)}</li>`).join('')}</ul>
<p class="note">${e(b.rappel)}</p></div>` : ''}

<h2>Sources retrouvées</h2>
${s.sources.length ? `<div class="tw"><table><tr><th>Source</th><th>Type</th><th>Mots</th><th>Part</th></tr>${s.sources.slice(0, 40).map(x => `<tr><td>${x.url ? `<a href="${e(x.url)}" target="_blank" rel="noopener">${e(x.titre)}</a>` : e(x.titre)}</td><td>${e(x.type)}</td><td class="n">${x.mots}</td><td class="n">${pct(x.pourcentage)}</td></tr>`).join('')}</table></div>` : '<p>Aucune correspondance de 8 mots ou plus avec les sources consultées.</p>'}

${s.sources.some(x => x.apa) ? `<h3>Citations prêtes à l'emploi</h3><p class="note">À vérifier avant usage ; complétez les pages citées.</p><div class="tw"><table><tr><th>Source</th><th>APA 7</th><th>ISO 690</th></tr>${s.sources.filter(x => x.apa).slice(0, 20).map(x => `<tr><td>${e(x.titre)}</td><td>${e(x.apa)}</td><td>${e(x.iso690)}</td></tr>`).join('')}</table></div>` : ''}

<h2>Traductions et paraphrases (similitude de sens)</h2>
${blocSens(r.sens, r.texte)}

<h2>Ruptures de style entre les parties</h2>
${blocRuptures(r.ruptures)}

<h2>Références bibliographiques</h2>
${blocReferences(r.references)}

<h2>Plan pour passer sous ${plan.cible} %</h2>
${plan.pointsAReduire > 0 ? `<p>Il faut retirer environ ${pct(plan.pointsAReduire)} de similitude. En traitant les ${plan.passages.length} passages ci-dessous (reformulation avec vos mots et appel de citation conservé), le taux estimé tombe à ${pct(plan.tauxApres)}.</p>
<div class="tw"><table><tr><th>Passage</th><th>Source</th><th>Mots</th></tr>${plan.passages.map(p => `<tr><td>${e(r.texte.slice(p.debut, p.fin).slice(0, 220))}${p.fin - p.debut > 220 ? '…' : ''}${p.citation ? ' <i>(citation)</i>' : ''}</td><td>${e(s.sourcesInfos[p.source]?.titre || '')}</td><td class="n">${p.mots}</td></tr>`).join('')}</table></div>` : `<p class="ok">Le taux mesuré est déjà sous la cible de ${plan.cible} %.</p>`}
<p class="note">${e(plan.remarque)}</p>

<h2>Marques d'écriture IA</h2>
<p class="note">${ia.modele ? `Une phrase est signalée par le modèle stylométrique (régularité des phrases, détails concrets, ponctuation ; AUC ${ia.modele.auc.toFixed(2).replace('.', ',')} en validation croisée, ${Math.round(100 * ia.modele.fauxPositifs)} % de textes humains signalés à tort, ${Math.round(100 * ia.modele.detection)} % de textes IA repérés, sur des résumés universitaires) ou par une forte densité de marques du SKILL.md. Voir EVALUATION.md.` : `Indice ${ia.calibre ? 'calibré sur vos textes de référence' : 'non calibré (poids par défaut)'} : il combine la densité des marques du SKILL.md et la régularité de longueur des phrases.`} Il signale des passages à relire ; il ne prouve pas qu'un texte a été généré.</p>
<div class="tw"><table><tr><th>Catégorie</th><th>Occurrences</th></tr>${Object.entries(ia.parCategorie).sort((a, b) => b[1] - a[1]).map(([c, n]) => `<tr><td>${e(c)}</td><td class="n">${n}</td></tr>`).join('')}</table></div>
<p><b>Termes les plus fréquents :</b> ${ia.termesFrequents.map(([t, n]) => `${e(t)} (${n})`).join(', ') || 'aucun'}</p>
${segmentsForts.length ? `<h3>Segments les plus marqués</h3>${segmentsForts.map(x => `<div class="extrait"><b>Indice ${x.score.toFixed(2)}</b> · ${x.marques.length} marque(s) · variation de longueur des phrases ${x.cv === null ? 'n.d.' : x.cv.toFixed(2)}<br>${texteAnnote(r.texte, annotations, x.debut, Math.min(x.fin, x.debut + 900))}${x.fin - x.debut > 900 ? '…' : ''}</div>`).join('')}` : ''}

<h2>Corrections sûres appliquées dans la version de travail</h2>
${r.corrections.journal.length ? `<ul>${r.corrections.journal.map(l => `<li>${e(l)}</li>`).join('')}</ul>` : '<p>Aucune.</p>'}

<h2>Texte annoté</h2>
<div class="legende"><span><i style="background:var(--sim)"></i>similitude</span><span><i style="background:var(--simcit)"></i>similitude dans une citation</span><span><i style="background:var(--simbib)"></i>bibliographie</span><span><i style="background:var(--ia)"></i>marque IA</span><span><i style="background:var(--residu)"></i>résidu d'outil</span><span><i style="border-bottom:3px solid var(--ko)"></i>traduction ou paraphrase</span></div>
${corps}

<h2>Intégrité et déclaration</h2>
<p>Si ce travail est soumis à une évaluation, l'usage d'outils d'IA doit être déclaré selon le règlement de l'établissement. L'auteur reste responsable des faits, des références, des analyses et du texte. Modèle proposé par le SKILL.md :</p>
<pre>${e(r.declaration)}</pre>

<h2>Limites de cette analyse</h2>
<ul class="lim">
<li>La similitude n'est mesurée que sur les sources consultées : corpus local, Wikipédia (fr, en), résumés OpenAlex et HAL, résumés de thèses de theses.fr, et texte intégral CORE si une clé est configurée. Les bases privées de Turnitin ou Compilatio, les mémoires non mis en ligne et le texte intégral des articles payants ne sont pas couverts. Un taux bas ici ne garantit pas un taux bas sur la plateforme exigée par le CAMES.</li>
<li>La recherche web porte sur ${s.phrasesTesteesWeb || 0} des ${s.phrasesCandidatesWeb || 0} phrases de prose, réparties dans tout le document (mode ${e(s.mode || 'standard')}). Le corpus local, lui, est comparé en entier.</li>
<li>Les reformulations légères sont comptées dans le taux de similitude. Les traductions et paraphrases profondes sont repérées par le sens, mais seulement face aux sources déjà trouvées, aux pages Wikipédia anglaises correspondantes et au corpus local ; elles ne sont pas ajoutées au taux du CAMES et sont signalées à part.</li>
<li>Le seuil de ${v.seuil} % vient du Guide d'évaluation des enseignants-chercheurs et chercheurs (GEE-CC) 2024-2028 du CAMES : dossier irrecevable si une production présente un taux de plagiat ou de similitude égal ou supérieur à 20 %. Le CAMES ne fixe pas de seuil pour le texte généré par IA.</li>
<li>Les marques d'IA sont des indices. Un texte humain soigné peut en contenir ; un texte généré puis retouché peut en être exempt. Aucun score de détecteur ne constitue une preuve.</li>
</ul>
</main></body></html>`;
}
