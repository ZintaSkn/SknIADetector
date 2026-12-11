// Mise à jour des marqueurs à partir de Wikipédia (et d'autres pages configurées)
// et veille sur les publications scientifiques consacrées aux marques d'écriture IA.
// Les nouveaux termes arrivent « à valider » : le SKILL.md demande qu'un marqueur soit
// vérifiable et documenté avant d'être ajouté.
import path from 'node:path';
import { config, DATA, lireJSON, ecrireJSON } from './config.js';
import { tousLesMarqueurs, FICHIER_VALIDES } from './marqueurs.js';
import { sansAccents } from './texte.js';

const FICHIER_CANDIDATS = path.join(DATA, 'candidats.json');
const FICHIER_ETAT = path.join(DATA, 'etat-maj.json');
const FICHIER_VEILLE = path.join(DATA, 'veille.json');

const cle = t => sansAccents(t.toLowerCase()).replace(/\s+/g, ' ').trim();

async function getJSON(url, ua) {
  const r = await fetch(url, { headers: { 'User-Agent': ua, 'Accept': 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} pour ${url}`);
  return r.json();
}

// Extrait les termes des blocs « Words to watch: ... » d'un wikitexte, section par section.
export function termesDepuisWikitexte(wikitexte) {
  const res = [];
  let section = '';
  for (const ligne of wikitexte.split('\n')) {
    const t = ligne.match(/^=+\s*(.*?)\s*=+\s*$/);
    if (t) { section = t[1].replace(/<[^>]+>/g, '').replace(/<var>|<\/var>/g, '').trim(); continue; }
    const i = ligne.search(/Words to watch\s*:|Mots à surveiller\s*:|Expressions à surveiller\s*:/i);
    if (i < 0) continue;
    const bloc = ligne.slice(i);
    // Chaque terme est en italique ''...'' ; on compte les <ref> qui le suivent jusqu'au terme suivant.
    const re = /''([^']+?)''((?:(?!'').)*)/g;
    let m;
    while ((m = re.exec(bloc)) !== null) {
      let terme = m[1].replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, '').trim();
      const suite = m[2];
      const refs = (suite.match(/<ref[\s>]/g) || []).length;
      const precision = (suite.match(/^\s*\(([^)]*)\)/) || [])[1] || '';
      if (!terme || terme.length > 60 || /\.\.\.|…|\[/.test(terme)) continue;
      for (const v of terme.split('/')) {
        const tt = v.trim();
        if (tt.length >= 3) res.push({ terme: tt, section, references: refs, precision });
      }
    }
  }
  return res;
}

// Pages web quelconques : termes entre guillemets proches des mots « IA » / « AI ».
function termesDepuisHtml(html) {
  const texte = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
  const res = [];
  for (const m of texte.matchAll(/[«“"]\s*([^«»“”"]{3,40}?)\s*[»”"]/g)) {
    const contexte = texte.slice(Math.max(0, m.index - 200), m.index + 200);
    if (/\b(IA|AI|LLM|ChatGPT|chatbot|génér)/i.test(contexte) && m[1].split(/\s+/).length <= 5) res.push({ terme: m[1].trim(), section: '', references: 0, precision: '' });
  }
  return res;
}

async function lireSource(src, ua) {
  if (src.type === 'mediawiki') {
    const d = await getJSON(`${src.api}?action=parse&page=${encodeURIComponent(src.page)}&prop=wikitext|revid&format=json&formatversion=2`, ua);
    if (d.error) throw new Error(d.error.info);
    const titre = src.page.replace(/_/g, ' ');
    const url = `${src.api.replace('/w/api.php', '/wiki/')}${encodeURIComponent(src.page)}`;
    return { revision: d.parse.revid, url, termes: termesDepuisWikitexte(d.parse.wikitext), titre };
  }
  const r = await fetch(src.url, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const html = await r.text();
  return { revision: r.headers.get('etag') || r.headers.get('last-modified') || String(html.length), url: src.url, termes: termesDepuisHtml(html), titre: src.nom };
}

export async function mettreAJourMarqueurs(journal = console.log) {
  const cfg = config();
  const ua = cfg.web.userAgent;
  const etat = lireJSON(FICHIER_ETAT, { revisions: {} });
  const candidats = lireJSON(FICHIER_CANDIDATS, []);
  const connus = new Set(tousLesMarqueurs(true).termes.map(m => cle(m.terme)));
  candidats.forEach(c => connus.add(cle(c.terme)));
  let nouveaux = 0;
  const rapport = [];
  for (const src of cfg.miseAJour.sourcesMarqueurs) {
    try {
      const r = await lireSource(src, ua);
      const inchange = etat.revisions[src.nom] === r.revision;
      etat.revisions[src.nom] = r.revision;
      let n = 0;
      for (const t of r.termes) {
        if (connus.has(cle(t.terme))) continue;
        connus.add(cle(t.terme));
        candidats.push({
          id: `c${Date.now().toString(36)}${candidats.length}`, terme: t.terme, langue: src.langue || 'en',
          section: t.section, precision: t.precision, references: t.references,
          source: r.titre, url: r.url, revision: r.revision, date: new Date().toISOString().slice(0, 10),
          statut: cfg.miseAJour.validationAutomatique && t.references > 0 ? 'valide' : 'a_valider'
        });
        n++;
      }
      nouveaux += n;
      rapport.push(`${src.nom} : révision ${r.revision}${inchange ? ' (inchangée)' : ''}, ${r.termes.length} termes lus, ${n} nouveaux.`);
    } catch (e) { rapport.push(`${src.nom} : échec (${e.message}).`); }
  }
  ecrireJSON(FICHIER_CANDIDATS, candidats);
  if (cfg.miseAJour.validationAutomatique) appliquerValidation(candidats.filter(c => c.statut === 'valide').map(c => c.id), 'valide');

  // Veille sur les publications.
  const veille = lireJSON(FICHIER_VEILLE, []);
  const dejaVus = new Set(veille.map(v => v.id));
  for (const v of cfg.miseAJour.veillePublications || []) {
    try {
      const pubs = v.type === 'arxiv' ? await arxiv(v.requete, ua) : await openalexVeille(v.requete, ua);
      let n = 0;
      for (const p of pubs) if (!dejaVus.has(p.id)) { veille.unshift({ ...p, trouveLe: new Date().toISOString().slice(0, 10), lu: false }); dejaVus.add(p.id); n++; }
      rapport.push(`Veille ${v.nom} : ${n} nouvelles publications.`);
    } catch (e) { rapport.push(`Veille ${v.nom} : échec (${e.message}).`); }
  }
  ecrireJSON(FICHIER_VEILLE, veille.slice(0, 300));

  etat.derniereMAJ = new Date().toISOString();
  etat.rapport = rapport;
  ecrireJSON(FICHIER_ETAT, etat);
  rapport.forEach(l => journal(l));
  return { nouveaux, rapport };
}

async function arxiv(requete, ua) {
  const r = await fetch(`https://export.arxiv.org/api/query?search_query=${encodeURIComponent(requete)}&sortBy=submittedDate&sortOrder=descending&max_results=15`, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const xml = await r.text();
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    id: (e.match(/<id>(.*?)<\/id>/) || [])[1],
    titre: ((e.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').replace(/\s+/g, ' ').trim(),
    date: ((e.match(/<published>(.*?)<\/published>/) || [])[1] || '').slice(0, 10),
    url: (e.match(/<id>(.*?)<\/id>/) || [])[1], source: 'arXiv'
  })).filter(p => p.id);
}

async function openalexVeille(requete, ua) {
  const annee = new Date().getFullYear() - 1;
  const d = await getJSON(`https://api.openalex.org/works?search=${encodeURIComponent(requete)}&filter=from_publication_date:${annee}-01-01&sort=publication_date:desc&per-page=15&select=id,title,doi,publication_date`, ua);
  return (d.results || []).map(r => ({ id: r.id, titre: r.title, date: r.publication_date, url: r.doi || r.id, source: 'OpenAlex' }));
}

export function listerCandidats(statut = 'a_valider') {
  return lireJSON(FICHIER_CANDIDATS, []).filter(c => !statut || c.statut === statut);
}

// Valide ou rejette des candidats ; les validés passent dans data/marqueurs-valides.json.
export function appliquerValidation(ids, statut) {
  const candidats = lireJSON(FICHIER_CANDIDATS, []);
  const valides = lireJSON(FICHIER_VALIDES, []);
  const dejaValides = new Set(valides.map(v => cle(v.terme)));
  let n = 0;
  for (const c of candidats) {
    if (!ids.includes(c.id)) continue;
    c.statut = statut; n++;
    if (statut === 'valide' && !dejaValides.has(cle(c.terme))) {
      valides.push({ terme: c.terme, langue: c.langue, categorie: 'vocabulaire', poids: c.references > 0 ? 1 : 0.5, origine: `${c.source} (rév. ${c.revision}, ${c.date})`, url: c.url, references: c.references, section: c.section });
      dejaValides.add(cle(c.terme));
    }
  }
  ecrireJSON(FICHIER_CANDIDATS, candidats);
  ecrireJSON(FICHIER_VALIDES, valides);
  tousLesMarqueurs(true);
  return n;
}

export function etatMiseAJour() {
  const etat = lireJSON(FICHIER_ETAT, { revisions: {} });
  const jours = config().miseAJour.joursEntreMAJ || 7;
  const derniere = etat.derniereMAJ ? new Date(etat.derniereMAJ) : null;
  const { revisionSkill } = tousLesMarqueurs();
  return {
    ...etat,
    aFaire: !derniere || Date.now() - derniere.getTime() > jours * 86400000,
    revisionSkillDepassee: revisionSkill ? Date.now() > revisionSkill.getTime() : false,
    revisionSkill: revisionSkill?.toISOString().slice(0, 7) || null,
    candidatsEnAttente: listerCandidats('a_valider').length,
    veille: lireJSON(FICHIER_VEILLE, []).slice(0, 30)
  };
}


