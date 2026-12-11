// Serveur local de l'interface.
// Sécurité :
// - écoute sur 127.0.0.1 seulement, et refuse tout en-tête Host autre que 127.0.0.1 ou localhost
//   (protection contre le DNS rebinding) ;
// - un jeton aléatoire, créé à chaque démarrage et inséré dans la page, est exigé pour l'API et les rapports :
//   un autre site ouvert dans le navigateur ne peut ni lancer d'analyse ni lire un rapport (CSRF) ;
// - taille des envois limitée, extensions filtrées, fichiers temporaires effacés après l'analyse ;
// - archives .zip LaTeX : chemins confinés, nombre de fichiers et taille décompressée limités ;
// - en-têtes CSP, nosniff, anti-iframe, sans Referer ; une seule analyse à la fois.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import JSZip from 'jszip';
import { analyserDocument } from './analyse.js';
import { ecrireSorties, ecrireReecriture, resume, bilan } from './sorties.js';
import { mettreAJourMarqueurs, listerCandidats, appliquerValidation, etatMiseAJour } from './miseAJour.js';
import { passagesAReecrire, reecrireAvecClaude } from './reecriture.js';
import { config, chemin } from './config.js';

const cfg = config();
const PORT = cfg.port || 8765;
const JETON = crypto.randomBytes(24).toString('hex');
const MAX_OCTETS = (cfg.securite?.televersementMaxMo || 300) * 1024 * 1024;
const EXTENSIONS_OK = ['.docx', '.pdf', '.tex', '.zip', '.txt', '.md'];
const HOTES_OK = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const travaux = new Map();
let fileAnalyses = Promise.resolve();

const ENTETES = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'no-store'
};

class ErreurClient extends Error { constructor(code, msg) { super(msg); this.code = code; } }

function envoyer(res, code, corps, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, { ...ENTETES, 'Content-Type': type, ...extra });
  res.end(type.startsWith('application/json') ? JSON.stringify(corps) : corps);
}

function jetonValide(v) {
  if (typeof v !== 'string' || v.length !== JETON.length) return false;
  return crypto.timingSafeEqual(Buffer.from(v), Buffer.from(JETON));
}

async function lireJSONCorps(req, max = 1024 * 1024) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > max) throw new ErreurClient(413, 'Requête trop volumineuse.'); }
  try { return s ? JSON.parse(s) : {}; } catch { throw new ErreurClient(400, 'JSON invalide.'); }
}

// Limite la taille d'un envoi pendant l'écriture sur disque.
function limiteur(max) {
  let total = 0;
  return new Transform({
    transform(chunk, _, cb) {
      total += chunk.length;
      if (total > max) cb(new ErreurClient(413, `Fichier trop volumineux (plus de ${Math.round(max / 1048576)} Mo).`));
      else cb(null, chunk);
    }
  });
}

// Projet LaTeX en .zip : seuls les fichiers texte LaTeX sont extraits, dans un dossier temporaire.
async function deziperLatex(fichierZip, dossier) {
  const zip = await JSZip.loadAsync(fs.readFileSync(fichierZip));
  const entrees = Object.values(zip.files).filter(f => !f.dir);
  if (entrees.length > 5000) throw new ErreurClient(400, 'Archive refusée : plus de 5000 fichiers.');
  const racine = path.resolve(dossier);
  let total = 0, principal = null;
  for (const f of entrees) {
    if (!/\.(tex|bib|bbl|sty|cls|txt)$/i.test(f.name)) continue;
    const cible = path.resolve(racine, f.name);
    if (!cible.startsWith(racine + path.sep)) throw new ErreurClient(400, `Archive refusée : chemin interdit (${f.name}).`);
    const contenu = await f.async('nodebuffer');
    total += contenu.length;
    if (total > 200 * 1024 * 1024) throw new ErreurClient(400, 'Archive refusée : plus de 200 Mo de LaTeX décompressé.');
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    fs.writeFileSync(cible, contenu);
    if (/\.tex$/i.test(f.name) && /\\documentclass/.test(contenu.toString('utf8')) && (!principal || cible.length < principal.length)) principal = cible;
  }
  if (!principal) throw new ErreurClient(400, "Aucun fichier .tex contenant \\documentclass dans l'archive.");
  return principal;
}

function nettoyerTravaux() {
  const limite = Date.now() - 4 * 3600 * 1000;
  for (const [id, t] of travaux) if (t.etat !== 'en cours' && t.debut < limite) travaux.delete(id);
}

function lancer(type, fn) {
  nettoyerTravaux();
  const id = crypto.randomUUID();
  const t = { id, type, etat: 'en attente', journal: [], debut: Date.now() };
  travaux.set(id, t);
  const journal = m => { t.journal.push(m); if (t.journal.length > 300) t.journal.shift(); };
  const executer = async () => {
    t.etat = 'en cours';
    try { t.resultat = await fn(journal, t); t.etat = 'termine'; }
    catch (e) { t.etat = 'erreur'; t.erreur = e.message; }
  };
  // Les analyses passent une par une (mémoire et quotas des services web).
  if (type === 'analyse' || type === 'reecriture') fileAnalyses = fileAnalyses.then(executer);
  else executer();
  return id;
}

function analyser({ fichier, nom, lien, web, approfondi, dossierTemp }) {
  return lancer('analyse', async (journal, t) => {
    try {
      let src = fichier ?? lien;
      let nomFichier = nom;
      if (nom && /\.zip$/i.test(nom)) { src = await deziperLatex(fichier, path.join(dossierTemp, 'latex')); nomFichier = nom.replace(/\.zip$/i, '.tex'); }
      const r = await analyserDocument(src, { nomFichier, web, approfondi, journal });
      const f = ecrireSorties(r);
      t.analyse = r;
      return {
        resume: resume(r), bilan: bilan(r),
        fichiers: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, `/rapports/${encodeURIComponent(path.basename(v))}`])),
        passagesReecriture: passagesAReecrire(r.texte, r.ia, r.plan, r.similarite).length
      };
    } finally {
      if (dossierTemp) fs.rmSync(dossierTemp, { recursive: true, force: true });
    }
  });
}

async function router(req, res) {
  if (!HOTES_OK.has(String(req.headers.host || '').toLowerCase())) throw new ErreurClient(421, 'Hôte refusé.');
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const p = url.pathname;

  if (req.method === 'GET' && p === '/') {
    const nonce = crypto.randomBytes(16).toString('base64');
    const html = fs.readFileSync(chemin('public', 'index.html'), 'utf8').replace('__JETON__', JETON).replace('<script>', `<script nonce="${nonce}">`);
    return envoyer(res, 200, html, 'text/html; charset=utf-8', {
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`
    });
  }

  // Tout le reste exige le jeton (en-tête pour l'API, paramètre j pour les liens de rapports).
  const jeton = req.headers['x-jeton'] || url.searchParams.get('j');
  if (!jetonValide(jeton)) throw new ErreurClient(403, 'Jeton absent ou invalide. Rechargez la page.');

  if (req.method === 'GET' && p.startsWith('/rapports/')) {
    const nomFichier = path.basename(decodeURIComponent(p.slice('/rapports/'.length)));
    const f = chemin('rapports', nomFichier);
    if (!nomFichier || !fs.existsSync(f)) throw new ErreurClient(404, 'Rapport introuvable.');
    const type = f.endsWith('.html') ? 'text/html; charset=utf-8' : f.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8';
    res.writeHead(200, {
      ...ENTETES, 'Content-Type': type,
      // Les rapports n'exécutent aucun script.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'",
      ...(f.endsWith('.txt') ? { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nomFichier)}` } : {})
    });
    return fs.createReadStream(f).pipe(res);
  }

  if (req.method === 'POST' && p === '/api/analyser') {
    const nom = path.basename(url.searchParams.get('nom') || '');
    const ext = path.extname(nom).toLowerCase();
    if (!EXTENSIONS_OK.includes(ext)) throw new ErreurClient(400, `Format non pris en charge : ${ext || 'inconnu'}. Formats acceptés : ${EXTENSIONS_OK.join(', ')}.`);
    if (Number(req.headers['content-length'] || 0) > MAX_OCTETS) throw new ErreurClient(413, `Fichier trop volumineux (limite ${Math.round(MAX_OCTETS / 1048576)} Mo).`);
    const dossierTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'detecteur-'));
    const fichier = path.join(dossierTemp, 'document' + ext);
    try { await pipeline(req, limiteur(MAX_OCTETS), fs.createWriteStream(fichier, { mode: 0o600 })); }
    catch (e) { fs.rmSync(dossierTemp, { recursive: true, force: true }); throw e instanceof ErreurClient ? e : new ErreurClient(400, 'Envoi interrompu.'); }
    return envoyer(res, 200, { id: analyser({ fichier, nom, web: url.searchParams.get('web') !== '0', approfondi: url.searchParams.get('mode') === 'approfondi', dossierTemp }) });
  }

  if (req.method === 'POST' && p === '/api/analyser-lien') {
    const { lien, web, approfondi } = await lireJSONCorps(req);
    if (typeof lien !== 'string' || !/^https:\/\/docs\.google\.com\/document\/d\/[\w-]{20,}(?:[/?#][^\s]*)?$/.test(lien)) throw new ErreurClient(400, 'Seuls les liens https://docs.google.com/document/d/... sont acceptés.');
    return envoyer(res, 200, { id: analyser({ lien, web: web !== false, approfondi: approfondi === true }) });
  }

  if (req.method === 'GET' && p.startsWith('/api/travail/')) {
    const t = travaux.get(p.split('/').pop());
    if (!t) throw new ErreurClient(404, 'Travail inconnu.');
    const { analyse, ...visible } = t;
    return envoyer(res, 200, visible);
  }

  if (req.method === 'POST' && p.startsWith('/api/reecrire/')) {
    const t = travaux.get(p.split('/').pop());
    if (!t?.analyse) throw new ErreurClient(404, 'Analyse introuvable.');
    const { autorise, sansDonneesPersonnelles } = await lireJSONCorps(req);
    if (autorise !== true || sansDonneesPersonnelles !== true) throw new ErreurClient(400, 'Les deux confirmations sont nécessaires.');
    const r = t.analyse;
    const id = lancer('reecriture', async journal => {
      const el = passagesAReecrire(r.texte, r.ia, r.plan, r.similarite);
      const resultats = await reecrireAvecClaude(r.texte, el, { autorisation: true, journal });
      resultats.forEach(x => { if (x) x.modele = config().reecriture.modele; });
      return { fichier: `/rapports/${encodeURIComponent(path.basename(ecrireReecriture(r, resultats)))}`, erreurs: resultats.filter(x => x?.erreur).length, premiereErreur: resultats.find(x => x?.erreur)?.erreur };
    });
    return envoyer(res, 200, { id });
  }

  if (p === '/api/maj') {
    if (req.method === 'POST') return envoyer(res, 200, { id: lancer('maj', journal => mettreAJourMarqueurs(journal)) });
    return envoyer(res, 200, etatMiseAJour());
  }

  if (p === '/api/candidats') {
    if (req.method === 'POST') {
      const { ids, statut } = await lireJSONCorps(req);
      if (!Array.isArray(ids) || ids.some(i => typeof i !== 'string')) throw new ErreurClient(400, 'Liste invalide.');
      return envoyer(res, 200, { traites: appliquerValidation(ids, statut === 'valide' ? 'valide' : 'rejete') });
    }
    return envoyer(res, 200, listerCandidats());
  }

  throw new ErreurClient(404, 'Introuvable.');
}

const serveur = http.createServer((req, res) => {
  req.on('error', () => {});
  router(req, res).catch(e => {
    if (res.headersSent) { res.destroy(); return; }
    envoyer(res, e instanceof ErreurClient ? e.code : 500, { erreur: e instanceof ErreurClient ? e.message : 'Erreur interne.' });
    if (!(e instanceof ErreurClient)) console.error(e);
  });
});
serveur.requestTimeout = 30 * 60 * 1000;
serveur.headersTimeout = 60 * 1000;

// Mise à jour automatique : au démarrage puis toutes les 6 heures, si le délai configuré est dépassé.
function majSiBesoin() {
  try { if (etatMiseAJour().aFaire) lancer('maj', journal => mettreAJourMarqueurs(journal)); } catch (e) { console.error(e.message); }
}
majSiBesoin();
setInterval(majSiBesoin, 6 * 3600 * 1000).unref();

// --ouvrir : ouvre l'interface dans le navigateur par défaut (lanceur Windows).
const URL_LOCALE = `http://127.0.0.1:${PORT}`;
function ouvrirNavigateur() {
  if (!process.argv.includes('--ouvrir')) return;
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', URL_LOCALE]] : process.platform === 'darwin' ? ['open', [URL_LOCALE]] : ['xdg-open', [URL_LOCALE]];
  spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).unref();
}
serveur.on('error', e => {
  if (e.code === 'EADDRINUSE') { console.log(`SknIADetector tourne déjà sur ${URL_LOCALE} : ouverture de l'interface.`); ouvrirNavigateur(); setTimeout(() => process.exit(0), 1500); }
  else { console.error(e.message); process.exit(1); }
});
serveur.listen(PORT, '127.0.0.1', () => { console.log(`Interface : ${URL_LOCALE}  (Ctrl+C ou fermer cette fenêtre pour arrêter)`); ouvrirNavigateur(); });
