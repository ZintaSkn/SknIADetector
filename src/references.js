// Vérification des références bibliographiques.
// 1. Découpe la bibliographie en références.
// 2. Cherche chacune dans Crossref (articles, livres, chapitres), HAL et OpenLibrary (livres) ;
//    un DOI est vérifié auprès de doi.org, qui couvre tous les organismes (Crossref, DataCite...).
// 3. Une référence est « confirmée » si le titre trouvé figure dans la référence et que l'année concorde.
// 4. Contrôle aussi la cohérence entre les citations du texte (Auteur, année) et la bibliographie.
import { sansAccents, normaliserMot } from './texte.js';
import { config, pause } from './config.js';
import { apa, iso690, decouperNom } from './citations.js';

const RE_ANNEE = /\b(1[5-9]\d\d|20[0-4]\d)[a-z]?\b/;
const RE_DOI = /\b10\.\d{4,9}\/[^\s"<>«»]+/i;
const FIN_BIBLIO = /^[ \t]*(?:\d+[.)]?\s*)?(annexes?|table des mati[èe]res|liste des (?:tableaux|figures|sigles|annexes)|glossaire|index|appendi(?:x|ces))\b/imu;
const MOTS_VIDES = new Set('les des une dans pour par sur avec aux est sont que qui the and for with from into über und der die das del los las une son ses leur leurs entre comme plus cette ces ont été'.split(' '));

const motsPleins = s => sansAccents(String(s).toLowerCase()).match(/[\p{L}\p{N}]{3,}/gu)?.filter(m => !MOTS_VIDES.has(m)) || [];

// Découpe la section bibliographique en références (une par paragraphe, lignes de suite recollées).
export function extraireReferences(texte, debut) {
  if (debut < 0) return [];
  let section = texte.slice(debut);
  section = section.slice(section.indexOf('\n') + 1);
  const fin = section.search(FIN_BIBLIO);
  if (fin > 0) section = section.slice(0, fin);
  const lignes = section.split('\n').map(l => l.trim());
  const debutRef = /^(\[\d+\]|\d+[.)]\s|[-•–]\s|[\p{Lu}][\p{L}'’ -]{1,40},\s|[\p{Lu}]{2,}[\p{Lu}'’ -]*[,.]|[\p{Lu}][\p{L}'’-]+ [\p{Lu}]\.)/u;
  const refs = [];
  let pos = debut + texte.slice(debut).indexOf('\n') + 1;
  for (const l of lignes) {
    const ici = pos; pos += l.length + 1;
    if (!l) continue;
    const prec = refs[refs.length - 1];
    if (prec && !debutRef.test(l) && !/[.)]$/.test(prec.texte)) { prec.texte += ' ' + l; continue; }
    refs.push({ texte: l, debut: ici });
  }
  return refs.filter(r => RE_ANNEE.test(r.texte) && r.texte.split(/\s+/).length >= 4 && r.texte.length < 1200).map(r => analyserReference(r));
}

export function analyserReference(r) {
  const t = r.texte.replace(/^(\[\d+\]|\d+[.)]|[-•–])\s*/, '');
  const doi = (t.match(RE_DOI)?.[0] || '').replace(/[.,;)\]]+$/, '');
  const annee = Number(t.match(RE_ANNEE)?.[1]) || null;
  const premierAuteur = (t.match(/^([\p{L}'’-]+(?:\s+(?:de|du|van|von|da|le|la|ben|el)\s+[\p{L}'’-]+)?)/iu)?.[1] || '').replace(/[,.]$/, '');
  // Titre probable : après « (année). » (APA), sinon deuxième segment séparé par un point (ISO 690).
  const apaT = t.match(/\(\s*(?:1[5-9]\d\d|20[0-4]\d)[a-z]?\s*\)\.?\s*(.+?)[.?!](?:\s|$)/u)?.[1];
  const titre = (apaT || t.split(/\.\s+/)[1] || '').replace(/^[«"“\s]+|[»"”\s]+$/g, '').trim();
  return { ...r, texte: t, doi, annee, premierAuteur, titre };
}

// Part des mots pleins du titre trouvé qui figurent dans la référence citée.
function recouvrement(titreTrouve, reference) {
  const t = motsPleins(titreTrouve);
  if (!t.length) return 0;
  const ref = new Set(motsPleins(reference));
  return t.filter(m => ref.has(m)).length / t.length;
}

async function json(url, ua) {
  for (let essai = 0; essai < 3; essai++) {
    const rep = await fetch(url, { headers: { 'User-Agent': ua, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (rep.status === 429 || rep.status === 503) { await pause(3000 * (essai + 1)); continue; }
    if (rep.status === 404) return null;
    if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
    return rep.json();
  }
  throw new Error('trop de requêtes');
}

const metaCrossref = it => ({
  auteurs: (it.author || []).map(a => ({ nom: a.family || a.name || '', prenom: a.given || '' })).filter(a => a.nom),
  annee: it.issued?.['date-parts']?.[0]?.[0] || it.published?.['date-parts']?.[0]?.[0] || null,
  titre: (it.title || [])[0] || '', revue: (it['container-title'] || [])[0] || '',
  volume: it.volume || '', numero: it.issue || '', pages: it.page || '', editeur: it.publisher || '', doi: it.DOI || '', type: it.type
});

const BASES = {
  async crossref(ref, ua) {
    const q = ref.texte.replace(RE_DOI, '').slice(0, 400);
    const d = await json(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(q)}&rows=3&select=DOI,title,author,issued,published,container-title,volume,issue,page,publisher,type`, ua);
    return (d?.message?.items || []).map(metaCrossref);
  },
  async hal(ref, ua) {
    const q = motsPleins(ref.texte.replace(RE_DOI, '')).slice(0, 14).join(' ');
    if (!q) return [];
    const d = await json(`https://api.archives-ouvertes.fr/search/?q=${encodeURIComponent(q)}&fl=title_s,authFullName_s,producedDateY_i,journalTitle_s,doiId_s,uri_s&rows=3&wt=json`, ua);
    return (d?.response?.docs || []).map(x => ({ auteurs: (x.authFullName_s || []).map(decouperNom).filter(Boolean), annee: x.producedDateY_i, titre: (x.title_s || [''])[0], revue: x.journalTitle_s || '', doi: x.doiId_s || '', url: x.uri_s }));
  },
  async openlibrary(ref, ua) {
    // Les sous-titres varient d'une édition à l'autre : auteur + deux premiers mots pleins du titre.
    const titre = motsPleins(ref.titre).slice(0, 2).join(' ');
    if (!titre) return [];
    const d = await json(`https://openlibrary.org/search.json?q=${encodeURIComponent((ref.premierAuteur || '') + ' ' + titre)}&limit=5&fields=title,author_name,first_publish_year,publish_year,publisher`, ua);
    return (d?.docs || []).map(x => ({ auteurs: (x.author_name || []).filter(n => !n.includes(' - ')).map(decouperNom).filter(Boolean), annee: x.first_publish_year, anneesEdition: x.publish_year || [], titre: x.title || '', editeur: (x.publisher || [])[0] || '' }));
  }
};

function evaluer(ref, cand, base) {
  const rec = recouvrement(cand.titre, ref.texte);
  if (rec < 0.75) return null;
  const nomRef = sansAccents((ref.premierAuteur || '').toLowerCase());
  const auteurOk = !nomRef || !cand.auteurs?.length || cand.auteurs.some(a => sansAccents(a.nom.toLowerCase()).includes(nomRef) || nomRef.includes(sansAccents(a.nom.toLowerCase())));
  const annees = [cand.annee, ...(cand.anneesEdition || [])].filter(Boolean);
  const anneeOk = !ref.annee || !annees.length || annees.some(a => Math.abs(a - ref.annee) <= 1);
  // Titre d'un seul mot plein (« La distinction ») : auteur et année doivent concorder.
  if (motsPleins(cand.titre).length < 2 && (!auteurOk || !anneeOk || !nomRef || !cand.auteurs?.length)) return null;
  const ecarts = [];
  if (!anneeOk) ecarts.push(`année ${cand.annee} dans ${base}, ${ref.annee} dans la référence`);
  if (!auteurOk) ecarts.push(`premier auteur ${cand.auteurs[0]?.nom} dans ${base}`);
  return { base, rec, ecarts, meta: cand, statut: ecarts.length ? 'divergente' : 'confirmee' };
}

export async function verifierReference(ref, ua) {
  // DOI : existence auprès de doi.org (tous organismes), puis métadonnées Crossref si disponibles.
  if (ref.doi) {
    const h = await json(`https://doi.org/api/handles/${encodeURIComponent(ref.doi)}`, ua).catch(() => null);
    if (!h || h.responseCode !== 1) return { ...ref, statut: 'doi_invalide', detail: `Le DOI ${ref.doi} n'existe pas (doi.org).` };
    const c = await json(`https://api.crossref.org/works/${encodeURIComponent(ref.doi)}`, ua).catch(() => null);
    if (!c?.message) return { ...ref, statut: 'confirmee', base: 'doi.org', detail: 'DOI enregistré (hors Crossref).' };
    const r = evaluer(ref, metaCrossref(c.message), 'Crossref');
    if (r) return { ...ref, ...r, detail: r.ecarts.join(' ; ') };
    return { ...ref, statut: 'divergente', base: 'Crossref', meta: metaCrossref(c.message), detail: `Le DOI existe mais désigne « ${(c.message.title || [''])[0]} ».` };
  }
  let meilleur = null;
  for (const [nom, f] of Object.entries(BASES)) {
    let cands = [];
    try { cands = await f(ref, ua); } catch { continue; }
    for (const c of cands) {
      const r = evaluer(ref, c, { crossref: 'Crossref', hal: 'HAL', openlibrary: 'OpenLibrary' }[nom]);
      if (r && (!meilleur || (r.statut === 'confirmee' && meilleur.statut !== 'confirmee') || r.rec > meilleur.rec)) meilleur = r;
    }
    if (meilleur?.statut === 'confirmee') break;
  }
  if (meilleur) return { ...ref, ...meilleur, detail: meilleur.ecarts.join(' ; ') };
  return { ...ref, statut: 'introuvable', detail: 'Absente de Crossref, HAL et OpenLibrary.' };
}

export async function verifierReferences(refs, { journal = () => {}, dureeMax = 180 } = {}) {
  const cfg = config();
  const ua = cfg.web.userAgent;
  const max = cfg.references?.max ?? 400;
  const liste = refs.slice(0, max);
  const res = new Array(liste.length);
  const fin = Date.now() + dureeMax * 1000;
  let suivant = 0, faites = 0;
  const travailleur = async () => {
    while (suivant < liste.length) {
      const i = suivant++;
      if (Date.now() > fin) { res[i] = { ...liste[i], statut: 'non_verifiee', detail: 'Temps imparti écoulé.' }; continue; }
      try { res[i] = await verifierReference(liste[i], ua); }
      catch (e) { res[i] = { ...liste[i], statut: 'non_verifiee', detail: e.message }; }
      if (++faites % 10 === 0) journal(`Références : ${faites} sur ${liste.length} vérifiées`);
      await pause(120);
    }
  };
  await Promise.all(Array.from({ length: cfg.references?.paralleles ?? 3 }, travailleur));
  // Forme normalisée proposée seulement quand la référence est confirmée (jamais à partir d'une autre œuvre).
  for (const r of res) if (r?.meta && r.statut === 'confirmee') { r.apa = apa(r.meta); r.iso690 = iso690(r.meta); }
  const compte = s => res.filter(r => r.statut === s).length;
  return {
    references: res, total: refs.length, verifiees: liste.length,
    confirmees: compte('confirmee'), divergentes: compte('divergente'), introuvables: compte('introuvable'),
    doiInvalides: compte('doi_invalide'), nonVerifiees: compte('non_verifiee')
  };
}

// ---------- Cohérence entre citations du texte et bibliographie ----------
const NOM = "[\\p{Lu}][\\p{L}'’-]+(?:\\s(?:de|du|van|von|da|le|la|ben|el)\\s[\\p{Lu}][\\p{L}'’-]+)?";
export function citationsDansTexte(texte) {
  const res = [];
  // (Dupont, 2019) ; (Dupont et Martin, 2019, p. 3) ; (Dupont et al., 2019a ; Martin 2020)
  for (const m of texte.matchAll(/\(([^()]{3,300})\)/gu)) {
    for (const partie of m[1].split(/;/)) {
      const c = partie.match(new RegExp(`^\\s*(?:voir|cf\\.|see)?\\s*(${NOM})(?:\\s(?:et|and|&)\\s${NOM}|\\set al\\.?)?,?\\s(1[5-9]\\d\\d|20[0-4]\\d)[a-z]?`, 'u'));
      if (c) res.push({ nom: c[1], annee: Number(c[2]), debut: m.index });
    }
  }
  // Dupont (2019) ; Dupont et al. (2019)
  for (const m of texte.matchAll(new RegExp(`(${NOM})(?:\\s(?:et|and|&)\\s${NOM}|\\set al\\.?)?\\s\\((1[5-9]\\d\\d|20[0-4]\\d)[a-z]?[,)]`, 'gu'))) {
    res.push({ nom: m[1], annee: Number(m[2]), debut: m.index });
  }
  return res;
}

export function coherenceCitations(texte, finProse, refs) {
  if (!refs.length) return { style: '', citees: 0, absentesBiblio: [], jamaisCitees: [] };
  const corps = texte.slice(0, finProse);
  const cites = citationsDansTexte(corps);
  const numeriques = (corps.match(/\[\d+(?:[,–-]\s?\d+)*\]/g) || []).length;
  if (numeriques > cites.length) return { style: 'numérique', citees: numeriques, absentesBiblio: [], jamaisCitees: [] };
  const norm = s => sansAccents(s.toLowerCase());
  const refsNorm = refs.map(r => ({ ...r, n: norm(r.texte) }));
  const vus = new Set();
  const absentesBiblio = [];
  for (const c of cites) {
    const cle = norm(c.nom) + c.annee;
    if (vus.has(cle)) continue; vus.add(cle);
    if (!refsNorm.some(r => r.n.includes(norm(c.nom)) && r.annee && Math.abs(r.annee - c.annee) === 0)) absentesBiblio.push({ citation: `${c.nom} (${c.annee})`, debut: c.debut });
  }
  const jamaisCitees = refs.filter(r => r.premierAuteur && r.annee && !cites.some(c => norm(c.nom) === norm(r.premierAuteur) && c.annee === r.annee))
    .map(r => ({ reference: r.texte.slice(0, 160), debut: r.debut }));
  return { style: 'auteur-date', citees: vus.size, absentesBiblio, jamaisCitees };
}
