// Écrit les fichiers produits par une analyse dans rapports/.
import fs from 'node:fs';
import path from 'node:path';
import { chemin, config } from './config.js';
import { genererRapport } from './rapport.js';
import { echapperHtml as e } from './texte.js';

export function nomBase(nom) {
  const d = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  return `${nom.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 60)}-${d}`;
}

export function resume(r) {
  return {
    document: r.document, date: r.date, dureeSecondes: r.dureeSecondes,
    bilan: bilan(r),
    tauxSimilarite: r.similarite.tauxSimilarite, tauxHorsCitationsBiblio: r.similarite.tauxHorsCitationsBiblio, tauxReformulation: r.similarite.tauxReformulation,
    verdictCAMES: r.verdictCAMES, tauxIA: r.ia.tauxIA, indiceIAMoyen: r.ia.indiceMoyen, densiteMarques: r.ia.densiteGlobale,
    residus: r.ia.residus, marquesParCategorie: r.ia.parCategorie, termesFrequents: r.ia.termesFrequents,
    sources: r.similarite.sources.slice(0, 50).map(({ meta, ...x }) => x),
    references: r.references ? { ...r.references, references: (r.references.references || []).map(({ meta, ...x }) => x) } : null, plan: { ...r.plan, passages: r.plan.passages.length },
    sens: r.sens ? { taux: r.sens.taux, tauxTraduction: r.sens.tauxTraduction, passages: r.sens.passages.map(({ source, ...x }) => ({ ...x, source: source?.titre })), sources: r.sens.sources.map(({ meta, ...x }) => x), erreur: r.sens.erreur } : null,
    ruptures: r.ruptures,
    sens: r.sens ? { taux: r.sens.taux, tauxTraduction: r.sens.tauxTraduction, passages: r.sens.passages.map(({ source, ...x }) => ({ ...x, source: source?.titre })), sources: r.sens.sources.map(({ meta, ...x }) => x), erreur: r.sens.erreur } : null,
    ruptures: r.ruptures,
    correctionsSures: r.corrections.journal
  };
}

export const LIB_REF = { confirmee: 'confirmée', divergente: 'à corriger', introuvable: 'introuvable', doi_invalide: 'DOI inexistant', non_verifiee: 'non vérifiée' };
const p1 = x => x == null ? 'non calculé' : x.toFixed(1).replace('.', ',') + ' %';
const NOMS_SOURCES = { 'wikipedia-fr': 'Wikipédia fr', 'wikipedia-en': 'Wikipédia en', openalex: 'OpenAlex', hal: 'HAL', theses: 'theses.fr', core: 'CORE' };

// Bilan de l'analyse : verdict, chiffres clés, couverture réelle de la recherche et actions à mener.
export function bilan(r) {
  const s = r.similarite, ia = r.ia, plan = r.plan, v = r.verdictCAMES;
  // Une source web interrompue avant la moitié des phrases rend le taux non fiable : jamais « conforme » dans ce cas.
  const sourcesManquantes = Object.entries(s.webParSource || {}).filter(([n, b]) => b.abandon && b.testees < s.phrasesTesteesWeb / 2 && !(n === 'openalex' && /quota/.test(b.abandon))).map(([n]) => NOMS_SOURCES[n] || n);
  const sens = r.sens || { passages: [], sources: [], taux: 0 };
  const rupt = r.ruptures || { parties: [] };
  const partiesIA = rupt.parties.filter(p => p.ruptureIA), partiesStyle = rupt.parties.filter(p => p.ruptureStyle && !p.ruptureIA);
  // Traductions, paraphrases profondes ou partie d'indice IA atypique : jamais « conforme » sans relecture.
  const aVerifier = sens.passages.length > 0 || partiesIA.length > 0;
  // Sans recherche web, seul le corpus local est comparé : un taux bas ne permet pas de conclure.
  const horsLigne = !s.webActif;
  let etat = !v.conforme ? 'irrecevable' : (sourcesManquantes.length || horsLigne) ? 'incomplet' : s.tauxSimilarite > plan.cible ? 'a_surveiller' : 'conforme';
  if (etat === 'conforme' && aVerifier) etat = 'a_verifier';
  const titre = {
    irrecevable: `Non conforme : similitude de ${p1(s.tauxSimilarite)}, au-dessus du seuil de ${v.seuil} % du CAMES`,
    incomplet: horsLigne && !sourcesManquantes.length
      ? `Analyse limitée au corpus local : ${p1(s.tauxSimilarite)} mesuré sans recherche web, à confirmer en ligne`
      : `Analyse incomplète : ${p1(s.tauxSimilarite)} mesuré, mais ${sourcesManquantes.join(', ')} n'${sourcesManquantes.length > 1 ? 'ont' : 'a'} pas pu être consulté${sourcesManquantes.length > 1 ? 's' : ''}`,
    a_surveiller: `Conforme au seuil du CAMES, mais au-dessus de la cible de ${plan.cible} %`,
    conforme: `Conforme : similitude de ${p1(s.tauxSimilarite)}, sous la cible de ${plan.cible} %`,
    a_verifier: `Similitude de ${p1(s.tauxSimilarite)} sous la cible, mais ${sens.passages.length ? "des phrases traduites ou paraphrasées d'une source" : 'une partie au style atypique'} restent à vérifier`
  }[etat];

  const couverture = [];
  if (!s.webActif) couverture.push('Recherche web désactivée : seul le corpus local a été comparé.');
  else {
    couverture.push(`${s.phrasesTesteesWeb} phrases sélectionnées pour le web sur ${s.phrasesCandidatesWeb} phrases de prose (${s.phrasesCandidatesWeb ? Math.round(100 * s.phrasesTesteesWeb / s.phrasesCandidatesWeb) : 0} %), mode ${s.mode}.`);
    for (const [nom, b] of Object.entries(s.webParSource || {})) {
      couverture.push(`${NOMS_SOURCES[nom] || nom} : ${b.testees} phrases interrogées, ${b.trouvees} documents comparés${b.abandon ? `, arrêtée (${b.abandon})` : ''}.`);
    }
  }
  couverture.push(`${s.documentsCorpus} document(s) du corpus local comparés en entier.`);
  for (const x of s.sourcesInactives || []) couverture.push(`${x}.`);
  if (ia.nonCalcule) couverture.push(`Taux IA non calculé : ${ia.nonCalcule}.`);
  if (sens.actif) couverture.push(`Similitude de sens : ${sens.phrasesComparees} phrases sur ${sens.phrasesDocument ?? sens.phrasesComparees} comparées par le modèle multilingue à ${sens.phrasesSources} phrases de sources (dont ${sens.sourcesAnglaises || 0} pages Wikipédia en anglais).`);
  else if (sens.erreur) couverture.push(`Similitude de sens non calculée : ${sens.erreur}.`);
  if (rupt.applicable) couverture.push(`Ruptures de style : ${rupt.parties.length} parties comparées (${rupt.methode}).`);
  else if (rupt.raison) couverture.push(`Ruptures de style non recherchées : ${rupt.raison}.`);

  const actions = [];
  if (ia.residus > 0) actions.push(`Supprimer les ${ia.residus} résidu(s) d'outil d'IA (déjà retirés de la version de travail).`);
  if (plan.passages.length) actions.push(`Traiter ${plan.passages.length} passage(s) du plan (citer la source ou reformuler en gardant la référence) : le taux estimé passerait de ${p1(plan.tauxActuel)} à ${p1(plan.tauxApres)}.`);
  const reform = s.passages.filter(p => p.reformulation && !p.citation && !p.bibliographie).length;
  if (reform) actions.push(`Vérifier ${reform} passage(s) proches d'une source mais légèrement modifiés : une reformulation de surface ne suffit pas, il faut citer.`);
  const nbPhrasesIA = ia.phrasesSignalees?.length || 0;
  if (ia.tauxIA >= 10) actions.push(`Relire les ${nbPhrasesIA} phrase(s) marquées (${p1(ia.tauxIA)} du texte) avec les conseils du rapport, sans chercher à « tromper » un détecteur.`);
  if (s.webActif && s.phrasesTesteesWeb < s.phrasesCandidatesWeb) actions.push('Pour une couverture plus large avant le dépôt, relancer en mode approfondi.');
  if (Object.values(s.webParSource || {}).some(b => b.abandon)) actions.push(`Une source web a été arrêtée en cours de route : le taux peut être sous-estimé. Relancer dans quelques minutes${s.webParSource?.openalex?.abandon ? ' ; pour OpenAlex, ajouter une clé gratuite dans config.json (web.openalexCle)' : ''}.`);
  const R = r.references || {};
  const refsProblemes = (R.references || []).filter(x => ['introuvable', 'doi_invalide', 'divergente'].includes(x.statut));
  if (R.doiInvalides) actions.push(`Corriger ${R.doiInvalides} DOI qui n'existe(nt) pas : une référence au DOI inexistant est souvent une référence inventée.`);
  if (R.introuvables) actions.push(`Vérifier à la main ${R.introuvables} référence(s) introuvable(s) dans Crossref, HAL et OpenLibrary (source réelle mais non indexée, ou référence inventée par une IA).`);
  if (R.divergentes) actions.push(`Corriger ${R.divergentes} référence(s) dont l'année ou l'auteur diffère de la notice trouvée.`);
  const C = R.coherence || {};
  if (C.absentesBiblio?.length) actions.push(`Ajouter à la bibliographie ${C.absentesBiblio.length} source(s) citée(s) dans le texte mais absente(s) : ${C.absentesBiblio.slice(0, 5).map(x => x.citation).join(', ')}${C.absentesBiblio.length > 5 ? '...' : ''}.`);
  if (C.jamaisCitees?.length) actions.push(`Citer dans le texte ou retirer ${C.jamaisCitees.length} référence(s) de la bibliographie jamais citée(s).`);
  const nTrad = sens.passages.filter(p => p.type === 'traduction').length, nPara = sens.passages.length - nTrad;
  if (nTrad) actions.push(`Vérifier ${nTrad} phrase(s) qui semblent traduites d'une source (${sens.sources.filter(x => x.traductions).slice(0, 3).map(x => x.titre).join(' ; ')}) : une traduction sans citation reste un plagiat ; citer l'original.`);
  if (nPara) actions.push(`Vérifier ${nPara} phrase(s) au sens très proche d'une source (${sens.sources.filter(x => x.paraphrases).slice(0, 3).map(x => x.titre).join(' ; ')}) : une paraphrase doit aussi citer sa source.`);
  for (const p of partiesIA) actions.push(`Relire la partie « ${p.titre} » : son indice IA (${p.indiceIA.toFixed(2).replace('.', ',')}) est nettement plus élevé que celui du reste du document (${rupt.indiceIAMedian.toFixed(2).replace('.', ',')}).`);
  for (const p of partiesStyle) actions.push(`Le style de la partie « ${p.titre} » diffère nettement du reste (${p.ecarts.map(x => x.libelle).join(', ')}) : autre auteur, autre genre (annexe, entretien) ou texte repris ? À relire.`);
  if (!actions.length) actions.push('Aucune action nécessaire sur les sources consultées.');

  return {
    etat, titre,
    chiffres: {
      similitude: s.tauxSimilarite, horsCitationsBiblio: s.tauxHorsCitationsBiblio, reformulation: s.tauxReformulation || 0,
      ia: ia.tauxIA, residus: ia.residus, seuilCAMES: v.seuil, cible: plan.cible,
      sens: sens.taux || 0, traduction: sens.tauxTraduction || 0, phrasesSens: sens.passages.length, partiesAtypiques: partiesIA.length + partiesStyle.length,
      pages: r.document.pages, mots: r.document.mots, duree: r.dureeSecondes
    },
    sourcesSens: sens.sources.slice(0, 5).map(x => ({ titre: x.titre, url: x.url, type: x.type, traductions: x.traductions, paraphrases: x.paraphrases, apa: x.apa || '' })),
    parties: (rupt.parties || []).map(p => ({ titre: p.titre, mots: p.mots, indiceIA: p.indiceIA, distance: p.distance, ruptureIA: p.ruptureIA, ruptureStyle: p.ruptureStyle, ecarts: p.ecarts.map(x => x.libelle) })),
    sourcesPrincipales: s.sources.slice(0, 5).map(x => ({ titre: x.titre, url: x.url, type: x.type, pourcentage: x.pourcentage, apa: x.apa || '', iso690: x.iso690 || '' })),
    references: { total: R.total || 0, verifiees: R.verifiees || 0, enLigne: !!R.enLigne, confirmees: R.confirmees || 0, divergentes: R.divergentes || 0, introuvables: R.introuvables || 0, doiInvalides: R.doiInvalides || 0, nonVerifiees: R.nonVerifiees || 0,
      problemes: refsProblemes.slice(0, 30).map(x => ({ statut: x.statut, texte: x.texte.slice(0, 220), detail: x.detail || '' })),
      absentesBiblio: (C.absentesBiblio || []).map(x => x.citation), jamaisCitees: (C.jamaisCitees || []).length, style: C.style || '' },
    marquesPrincipales: Object.entries(ia.parCategorie || {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, n]) => ({ categorie: c, nombre: n })),
    couverture, actions,
    rappel: "Le CAMES fixe 20 % de similitude ; il ne fixe aucun seuil pour l'IA. Le taux IA est un indice de relecture, pas une preuve."
  };
}

export function bilanTexte(r) {
  const b = bilan(r), c = b.chiffres;
  return [
    `BILAN : ${b.titre}`,
    `  Similitude ${p1(c.similitude)} (dont reformulations ${p1(c.reformulation)}), hors citations et bibliographie ${p1(c.horsCitationsBiblio)}`,
    `  Marques d'écriture IA ${p1(c.ia)}, résidus d'outil ${c.residus}`,
    `  Similitude de sens (traductions, paraphrases) ${p1(c.sens)}, dont traductions ${p1(c.traduction)} ; parties au style atypique : ${c.partiesAtypiques}`,
    b.references.total ? `  Références : ${b.references.total} trouvées${b.references.enLigne ? `, ${b.references.confirmees} confirmées, ${b.references.divergentes} divergentes, ${b.references.introuvables} introuvables, ${b.references.doiInvalides} DOI inexistants` : ' (non vérifiées en ligne)'}` + (b.references.problemes.length ? '\n' + b.references.problemes.map(x => `    [${LIB_REF[x.statut]}] ${x.texte}${x.detail ? ' (' + x.detail + ')' : ''}`).join('\n') : '') : '  Aucune bibliographie détectée.',
    `  ${c.pages} pages, ${c.mots.toLocaleString('fr-FR')} mots, analysé en ${Math.round(c.duree)} s`,
    b.sourcesPrincipales.length ? '  Sources principales :\n' + b.sourcesPrincipales.map(x => `    ${p1(x.pourcentage)}  ${x.titre}`).join('\n') : '  Aucune source retrouvée.',
    '  Couverture :\n' + b.couverture.map(x => '    ' + x).join('\n'),
    '  À faire :\n' + b.actions.map((x, i) => `    ${i + 1}. ${x}`).join('\n'),
    '  ' + b.rappel
  ].join('\n');
}

// Les rapports contiennent le texte des documents : suppression après rapports.conservationJours (0 : jamais).
export function purgerRapports(dossier = chemin('rapports'), jours = config().rapports?.conservationJours ?? 30) {
  if (!jours || !fs.existsSync(dossier)) return 0;
  const limite = Date.now() - jours * 86400000;
  let n = 0;
  for (const f of fs.readdirSync(dossier)) {
    if (f.startsWith('.')) continue;
    const p = path.join(dossier, f);
    try { const st = fs.statSync(p); if (st.isFile() && st.mtimeMs < limite) { fs.rmSync(p); n++; } } catch { /* fichier ouvert ailleurs : on réessaiera */ }
  }
  return n;
}

export function ecrireSorties(r, dossier = chemin('rapports')) {
  fs.mkdirSync(dossier, { recursive: true });
  purgerRapports(dossier);
  const base = nomBase(r.document.nom);
  const f = {
    rapport: path.join(dossier, `${base}-rapport.html`),
    json: path.join(dossier, `${base}-resume.json`),
    versionTravail: path.join(dossier, `${base}-version-de-travail.txt`),
    conseils: path.join(dossier, `${base}-conseils.txt`)
  };
  fs.writeFileSync(f.rapport, genererRapport(r, bilan(r)), 'utf8');
  fs.writeFileSync(f.json, JSON.stringify(resume(r), null, 2), 'utf8');
  fs.writeFileSync(f.versionTravail, r.corrections.texte, 'utf8');
  const lignes = r.conseils.map((c, i) => `${i + 1}. [${c.type === 'ia' ? 'IA : ' + c.marque : 'Similitude : ' + (c.source?.titre || '')}]\n   « ${c.extrait.replace(/\s+/g, ' ')} »\n   ${c.conseil}`);
  fs.writeFileSync(f.conseils, `Conseils de réécriture pour ${r.document.nom}\n\n${lignes.join('\n\n')}\n`, 'utf8');
  return f;
}

export function ecrireReecriture(r, resultats, dossier = chemin('rapports')) {
  const base = nomBase(r.document.nom);
  const fichier = path.join(dossier, `${base}-reecriture-assistee.html`);
  const items = resultats.filter(Boolean).map((x, i) => `<section><h2>Passage ${i + 1} (${x.origine === 'ia' ? 'marques IA' : 'similitude'})</h2>
<p class="pb">${e(x.problemes.join(' ; '))}</p>
<div class="col"><div><h3>Original</h3><p>${e(x.original).replace(/\n/g, '<br>')}</p></div>
<div><h3>Proposition</h3>${x.erreur ? `<p class="err">${e(x.erreur)}</p>` : `<p>${e(x.proposition).replace(/\n/g, '<br>')}</p>${x.tronque ? '<p class="err">Réponse tronquée.</p>' : ''}`}</div></div>
${x.points ? `<h3>Points à vérifier</h3><pre>${e(x.points)}</pre>` : ''}</section>`).join('');
  fs.writeFileSync(fichier, `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Réécriture assistée</title>
<style>:root{--f:#fbfaf7;--s:#fff;--t:#1d1d1b;--d:#5f5e5a;--l:#e4e1da;--r:#b3261e}@media (prefers-color-scheme:dark){:root{--f:#161615;--s:#1f1f1d;--t:#ecebe6;--d:#a8a69e;--l:#34332f;--r:#f08a80}}
body{margin:0;background:var(--f);color:var(--t);font:15px/1.6 system-ui,sans-serif}main{max-width:1100px;margin:auto;padding:24px 16px}section{background:var(--s);border:1px solid var(--l);border-radius:10px;padding:14px 16px;margin:14px 0}
.col{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}.pb{color:var(--d);font-size:.9rem}.err{color:var(--r)}pre{white-space:pre-wrap}h2{font-size:1.05rem;margin:0}h3{font-size:.95rem;color:var(--d)}</style></head>
<body><main><h1>Réécriture assistée : ${e(r.document.nom)}</h1>
<p>Version de travail produite avec ${e(resultats[0]?.modele || 'Claude')}. Relisez chaque proposition, complétez les crochets, vérifiez chaque référence, puis déclarez cet usage de l'IA selon le règlement de votre établissement.</p>
<h3>Déclaration (modèle du SKILL.md)</h3><pre>${e(r.declaration)}</pre>${items}</main></body></html>`, 'utf8');
  return fichier;
}
