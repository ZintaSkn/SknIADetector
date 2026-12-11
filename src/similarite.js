import { decouperNom } from './citations.js';
// Similarité par empreintes (winnowing, Schleimer, Wilkerson et Aiken, SIGMOD 2003).
// Deux passes :
// - copie exacte : k-grammes de mots normalisés ;
// - reformulation légère : k-grammes de mots pleins tronqués (mots-outils retirés, flexions effacées),
//   ce qui retrouve une phrase copiée dont on a changé les articles, les accords, la ponctuation
//   ou quelques mots de liaison.
// Sources : corpus local, Wikipédia (fr, en), OpenAlex, HAL, theses.fr, CORE (texte intégral, avec clé).
import fs from 'node:fs';
import path from 'node:path';
import { mots, hacher, phrases, compterMots, dansZones, normaliserMot } from './texte.js';
import { config, chemin, lireJSON, ecrireJSON, DATA, pause } from './config.js';

const VERSION_INDEX = 4;

// Hachages de tous les k-grammes d'une suite de mots normalisés.
export function kgrammes(listeMots, k) {
  const h = new Array(Math.max(0, listeMots.length - k + 1));
  for (let i = 0; i < h.length; i++) {
    let s = listeMots[i];
    for (let j = 1; j < k; j++) s += ' ' + listeMots[i + j];
    h[i] = hacher(s);
  }
  return h;
}

// Winnowing : minimum de chaque fenêtre de w hachages (garantit de trouver toute copie de w + k - 1 mots).
export function winnowing(hachages, w) {
  const choisis = new Set();
  if (hachages.length <= w) { hachages.forEach(x => choisis.add(x)); return choisis; }
  for (let i = 0; i + w <= hachages.length; i++) {
    let min = hachages[i];
    for (let j = 1; j < w; j++) if (hachages[i + j] < min) min = hachages[i + j];
    choisis.add(min);
  }
  return choisis;
}

// Mots-outils français et anglais, ignorés par la passe « reformulation ».
const OUTILS = new Set(('a au aux avec ce ces cet cette ci comme dans de des du elle elles en entre et est eux il ils je la le les leur leurs lui ma mais me meme mes moi mon ne ni nos notre nous on ou par pas plus pour qu que qui sa se ses si son sont sur ta te tes toi ton tu un une vos votre vous y ' +
  'ainsi alors aussi autre autres avoir bien car cela celle celui chaque deja donc dont encore etait etre fait faire ici leur lors meme moins peu peut puis sans selon sous tant tous tout toute toutes tres ete ont sera seront etaient ' +
  'notamment egalement surtout cependant toutefois neanmoins pourtant ensuite enfin dabord particulierement essentiellement principalement globalement effectivement notablement davantage certes outre afin lequel laquelle lesquels lesquelles auquel auxquels duquel desquels ceux celles cet cette celui dont quant parmi chez vers depuis pendant avant apres durant via soit ' +
  'the of and to in is a an for on that with as by at from or be are was were it its this these those which who whom has have had not but also than then such into their there they can may will would should could been being more most other some any each however moreover furthermore therefore thus notably especially particularly').split(' '));

// Racine grossière : 6 premières lettres d'un mot plein (efface accords et conjugaisons courantes).
export function racine(m) { return m.length > 6 ? m.slice(0, 6) : m.replace(/(?<=..)[sx]$/, ''); }

// Prend la liste renvoyée par mots() ; l'élision (l', d', qu'...) est retirée avant la troncature.
const ELISION = /^(?:l|d|j|n|s|c|m|t|qu|jusqu|lorsqu|puisqu|quoiqu)['’]/i;
export function motsPleins(listeMots) {
  const res = [];
  for (let i = 0; i < listeMots.length; i++) {
    const m = ELISION.test(listeMots[i].brut) ? normaliserMot(listeMots[i].brut.replace(ELISION, '')) : listeMots[i].norm;
    if (m.length < 3 || OUTILS.has(m)) continue;
    res.push({ r: racine(m), i });
  }
  return res;
}

export function empreintesTexte(texte, cfg = config().similarite, w = cfg.fenetre) {
  const ms = mots(texte).map(m => m.norm);
  return winnowing(kgrammes(ms, cfg.k), w);
}

export function empreintesReformulation(texte, cfg = config().similarite, w = cfg.fenetre) {
  const pleins = motsPleins(mots(texte)).map(x => x.r);
  return winnowing(kgrammes(pleins, cfg.kReformulation || 2), w);
}

// ---------- Corpus local (dossier corpus/, sous-dossiers compris) ----------
const FICHIER_INDEX = path.join(DATA, 'index-corpus.json');

function listerFichiers(dossier, exts) {
  if (!fs.existsSync(dossier)) return [];
  const res = [];
  for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) res.push(...listerFichiers(p, exts));
    else if (exts.includes(path.extname(e.name).toLowerCase())) res.push(p);
  }
  return res;
}

export async function indexerCorpus(journal = () => {}) {
  const { extraire, EXTENSIONS } = await import('./extraction.js');
  const cfg = config().similarite;
  const dossier = chemin(cfg.dossierCorpus || 'corpus');
  const reglage = { version: VERSION_INDEX, k: cfg.k, kReformulation: cfg.kReformulation || 2, fenetre: cfg.fenetre };
  const ancien = lireJSON(FICHIER_INDEX, { documents: {} });
  const memeReglage = Object.entries(reglage).every(([c, v]) => ancien[c] === v);
  const index = { ...reglage, documents: {} };
  for (const f of listerFichiers(dossier, EXTENSIONS)) {
    const st = fs.statSync(f);
    const cle = path.relative(dossier, f);
    const prec = ancien.documents?.[cle];
    if (memeReglage && prec && prec.taille === st.size && prec.modifie === st.mtimeMs) { index.documents[cle] = prec; continue; }
    try {
      journal(`Indexation du corpus : ${cle}`);
      const doc = await extraire(f);
      index.documents[cle] = {
        taille: st.size, modifie: st.mtimeMs, mots: compterMots(doc.texte),
        empreintes: [...empreintesTexte(doc.texte, cfg)],
        empreintesR: [...empreintesReformulation(doc.texte, cfg, 1)]
      };
    } catch (e) { journal(`Corpus : ${cle} ignoré (${e.message})`); }
  }
  ecrireJSON(FICHIER_INDEX, index);
  return index;
}

// ---------- Recherche web ----------
class Abandon extends Error {}

// Requête JSON. Sur 429, attend le délai demandé (au plus 20 s) puis réessaie deux fois.
// Un quota épuisé pour la journée lève Abandon : la source est alors retirée pour cette analyse.
async function json(url, ua, entetes = {}) {
  for (let essai = 0; ; essai++) {
    const rep = await fetch(url, { headers: { 'User-Agent': ua, 'Accept': 'application/json', ...entetes }, signal: AbortSignal.timeout(15000) });
    const corps = await rep.text();
    let donnees = null;
    try { donnees = JSON.parse(corps); } catch { /* message de quota en texte brut, par exemple */ }
    if (/insufficient budget|daily budget/i.test(corps)) throw new Abandon('quota quotidien épuisé pour cette adresse IP');
    if (rep.status === 429 || (!donnees && /too many requests/i.test(corps))) {
      const attente = Number(rep.headers.get('retry-after')) || 4 * (essai + 1);
      if (essai >= 3 || attente > 90) throw new Abandon(`trop de requêtes (le service demande d'attendre ${attente} s)`);
      await pause(attente * 1000);
      continue;
    }
    if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
    if (!donnees) throw new Error(`réponse illisible : ${corps.slice(0, 80)}`);
    return donnees;
  }
}

const MOTS_OUTILS = new Set('le la les de des du un une et est en au aux dans par pour sur que qui ne pas plus a se ce sa son ses il elle on the of and to in is a for on that with as by'.split(' '));

// Fenêtre de n mots la plus distinctive : noms propres, mots longs, chiffres ; peu de mots-outils.
export function expressionCentrale(phrase, n = 8) {
  const ms = phrase.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) || [];
  if (ms.length < n) return null;
  const valeur = (m, i) => (MOTS_OUTILS.has(m.toLowerCase()) ? -1 : 0) + (m.length > 6 ? 1 : 0) + (i > 0 && /^\p{Lu}/u.test(m) ? 2 : 0) + (/\d/.test(m) ? 1 : 0);
  let meilleur = 0, score = -Infinity;
  for (let d = 0; d + n <= ms.length; d++) {
    const s = ms.slice(d, d + n).reduce((a, m, k) => a + valeur(m, d + k), 0);
    if (s > score) { score = s; meilleur = d; }
  }
  return ms.slice(meilleur, meilleur + n).join(' ').replace(/["”“]/g, '');
}

// Plusieurs expressions exactes par requête, reliées par OR (Wikipédia et HAL l'acceptent).
const enOR = lot => lot.map(x => `"${x}"`).join(' OR ');

const cachePages = new Map();
async function wikipedia(langue, lot, ua) {
  const api = `https://${langue}.wikipedia.org/w/api.php`;
  const d = await json(`${api}?action=query&list=search&srsearch=${encodeURIComponent(enOR(lot))}&srlimit=${Math.min(10, 2 * lot.length + 1)}&srwhat=text&format=json`, ua);
  const res = [];
  for (const r of d.query?.search || []) {
    const cle = `${langue}:${r.pageid}`;
    if (!cachePages.has(cle)) {
      const p = await json(`${api}?action=query&prop=extracts&explaintext=1&pageids=${r.pageid}&format=json`, ua);
      cachePages.set(cle, p.query?.pages?.[r.pageid]?.extract || '');
    }
    res.push({ id: 'wp:' + cle, titre: `${r.title} (Wikipédia ${langue})`, url: `https://${langue}.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`, texte: cachePages.get(cle), type: 'Wikipédia' });
  }
  return res;
}

export const CHERCHEURS = {
  'wikipedia-fr': { lot: 4, paralleles: 1, f: (lot, ua) => wikipedia('fr', lot, ua) },
  'wikipedia-en': { lot: 4, paralleles: 1, f: (lot, ua) => wikipedia('en', lot, ua) },
  openalex: {
    lot: 1, paralleles: 2,
    async f(lot, ua, cfg) {
      const cle = cfg.openalexCle ? `&api_key=${encodeURIComponent(cfg.openalexCle)}` : '';
      const d = await json(`https://api.openalex.org/works?search=${encodeURIComponent('"' + lot[0] + '"')}&per-page=3&select=id,title,doi,publication_year,abstract_inverted_index,authorships,primary_location${cle}`, ua);
      return (d.results || []).filter(r => r.abstract_inverted_index).map(r => {
        const pos = [];
        for (const [mot, l] of Object.entries(r.abstract_inverted_index)) for (const p of l) pos[p] = mot;
        return { id: 'openalex:' + r.id, titre: `${r.title} (${r.publication_year})`, url: r.doi || r.id, texte: (r.title || '') + '. ' + pos.join(' '), type: 'Résumé OpenAlex',
          meta: { titre: r.title, annee: r.publication_year, doi: (r.doi || '').replace('https://doi.org/', ''), url: r.doi || r.id, revue: r.primary_location?.source?.display_name || '', auteurs: (r.authorships || []).map(a => decouperNom(a.author?.display_name)).filter(Boolean) } };
      });
    }
  },
  theses: { lot: 4, paralleles: 2, f: (lot, ua) => theses(lot, ua) },
  core: { lot: 4, paralleles: 1, cle: 'coreCle', f: (lot, ua, cfg) => core(lot, ua, cfg) },
  hal: {
    lot: 6, paralleles: 3,
    async f(lot, ua) {
      const d = await json(`https://api.archives-ouvertes.fr/search/?q=${encodeURIComponent(enOR(lot))}&fl=docid,title_s,uri_s,abstract_s,producedDateY_i,authFullName_s,journalTitle_s,doiId_s&rows=${2 * lot.length}&wt=json`, ua);
      return (d.response?.docs || []).filter(r => r.abstract_s).map(r => ({
        id: 'hal:' + r.docid, titre: `${(r.title_s || [''])[0]} (${r.producedDateY_i || 's.d.'})`, url: r.uri_s,
        texte: (r.title_s || []).join('. ') + '. ' + (r.abstract_s || []).join(' '), type: 'Résumé HAL',
        meta: { titre: (r.title_s || [''])[0], annee: r.producedDateY_i, url: r.uri_s, doi: r.doiId_s || '', revue: r.journalTitle_s || '', auteurs: (r.authFullName_s || []).map(decouperNom).filter(Boolean) }
      }));
    }
  }
};

// theses.fr : recherche dans les notices de thèses françaises soutenues, puis lecture des résumés (fr, en).
const cacheTheses = new Map();
async function theses(lot, ua) {
  const d = await json(`https://theses.fr/api/v1/theses/recherche/?q=${encodeURIComponent(enOR(lot))}&nombre=${2 * lot.length}`, ua);
  const res = [];
  for (const t of d.theses || []) {
    if (!cacheTheses.has(t.id)) cacheTheses.set(t.id, await json(`https://theses.fr/api/v1/theses/these/${encodeURIComponent(t.id)}`, ua).catch(() => null));
    const f = cacheTheses.get(t.id);
    const resumes = [f?.resumes?.fr, f?.resumes?.en].filter(Boolean);
    if (!resumes.length) continue;
    const annee = Number((t.dateSoutenance || '').slice(-4)) || null;
    res.push({ id: 'theses:' + t.id, titre: `${t.titrePrincipal} (thèse, ${annee || 's.d.'})`, url: `https://theses.fr/${t.id}`, type: 'Résumé de thèse (theses.fr)',
      texte: [f.titres?.fr, f.titres?.en, ...resumes].filter(Boolean).join('. '),
      meta: { type: 'these', titre: t.titrePrincipal, annee, url: `https://theses.fr/${t.id}`, editeur: t.etabSoutenanceN || '', auteurs: (t.auteurs || []).map(a => ({ nom: a.nom, prenom: a.prenom })) } });
  }
  return res;
}

// CORE : agrégateur de dépôts en libre accès (HAL, OpenEdition, dépôts universitaires du monde entier)
// qui fournit le TEXTE INTÉGRAL. Clé gratuite obligatoire (core.ac.uk/services/api).
async function core(lot, ua, cfg) {
  const d = await json(`https://api.core.ac.uk/v3/search/works?q=${encodeURIComponent(enOR(lot))}&limit=${2 * lot.length}`, ua, { Authorization: `Bearer ${cfg.coreCle}` });
  return (d.results || []).filter(r => r.fullText || r.abstract).map(r => ({
    id: 'core:' + r.id, titre: `${r.title} (${r.yearPublished || 's.d.'})`, url: r.doi ? `https://doi.org/${r.doi}` : (r.downloadUrl || `https://core.ac.uk/works/${r.id}`),
    type: r.fullText ? 'Texte intégral (CORE)' : 'Résumé (CORE)', texte: (r.title || '') + '. ' + (r.fullText || r.abstract).slice(0, 400000),
    meta: { titre: r.title, annee: r.yearPublished, doi: r.doi || '', url: r.doi ? `https://doi.org/${r.doi}` : r.downloadUrl, revue: r.journals?.[0]?.title || r.publisher || '', auteurs: (r.authors || []).map(a => decouperNom(a.name)).filter(Boolean) }
  }));
}
// Phrases candidates : toute la prose, hors citations, bibliographie et phrases à référence.
export function phrasesCandidates(texte, finProse, zonesCitations) {
  return phrases(texte.slice(0, finProse)).filter(p => {
    const n = compterMots(p.texte);
    return n >= 12 && n <= 80 && !dansZones(p.debut, zonesCitations) && !/https?:|\d{4}[a-z]?\)/.test(p.texte);
  });
}

// Ordre « intercalé » : 0, n/2, n/4, 3n/4... Si le temps manque, ce qui a été testé reste réparti sur tout le document.
export function ordreIntercale(n) {
  const vus = new Uint8Array(n), ordre = [];
  for (let pas = 1 << Math.ceil(Math.log2(Math.max(1, n))); pas >= 1; pas >>= 1) {
    for (let i = 0; i < n; i += pas) if (!vus[i]) { vus[i] = 1; ordre.push(i); }
  }
  return ordre;
}

export async function sourcesWeb(texte, finProse, zonesCitations, { journal = () => {}, approfondi = false } = {}) {
  const cfg = config().web;
  if (!cfg?.actif) return { sources: [], requetes: 0, erreurs: [], phrasesTestees: 0, phrasesCandidates: 0 };
  const cand = phrasesCandidates(texte, finProse, zonesCitations);
  const max = approfondi ? (cfg.phrasesMaxApprofondi ?? 3000) : (cfg.phrasesMax ?? 400);
  const duree = 1000 * (approfondi ? (cfg.dureeMaxApprofondiSecondes ?? 1800) : (cfg.dureeMaxSecondes ?? 240));
  const choix = ordreIntercale(cand.length).slice(0, max).map(i => cand[i]);
  const expressions = [...new Set(choix.map(c => expressionCentrale(c.texte)).filter(Boolean))];
  const finLimite = Date.now() + duree;
  const sources = new Map(); const erreurs = []; const bilanSources = {};
  let requetes = 0;

  journal(`Recherche web : ${expressions.length} phrases à tester sur ${cand.length} candidates, ${cfg.sources.length} sources, ${Math.round(duree / 1000)} s au plus`);
  const inactives = [];
  for (const nom of cfg.sources) if (CHERCHEURS[nom]?.cle && !cfg[CHERCHEURS[nom].cle]) inactives.push(`${nom} : non consulté, clé gratuite absente (config.json, web.${CHERCHEURS[nom].cle})`);
  await Promise.all(cfg.sources.filter(n => CHERCHEURS[n] && !(CHERCHEURS[n].cle && !cfg[CHERCHEURS[n].cle])).map(async nom => {
    const ch = CHERCHEURS[nom];
    const lot = cfg.lots?.[nom] ?? ch.lot;
    const lots = [];
    for (let i = 0; i < expressions.length; i += lot) lots.push(expressions.slice(i, i + lot));
    const etat = { testees: 0, trouvees: 0, echecs: 0, abandon: null };
    bilanSources[nom] = etat;
    let suivant = 0, echecsSuite = 0;
    const travailleur = async () => {
      while (suivant < lots.length && !etat.abandon) {
        if (Date.now() > finLimite) { etat.abandon = etat.abandon || 'temps imparti écoulé'; break; }
        const l = lots[suivant++];
        try {
          requetes++;
          const res = await ch.f(l, cfg.userAgent, cfg);
          for (const s of res) if (s.texte && !sources.has(s.id)) { sources.set(s.id, s); etat.trouvees++; }
          etat.testees += l.length; echecsSuite = 0;
        } catch (e) {
          etat.echecs++;
          if (e instanceof Abandon) { etat.abandon = e.message; break; }
          if (++echecsSuite >= 5) { etat.abandon = `5 échecs de suite (${e.message})`; break; }
          await pause(1500);
        }
        if (requetes % 25 === 0) journal(`Recherche web : ${requetes} requêtes, ${sources.size} sources retenues`);
        await pause(cfg.pauseMs ?? 150);
      }
    };
    await Promise.all(Array.from({ length: cfg.paralleles?.[nom] ?? ch.paralleles }, travailleur));
    if (etat.abandon) erreurs.push(`${nom} : arrêt après ${etat.testees} phrases sur ${expressions.length} (${etat.abandon})`);
  }));
  const testeesMin = Math.min(...Object.values(bilanSources).map(b => b.testees), expressions.length);
  return {
    sources: [...sources.values()], requetes, erreurs, inactives, parSource: bilanSources,
    phrasesCandidates: cand.length, phrasesTestees: expressions.length, phrasesTesteesToutesSources: testeesMin
  };
}

// ---------- Comparaison ----------
export function comparer(texte, sourcesTexte, indexCorpus, { zonesCitations = [], finProse = texte.length } = {}) {
  const cfg = config().similarite;
  const kR = cfg.kReformulation || 2;
  const listeMots = mots(texte);
  const norm = listeMots.map(m => m.norm);
  const hs = kgrammes(norm, cfg.k);
  const pleins = motsPleins(listeMots);
  const hsR = kgrammes(pleins.map(x => x.r), kR);

  // Tables empreinte -> sources (copie exacte, reformulation).
  const table = new Map(), tableR = new Map();
  const infos = [];
  const inserer = (t, empreintes, id) => { for (const h of empreintes) { const l = t.get(h); if (l) { if (l[l.length - 1] !== id) l.push(id); } else t.set(h, [id]); } };
  const ajouterSource = (info, e, eR) => { const id = infos.push(info) - 1; inserer(table, e, id); if (eR) inserer(tableR, eR, id); };
  for (const [nom, d] of Object.entries(indexCorpus?.documents || {})) ajouterSource({ titre: nom, url: null, type: 'Corpus local' }, d.empreintes, d.empreintesR);
  // Sources web : courtes, donc toutes les empreintes sont gardées (fenêtre 1).
  for (const s of sourcesTexte) ajouterSource({ titre: s.titre, url: s.url, type: s.type, meta: s.meta || (s.type === 'Wikipédia' ? { type: 'Wikipédia', titre: s.titre.replace(/ \(Wikipédia \w+\)$/, ''), url: s.url } : null) }, empreintesTexte(s.texte, cfg, 1), empreintesReformulation(s.texte, cfg, 1));

  // Passe 1 : copie exacte, mot par mot.
  const couvert = new Int32Array(listeMots.length).fill(-1);
  for (let i = 0; i < hs.length; i++) {
    const l = table.get(hs[i]);
    if (!l) continue;
    for (let j = i; j < i + cfg.k; j++) if (couvert[j] === -1) couvert[j] = l[0];
  }
  // Passe 2 : reformulation, par « graines et extension ». Chaque paire de mots pleins consécutifs
  // retrouvée dans une source est une graine ; une zone est retenue quand au moins 4 graines
  // d'une même source se suivent avec des trous de 4 mots pleins au plus et couvrent au moins
  // 40 % de la zone. Cela tolère des mots ajoutés, retirés ou remplacés au milieu d'une phrase copiée.
  const reform = new Int32Array(listeMots.length).fill(-1);
  const graines = new Map();
  for (let p = 0; p < hsR.length; p++) {
    const l = tableR.get(hsR[p]);
    if (!l || l.length > 10) continue; // paire trop banale (présente dans plus de 10 sources)
    for (const id of l) { const g = graines.get(id); if (g) g.push(p); else graines.set(id, [p]); }
  }
  const ECART = 4, MIN_GRAINES = 4, DENSITE = 0.4;
  for (const [id, pos] of graines) {
    let debut = pos[0], dernier = pos[0], n = 1;
    const fermer = () => {
      if (n >= MIN_GRAINES && n / (dernier - debut + 1) >= DENSITE) {
        for (let j = pleins[debut].i; j <= pleins[dernier + kR - 1].i; j++) if (couvert[j] === -1 && reform[j] === -1) reform[j] = id;
      }
    };
    for (let x = 1; x < pos.length; x++) {
      if (pos[x] - dernier <= ECART) { dernier = pos[x]; n++; }
      else { fermer(); debut = dernier = pos[x]; n = 1; }
    }
    fermer();
  }

  const estPlein = new Uint8Array(listeMots.length); for (const x of pleins) estPlein[x.i] = 1;
  const passages = [];
  const regrouper = (tab, reformulation) => {
    for (let i = 0; i < tab.length;) {
      if (tab[i] === -1) { i++; continue; }
      let j = i; while (j + 1 < tab.length && tab[j + 1] !== -1) j++;
      const n = j - i + 1;
      // Reformulation : au moins kR + 1 mots pleins communs, pour éviter les rencontres fortuites.
      const pleinsOk = !reformulation || estPlein.slice(i, j + 1).reduce((a, x) => a + x, 0) >= 5;
      if (n >= cfg.motsMinParCorrespondance && pleinsOk) {
        const ids = {}; for (let x = i; x <= j; x++) ids[tab[x]] = (ids[tab[x]] || 0) + 1;
        const src = Number(Object.entries(ids).sort((a, b) => b[1] - a[1])[0][0]);
        passages.push({ debut: listeMots[i].debut, fin: listeMots[j].fin, mots: n, source: src, reformulation });
      }
      i = j + 1;
    }
  };
  regrouper(couvert, false);
  regrouper(reform, true);
  passages.sort((a, b) => a.debut - b.debut);

  const total = listeMots.length;
  let brut = 0, horsCitBiblio = 0, motsReform = 0;
  const parSource = {};
  for (const p of passages) {
    p.citation = dansZones(p.debut, zonesCitations);
    p.bibliographie = p.debut >= finProse;
    brut += p.mots;
    if (p.reformulation) motsReform += p.mots;
    if (!p.citation && !p.bibliographie) horsCitBiblio += p.mots;
    parSource[p.source] = (parSource[p.source] || 0) + p.mots;
  }
  const sources = Object.entries(parSource).map(([id, n]) => ({ ...infos[id], id: Number(id), mots: n, pourcentage: (100 * n) / total }))
    .sort((a, b) => b.mots - a.mots);
  return {
    tauxSimilarite: total ? (100 * brut) / total : 0,
    tauxHorsCitationsBiblio: total ? (100 * horsCitBiblio) / total : 0,
    tauxReformulation: total ? (100 * motsReform) / total : 0,
    motsTotal: total, passages, sources, sourcesInfos: infos,
    sourcesComparees: infos.length
  };
}

export async function archiverSoumission(nom, texte) {
  const d = chemin(config().similarite.dossierCorpus || 'corpus', 'archives');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${Date.now()}-${nom.replace(/[^\w.-]+/g, '_')}.txt`), texte, 'utf8');
}
