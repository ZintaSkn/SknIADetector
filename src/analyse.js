// Enchaîne extraction, similarité, marques IA et propositions de réécriture.
import { extraire } from './extraction.js';
import { zonesCitations, debutBibliographie } from './texte.js';
import { analyserIA } from './marquesIA.js';
import { indexerCorpus, sourcesWeb, comparer, archiverSoumission } from './similarite.js';
import { conseils, planReduction, correctionsSures, modeleDeclaration } from './reecriture.js';
import { config } from './config.js';
import { extraireReferences, verifierReferences, coherenceCitations } from './references.js';
import { apa, iso690 } from './citations.js';

export async function analyserDocument(source, { nomFichier, web = true, approfondi = false, journal = () => {} } = {}) {
  const t0 = Date.now();
  const cfg = config();
  journal('Extraction du texte');
  const doc = await extraire(source, nomFichier);
  const texte = doc.texte.normalize('NFC');
  const citations = zonesCitations(texte);
  const bib = debutBibliographie(texte);
  const finProse = bib >= 0 ? bib : texte.length;

  journal('Repérage des marques d\'écriture IA');
  const ia = analyserIA(texte, { finProse, zonesCitations: citations });

  journal('Indexation du corpus local');
  const index = await indexerCorpus(journal);
  let web_ = { sources: [], requetes: 0, erreurs: [], actif: false };
  if (web && cfg.web?.actif) { journal('Recherche de sources sur le web'); web_ = { ...(await sourcesWeb(texte, finProse, citations, { journal, approfondi })), actif: true }; }

  // Références : vérification en ligne (Crossref, HAL, OpenLibrary, doi.org) et cohérence avec les citations du texte.
  const refs = extraireReferences(texte, bib);
  let references = { references: refs, total: refs.length, verifiees: 0, enLigne: false };
  if (web && cfg.references?.actif !== false && refs.length) { journal(`Vérification de ${refs.length} référence(s) bibliographique(s)`); references = { ...(await verifierReferences(refs, { journal })), enLigne: true }; }
  references.coherence = coherenceCitations(texte, finProse, refs);

  journal('Comparaison des empreintes');
  const sim = comparer(texte, web_.sources, index, { zonesCitations: citations, finProse });
  // Citation prête à l'emploi pour chaque source retrouvée.
  for (const src of sim.sources) if (src.meta) { src.apa = apa(src.meta); src.iso690 = iso690(src.meta); }
  const plan = planReduction(sim);
  const items = conseils(texte, ia, sim);
  const corrige = correctionsSures(texte);
  if (cfg.similarite?.archiverSoumissions) await archiverSoumission(doc.nom, texte);

  const seuilCAMES = cfg.seuils?.similariteCAMES ?? 20;
  return {
    document: { nom: doc.nom, format: doc.format, pages: doc.pages, pagesEstimees: doc.pagesEstimees, mots: sim.motsTotal, bibliographieDetectee: bib >= 0 },
    texte,
    similarite: { ...sim, documentsCorpus: Object.keys(index.documents).length, requetesWeb: web_.requetes, phrasesTesteesWeb: web_.phrasesTestees || 0, phrasesCandidatesWeb: web_.phrasesCandidates || 0, phrasesTesteesToutesSources: web_.phrasesTesteesToutesSources || 0, webParSource: web_.parSource || {}, webActif: web_.actif, mode: approfondi ? 'approfondi' : 'standard', erreursWeb: web_.erreurs },
    ia,
    references,
    verdictCAMES: {
      seuil: seuilCAMES,
      taux: sim.tauxSimilarite,
      conforme: sim.tauxSimilarite < seuilCAMES,
      texte: sim.tauxSimilarite < seuilCAMES
        ? `Taux de similitude mesuré (${sim.tauxSimilarite.toFixed(1).replace('.', ',')} %) inférieur au seuil de ${seuilCAMES} % du CAMES, sur les sources consultées par ce logiciel.`
        : `Taux de similitude mesuré (${sim.tauxSimilarite.toFixed(1).replace('.', ',')} %) supérieur ou égal au seuil de ${seuilCAMES} % du CAMES : le dossier serait irrecevable en l'état.`
    },
    plan, conseils: items, corrections: corrige,
    declaration: modeleDeclaration(),
    dureeSecondes: (Date.now() - t0) / 1000,
    date: new Date().toISOString()
  };
}

