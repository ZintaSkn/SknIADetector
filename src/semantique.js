// Similitude de SENS, indépendante de la langue : retrouve une phrase traduite d'une source
// (anglais -> français par exemple) ou paraphrasée en profondeur, que les empreintes ne voient pas.
// Modèle local : paraphrase-multilingual-MiniLM-L12-v2 (50 langues, Apache-2.0), version quantifiée
// de 118 Mo, téléchargée une fois depuis Hugging Face puis utilisée hors ligne.
// Chaque phrase devient un vecteur de 384 nombres ; deux phrases de même sens ont des vecteurs proches
// (cosinus proche de 1), quelle que soit leur langue.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { phrases, compterMots, dansZones } from './texte.js';
import { config, DATA, lireJSON, ecrireJSON, chemin, pause } from './config.js';
import { ordreIntercale } from './similarite.js';

export const MODELE = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const FICHIERS = [
  { nom: 'config.json' }, { nom: 'tokenizer.json' }, { nom: 'tokenizer_config.json' },
  { nom: 'onnx/model_quantized.onnx', sha256: '66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc' }
];

// Dossier court par défaut : le moteur ONNX refuse les chemins Windows de plus de 260 caractères.
// La version Windows embarque le modèle dans son dossier « modeles ».
export function dossierModeles() {
  const local = chemin('modeles');
  return config().semantique?.dossierModeles || (fs.existsSync(path.join(local, MODELE)) ? local : path.join(os.homedir(), '.sknia', 'modeles'));
}

export function modelePresent() {
  return FICHIERS.every(f => fs.existsSync(path.join(dossierModeles(), MODELE, f.nom)));
}

// Téléchargement avec reprise (en-tête Range) : les connexions instables coupent souvent les gros fichiers.
export async function telechargerModele(journal = () => {}) {
  const base = path.join(dossierModeles(), MODELE);
  for (const f of FICHIERS) {
    const cible = path.join(base, f.nom);
    if (fs.existsSync(cible)) continue;
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    const partiel = cible + '.partiel';
    const url = `https://huggingface.co/${MODELE}/resolve/main/${f.nom}`;
    for (let essai = 0; ; essai++) {
      const deja = fs.existsSync(partiel) ? fs.statSync(partiel).size : 0;
      journal(`Modèle multilingue : téléchargement de ${f.nom}${deja ? ` (reprise à ${Math.round(deja / 1e6)} Mo)` : ''}`);
      try {
        const rep = await fetch(url, { headers: deja ? { Range: `bytes=${deja}-` } : {}, redirect: 'follow' });
        if (rep.status === 416) break; // déjà complet
        if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
        const flux = fs.createWriteStream(partiel, { flags: deja && rep.status === 206 ? 'a' : 'w' });
        for await (const morceau of rep.body) flux.write(morceau);
        await new Promise((ok, ko) => flux.end(e => (e ? ko(e) : ok())));
        break;
      } catch (e) {
        if (essai >= 8) throw new Error(`téléchargement du modèle impossible (${e.message})`);
        await pause(2000 * (essai + 1));
      }
    }
    if (f.sha256) {
      const h = crypto.createHash('sha256').update(fs.readFileSync(partiel)).digest('hex');
      if (h !== f.sha256) { fs.rmSync(partiel); throw new Error(`fichier ${f.nom} corrompu (empreinte SHA-256 inattendue), supprimé`); }
    }
    fs.renameSync(partiel, cible);
  }
}

let encodeurCharge = null;
async function encodeur() {
  if (!encodeurCharge) {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.localModelPath = dossierModeles();
    env.allowRemoteModels = false;
    encodeurCharge = await pipeline('feature-extraction', MODELE, { dtype: 'q8' });
  }
  return encodeurCharge;
}

// Vecteurs normalisés, rangés bout à bout dans un Float32Array (n x 384).
export async function encoder(textes, journal = () => {}) {
  const f = await encodeur();
  const D = 384, res = new Float32Array(textes.length * D);
  for (let i = 0; i < textes.length; i += 64) {
    const t = await f(textes.slice(i, i + 64), { pooling: 'mean', normalize: true });
    res.set(t.data, i * D);
    if (i && i % 1024 === 0) journal(`Similitude de sens : ${i} phrases encodées sur ${textes.length}`);
  }
  return res;
}

const MOTS_FR = new Set('le la les des du une est et en dans pour que qui sur par au aux ces cette sont pas plus ne se'.split(' '));
const MOTS_EN = new Set('the of and to in is that for with as on are by this be from an which was were it its have'.split(' '));
export function langue(t) {
  let fr = 0, en = 0;
  for (const m of t.toLowerCase().match(/\p{L}+/gu) || []) { if (MOTS_FR.has(m)) fr++; if (MOTS_EN.has(m)) en++; }
  return fr === en ? 'autre' : fr > en ? 'fr' : 'en';
}

export function phrasesSource(texte, min = 10, max = 80) {
  return phrases(texte).map(p => p.texte).filter(p => { const n = compterMots(p); return n >= min && n <= max; });
}

// ---------- Sources supplémentaires pour les traductions ----------
const UA = () => config().web?.userAgent || 'SknIADetector';
async function jsonWeb(url) {
  for (let essai = 0; ; essai++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA(), Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (r.status === 429 && essai < 2) { await pause(4000 * (essai + 1)); continue; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (essai >= 2) throw e; await pause(1500); }
  }
}
async function extraitWikipedia(langueWp, pageid) {
  const p = await jsonWeb(`https://${langueWp}.wikipedia.org/w/api.php?action=query&prop=extracts|info&inprop=url&explaintext=1&pageids=${pageid}&format=json`);
  const page = p.query?.pages?.[pageid];
  return page?.extract ? { id: `wp:${langueWp}:${pageid}`, titre: `${page.title} (Wikipédia ${langueWp})`, url: page.fullurl, texte: page.extract, type: 'Wikipédia',
    meta: { type: 'Wikipédia', titre: page.title, url: page.fullurl } } : null;
}

// Pages anglaises équivalentes aux pages Wikipédia françaises déjà retrouvées, et pages anglaises
// retrouvées par les noms propres, sigles et nombres des phrases (identiques d'une langue à l'autre).
export async function sourcesTraduction(texteProse, sourcesWeb, { max = 40, journal = () => {} } = {}) {
  const res = new Map();
  const fr = sourcesWeb.filter(s => s.id?.startsWith('wp:fr:')).map(s => s.id.split(':')[2]).slice(0, 15);
  for (let i = 0; i < fr.length; i += 10) {
    try {
      const d = await jsonWeb(`https://fr.wikipedia.org/w/api.php?action=query&prop=langlinks&lllang=en&pageids=${fr.slice(i, i + 10).join('|')}&format=json`);
      for (const p of Object.values(d.query?.pages || {})) {
        const titre = p.langlinks?.[0]?.['*'];
        if (!titre) continue;
        const q = await jsonWeb(`https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titre)}&format=json`);
        const id = Object.keys(q.query?.pages || {})[0];
        if (id && id !== '-1' && !res.has(id)) { const s = await extraitWikipedia('en', id); if (s) res.set(id, s); }
      }
    } catch (e) { journal(`Traductions : liens interlangues indisponibles (${e.message})`); }
  }
  const ph = phrasesSource(texteProse, 12, 80);
  const choix = ordreIntercale(ph.length).map(i => ph[i]);
  let requetes = 0;
  for (const p of choix) {
    if (requetes >= max) break;
    const ent = [...new Set((p.match(/(?<!^)(?<![.!?]\s)\b(?:\p{Lu}[\p{L}-]{2,}|[A-Z]{2,}\d*|\d{3,})\b/gu) || []))].slice(0, 5);
    if (ent.length < 3) continue;
    requetes++;
    try {
      const d = await jsonWeb(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(ent.join(' '))}&srlimit=2&format=json`);
      for (const r of d.query?.search || []) if (!res.has(String(r.pageid))) { const s = await extraitWikipedia('en', r.pageid); if (s) res.set(String(r.pageid), s); }
    } catch { /* requête suivante */ }
    await pause(150);
  }
  journal(`Traductions : ${res.size} pages Wikipédia en anglais à comparer`);
  return [...res.values()];
}

// ---------- Corpus local : phrases et vecteurs mis en cache ----------
const FICHIER_SEM = path.join(DATA, 'index-semantique.json');
const versB64 = v => Buffer.from(Int8Array.from(v, x => Math.max(-127, Math.min(127, Math.round(x * 127)))).buffer).toString('base64');
// Buffer.from peut renvoyer une vue sur une mémoire partagée : lire seulement ses propres octets.
const depuisB64 = b => { const o = Buffer.from(b, 'base64'); return Float32Array.from(new Int8Array(o.buffer, o.byteOffset, o.length), x => x / 127); };

export async function corpusSemantique(journal = () => {}) {
  const { extraire, EXTENSIONS } = await import('./extraction.js');
  const dossier = chemin(config().similarite?.dossierCorpus || 'corpus');
  const ancien = lireJSON(FICHIER_SEM, { documents: {} });
  const index = { modele: MODELE, documents: {} };
  const lister = d => !fs.existsSync(d) ? [] : fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? lister(path.join(d, e.name)) : EXTENSIONS.includes(path.extname(e.name).toLowerCase()) ? [path.join(d, e.name)] : []);
  for (const f of lister(dossier)) {
    const st = fs.statSync(f), cle = path.relative(dossier, f), prec = ancien.documents?.[cle];
    if (ancien.modele === MODELE && prec && prec.taille === st.size && prec.modifie === st.mtimeMs) { index.documents[cle] = prec; continue; }
    try {
      journal(`Similitude de sens : encodage du corpus, ${cle}`);
      const ph = phrasesSource((await extraire(f)).texte).slice(0, 20000);
      const v = await encoder(ph);
      index.documents[cle] = { taille: st.size, modifie: st.mtimeMs, phrases: ph, vecteurs: ph.map((_, i) => versB64(v.subarray(i * 384, (i + 1) * 384))) };
    } catch (e) { journal(`Similitude de sens : ${cle} ignoré (${e.message})`); }
  }
  ecrireJSON(FICHIER_SEM, index);
  return index;
}

// ---------- Comparaison ----------
// passagesExistants : passages déjà trouvés par les empreintes (ils ne sont pas recomptés).
export async function similitudeSens(texte, finProse, zonesCitations, sourcesTexte, passagesExistants = [], { approfondi = false, journal = () => {} } = {}) {
  const cfg = config().semantique || {};
  const seuilTrad = cfg.seuilTraduction ?? 0.8, seuilPara = cfg.seuilParaphrase ?? 0.85;
  const maxDoc = approfondi ? (cfg.phrasesDocumentApprofondi ?? 8000) : (cfg.phrasesDocument ?? 2500);
  const maxSrc = cfg.phrasesSourcesMax ?? 30000;
  // Phrases du document hors citations, hors passages déjà retrouvés.
  const couvert = passagesExistants.map(p => [p.debut, p.fin]).sort((a, b) => a[0] - b[0]);
  const docPh = phrases(texte.slice(0, finProse)).filter(p => { const n = compterMots(p.texte); return n >= 10 && n <= 80 && !dansZones(p.debut, zonesCitations) && !dansZones(p.debut, couvert); });
  const choix = ordreIntercale(docPh.length).slice(0, maxDoc).sort((a, b) => a - b).map(i => docPh[i]);
  // Phrases des sources : web (dont pages anglaises) et corpus local.
  const src = [];
  for (const [id, s] of sourcesTexte.entries()) for (const p of phrasesSource(s.texte)) src.push({ id, texte: p });
  const corpus = cfg.corpus === false ? { documents: {} } : await corpusSemantique(journal);
  const corpusInfos = Object.keys(corpus.documents).map(nom => ({ titre: nom, url: null, type: 'Corpus local' }));
  const srcListe = src.slice(0, maxSrc);
  if (!choix.length || (!srcListe.length && !corpusInfos.length)) return { actif: true, passages: [], phrasesComparees: choix.length, phrasesSources: 0, sources: [] };
  journal(`Similitude de sens : ${choix.length} phrases du document, ${srcListe.length} phrases de sources web, ${corpusInfos.length} document(s) du corpus`);
  const vd = await encoder(choix.map(p => p.texte), journal);
  const vs = await encoder(srcListe.map(p => p.texte), journal);
  // Vecteurs du corpus (déjà encodés), à la suite des sources web.
  const corpusPh = [];
  Object.values(corpus.documents).forEach((d, k) => d.phrases.forEach((p, i) => corpusPh.push({ corpus: k, texte: p, v: d.vecteurs[i] })));
  const nS = srcListe.length + corpusPh.length, D = 384;
  const tous = new Float32Array(nS * D); tous.set(vs, 0);
  corpusPh.forEach((p, i) => tous.set(depuisB64(p.v), (srcListe.length + i) * D));
  const cleDe = b => b < srcListe.length ? 'w' + srcListe[b].id : 'c' + corpusPh[b - srcListe.length].corpus;
  const parCle = new Map();
  for (let b = 0; b < nS; b++) { const k = cleDe(b); const l = parCle.get(k); if (l) l.push(b); else parCle.set(k, [b]); }
  const meilleure = (V, o, indices) => {
    let m = -1, sc = -1;
    for (const b of indices) { let s = 0; const q = b * D; for (let j = 0; j < D; j++) s += V[o + j] * tous[q + j]; if (s > sc) { sc = s; m = b; } }
    return [m, sc];
  };
  const tousIdx = Array.from({ length: nS }, (_, b) => b);
  const seuilDe = (t, b) => langue(t) !== langue(b < srcListe.length ? srcListe[b].texte : corpusPh[b - srcListe.length].texte) ? seuilTrad : seuilPara;
  // Passe 1 : meilleure phrase source de chaque phrase échantillonnée.
  const candidats = new Map(); // index dans docPh -> { b, score }
  const indexDoc = new Map(docPh.map((p, i) => [p, i]));
  for (let a = 0; a < choix.length; a++) {
    const [b, score] = meilleure(vd, a * D, tousIdx);
    if (b >= 0 && score >= seuilDe(choix[a].texte, b)) candidats.set(indexDoc.get(choix[a]), { b, score });
    if (a && a % 500 === 0) journal(`Similitude de sens : ${a} phrases comparées sur ${choix.length}`);
  }
  // Passe 2 : une correspondance ne compte que si une phrase voisine (3 phrases au plus) correspond
  // à la MÊME source. Les voisines non échantillonnées sont encodées et comparées à cette source seulement.
  const retenus = new Map(), isoles = [];
  for (const [i, c] of candidats) {
    const cle = cleDe(c.b);
    let voisine = false;
    for (let d = -3; d <= 3 && !voisine; d++) {
      const k = i + d;
      if (d === 0 || k < 0 || k >= docPh.length) continue;
      const cv = candidats.get(k);
      if (cv) { voisine = cleDe(cv.b) === cle; continue; }
      const [vb, vs2] = meilleure(await encoder([docPh[k].texte]), 0, parCle.get(cle));
      if (vb >= 0 && vs2 >= seuilDe(docPh[k].texte, vb)) { voisine = true; retenus.set(k, { b: vb, score: vs2 }); }
    }
    if (voisine) retenus.set(i, c); else isoles.push(i);
  }
  const versPassage = (i, c) => {
    const cible = c.b < srcListe.length ? srcListe[c.b] : corpusPh[c.b - srcListe.length];
    const traduction = langue(docPh[i].texte) !== langue(cible.texte);
    return { debut: docPh[i].debut, fin: docPh[i].fin, mots: compterMots(docPh[i].texte), score: c.score, type: traduction ? 'traduction' : 'paraphrase', phraseSource: cible.texte.slice(0, 400),
      source: cible.id !== undefined ? { ...sourcesTexte[cible.id], texte: undefined } : corpusInfos[cible.corpus] };
  };
  const passages = [...retenus].sort((x, y) => x[0] - y[0]).map(([i, c]) => versPassage(i, c));
  const rapprochementsIsoles = isoles.map(i => versPassage(i, candidats.get(i)));
  // Sources regroupées.
  const parSource = new Map();
  for (const p of passages) { const k = p.source.titre; const e = parSource.get(k) || { titre: k, url: p.source.url, type: p.source.type, meta: p.source.meta, mots: 0, traductions: 0, paraphrases: 0 }; e.mots += p.mots; e[p.type === 'traduction' ? 'traductions' : 'paraphrases']++; parSource.set(k, e); }
  return { actif: true, passages, rapprochementsIsoles, phrasesComparees: choix.length, phrasesDocument: docPh.length, phrasesSources: nS, sources: [...parSource.values()].sort((a, b) => b.mots - a.mots) };
}
