// Enchaîne extraction, similarité, marques IA et propositions de réécriture.
import { extraire, ErreurExtraction } from './extraction.js';
import { zonesCitations, debutBibliographie, compterMots } from './texte.js';
import { analyserIA } from './marquesIA.js';
import { indexerCorpus, sourcesWeb, comparer, archiverSoumission } from './similarite.js';
import { conseils, planReduction, correctionsSures, modeleDeclaration } from './reecriture.js';
import { config } from './config.js';
import { extraireReferences, verifierReferences, coherenceCitations } from './references.js';
import { apa, iso690 } from './citations.js';
import { rupturesStyle } from './ruptures.js';
import { similitudeSens, sourcesTraduction, modelePresent, telechargerModele, langue } from './semantique.js';

export const MOTS_MIN = 50;      // en dessous, aucune analyse : document vide, scanné ou presque
export const IA_MOTS_MIN = 150;  // en dessous, le taux IA n'est pas calculé

export async function analyserDocument(source, { nomFichier, web = true, approfondi = false, journal = () => {} } = {}) {
  const t0 = Date.now();
  const cfg = config();
  journal('Extraction du texte');
  const doc = await extraire(source, nomFichier);
  const texte = doc.texte.normalize('NFC');
  const citations = zonesCitations(texte);
  const bib = debutBibliographie(texte);
  const finProse = bib >= 0 ? bib : texte.length;

  const motsDocument = compterMots(texte);
  if (motsDocument < MOTS_MIN) throw new ErreurExtraction(`${doc.nom} : ${motsDocument} mot(s) lisible(s) seulement. Il en faut au moins ${MOTS_MIN} pour une analyse (document vide, image ou protégé ?).`);

  journal('Repérage des marques d\'écriture IA');
  const ia = analyserIA(texte, { finProse, zonesCitations: citations });
  // Le modèle a été appris sur des fenêtres d'environ 250 mots de prose française : hors de ce cadre, son taux ne veut rien dire.
  const langueDoc = langue(texte.slice(0, finProse).slice(0, 200000));
  if (ia.motsAnalyses < IA_MOTS_MIN) ia.nonCalcule = `texte trop court (${ia.motsAnalyses} mots de prose, il en faut ${IA_MOTS_MIN})`;
  else if (langueDoc !== 'fr') ia.nonCalcule = `document ${langueDoc === 'en' ? 'en anglais' : "dans une autre langue que le français"} : le modèle n'a été validé que sur des textes français`;
  if (ia.nonCalcule) ia.tauxIA = null;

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
  // Similitude de sens : traductions et paraphrases profondes (modèle multilingue local).
  let sens = { actif: false, passages: [], rapprochementsIsoles: [], sources: [] };
  if (cfg.semantique?.actif !== false) {
    try {
      if (!modelePresent()) {
        if (web) { journal('Téléchargement du modèle multilingue (118 Mo, une seule fois)'); await telechargerModele(journal); }
        else throw new Error('modèle multilingue absent : lancez une analyse avec la recherche web, ou « node src/cli.js modele »');
      }
      const enAnglais = web && cfg.web?.actif ? await sourcesTraduction(texte.slice(0, finProse), web_.sources, { journal, max: approfondi ? 150 : 40 }) : [];
      journal('Similitude de sens (traductions, paraphrases)');
      sens = await similitudeSens(texte, finProse, citations, [...web_.sources, ...enAnglais], sim.passages, { approfondi, journal });
      sens.sourcesAnglaises = enAnglais.length;
    } catch (e) { sens = { actif: false, erreur: e.message, passages: [], rapprochementsIsoles: [], sources: [] }; journal(`Similitude de sens non calculée : ${e.message}`); }
    const n = sens.passages.reduce((a, p) => a + p.mots, 0);
    sens.taux = sim.motsTotal ? (100 * n) / sim.motsTotal : 0;
    sens.tauxTraduction = sim.motsTotal ? (100 * sens.passages.filter(p => p.type === 'traduction').reduce((a, p) => a + p.mots, 0)) / sim.motsTotal : 0;
    for (const s of sens.sources) if (s.meta) { s.apa = apa(s.meta); s.iso690 = iso690(s.meta); }
  }
  journal('Ruptures de style entre les parties');
  const ruptures = cfg.ruptures?.actif !== false ? rupturesStyle(texte, finProse) : { applicable: false, raison: 'désactivé', parties: [], ruptures: 0 };
  const plan = planReduction(sim);
  const items = conseils(texte, ia, sim);
  const corrige = correctionsSures(texte);
  if (cfg.similarite?.archiverSoumissions) await archiverSoumission(doc.nom, texte);

  const seuilCAMES = cfg.seuils?.similariteCAMES ?? 20;
  return {
    document: { nom: doc.nom, format: doc.format, pages: doc.pages, pagesEstimees: doc.pagesEstimees, mots: sim.motsTotal, bibliographieDetectee: bib >= 0 },
    texte,
    similarite: { ...sim, documentsCorpus: Object.keys(index.documents).length, requetesWeb: web_.requetes, phrasesTesteesWeb: web_.phrasesTestees || 0, phrasesCandidatesWeb: web_.phrasesCandidates || 0, phrasesTesteesToutesSources: web_.phrasesTesteesToutesSources || 0, webParSource: web_.parSource || {}, webActif: web_.actif, mode: approfondi ? 'approfondi' : 'standard', erreursWeb: web_.erreurs, sourcesInactives: web_.inactives || [] },
    ia,
    references,
    sens,
    ruptures,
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

