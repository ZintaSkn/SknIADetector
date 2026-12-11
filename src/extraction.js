// Extraction du texte : Word (.docx), PDF, Google Docs (lien), LaTeX (.tex), texte brut.
import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { compterMots, debutBibliographie } from './texte.js';
import { config } from './config.js';

export class ErreurExtraction extends Error {}

function verifierPages(pages, estimees, nom) {
  const max = config().pagesMax || 1500;
  if (pages > max) {
    throw new ErreurExtraction(`${nom} : ${pages} pages${estimees ? ' (estimation)' : ''}, au-delà de la limite de ${max} pages.`);
  }
}

// ---------- Word ----------
// Lit le nombre de pages et refuse les archives piégées (taille décompressée démesurée).
async function inspecterDocx(buffer, nom) {
  let zip;
  try { zip = await JSZip.loadAsync(buffer); } catch { throw new ErreurExtraction(`${nom} : fichier Word illisible ou corrompu.`); }
  if (!zip.file('word/document.xml')) throw new ErreurExtraction(`${nom} : ce n'est pas un document Word (.docx).`);
  let total = 0;
  for (const f of Object.values(zip.files)) total += f._data?.uncompressedSize || 0;
  if (total > 1024 * 1024 * 1024) throw new ErreurExtraction(`${nom} : contenu décompressé de plus de 1 Go, fichier refusé.`);
  const app = await zip.file('docProps/app.xml')?.async('string');
  const m = app && app.match(/<Pages>(\d+)<\/Pages>/);
  return { pages: m ? Number(m[1]) : null, notes: await notesDocx(zip) };
}

// Notes de bas de page et de fin : mammoth ne les rend pas en texte brut. Un passage copié en note doit être vu.
async function notesDocx(zip) {
  const res = [];
  for (const f of ['word/footnotes.xml', 'word/endnotes.xml']) {
    const xml = await zip.file(f)?.async('string');
    if (!xml) continue;
    for (const [, attrs, corps] of xml.matchAll(/<w:(?:footnote|endnote)\b([^>]*)>([\s\S]*?)<\/w:(?:footnote|endnote)>/g)) {
      if (/w:type="(separator|continuationSeparator|continuationNotice)"/.test(attrs)) continue;
      const t = corps.split(/<\/w:p>/).map(p => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map(x => x[1]).join('')).filter(Boolean).join(' ')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
      if (t) res.push(t);
    }
  }
  return res;
}

const pagesEstimees = texte => Math.ceil(compterMots(texte) / (config().motsParPageEstimes || 300));

export async function extraireDocx(buffer, nom = 'document.docx') {
  const { pages: declarees, notes } = await inspecterDocx(buffer, nom);
  const { value } = await mammoth.extractRawText({ buffer });
  let texte = value.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n');
  // Les notes vont avant la bibliographie (sinon elles seraient exclues comme références) : à la fin du corps du texte.
  if (notes.length) {
    const bloc = '\n\nNotes\n\n' + notes.join('\n\n') + '\n\n';
    const b = debutBibliographie(texte);
    texte = b >= 0 ? texte.slice(0, b) + bloc + texte.slice(b) : texte + bloc;
  }
  // Word ne met pas toujours à jour son nombre de pages : on garde le plus grand de l'annoncé et de l'estimé.
  const estime = pagesEstimees(texte);
  const pages = Math.max(declarees || 0, estime);
  const estimees = pages !== declarees;
  verifierPages(pages, estimees, nom);
  return { nom, format: 'Word (.docx)', pages, pagesEstimees: estimees, notes: notes.length, texte };
}

// ---------- PDF ----------
export async function extrairePdf(buffer, nom = 'document.pdf') {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // isEvalSupported: false : pdf.js n'évalue aucun code issu du PDF (cf. CVE-2024-4367).
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, disableFontFace: true, isEvalSupported: false, enableXfa: false, verbosity: 0 }).promise;
  } catch (e) {
    throw new ErreurExtraction(`${nom} : PDF illisible${/password/i.test(e.name + e.message) ? ' (protégé par mot de passe)' : ''}.`);
  }
  verifierPages(doc.numPages, false, nom);
  const morceaux = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const contenu = await page.getTextContent();
    let ligne = '';
    for (const it of contenu.items) {
      ligne += it.str;
      if (it.hasEOL) ligne += '\n';
      else if (it.str && !it.str.endsWith(' ')) ligne += ' ';
    }
    morceaux.push(ligne);
    page.cleanup();
  }
  await doc.destroy();
  // Recolle les mots coupés en fin de ligne et les lignes d'un même paragraphe.
  let texte = morceaux.join('\n\n')
    .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/([^\n.!?:;»”])\n(?=\p{Ll})/gu, '$1 ')
    .replace(/[ \t]{2,}/g, ' ');
  if (compterMots(texte) < doc.numPages * 5) {
    throw new ErreurExtraction(`${nom} : le PDF ne contient presque pas de texte (document scanné ?). Passez-le d'abord dans un logiciel de reconnaissance de caractères (OCR).`);
  }
  return { nom, format: 'PDF', pages: doc.numPages, pagesEstimees: false, texte };
}

// ---------- LaTeX ----------
const ACCENTS = { "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', 'c': '̧' };

// Suit \input, \include et \subfile, sans jamais sortir du dossier du fichier principal
// (un .tex reçu ne peut pas faire lire C:\Users\... ou ..\..\secret.txt).
function lireTexAvecInclusions(fichier, profondeur = 0, vus = new Set(), racine = path.dirname(path.resolve(fichier))) {
  const abs = path.resolve(fichier);
  if (vus.has(abs) || profondeur > 10 || vus.size > 500) return '';
  vus.add(abs);
  let src = decoderTexte(fs.readFileSync(abs)).replace(/(?<!\\)%.*$/gm, '');
  return src.replace(/\\(?:input|include|subfile)\{([^}]+)\}/g, (_, f) => {
    let cible = path.resolve(path.dirname(abs), f.trim());
    if (!fs.existsSync(cible) && fs.existsSync(cible + '.tex')) cible += '.tex';
    if (!cible.startsWith(racine + path.sep) || !/\.(tex|txt)$/i.test(cible) || !fs.existsSync(cible)) return '';
    return '\n' + lireTexAvecInclusions(cible, profondeur + 1, vus, racine) + '\n';
  });
}

// Remplace \cmd{...} par une fonction, en gérant les accolades imbriquées.
function remplacerCommande(src, nomRegex, fn) {
  const re = new RegExp(`\\\\(${nomRegex})\\*?(?:\\[[^\\]]*\\])?\\{`, 'g');
  let res = '', i = 0, m;
  while ((m = re.exec(src)) !== null) {
    let prof = 1, j = re.lastIndex;
    while (j < src.length && prof > 0) { if (src[j] === '{' && src[j - 1] !== '\\') prof++; else if (src[j] === '}' && src[j - 1] !== '\\') prof--; j++; }
    res += src.slice(i, m.index) + fn(src.slice(re.lastIndex, j - 1), m[1]);
    i = j; re.lastIndex = j;
  }
  return res + src.slice(i);
}

export function latexVersTexte(src) {
  let t = src;
  const d = t.indexOf('\\begin{document}');
  if (d >= 0) { t = t.slice(d + 16); const f = t.indexOf('\\end{document}'); if (f >= 0) t = t.slice(0, f); }
  t = t.replace(/\\begin\{thebibliography\}(\{[^}]*\})?/g, '\n\nBibliographie\n\n').replace(/\\bibitem(\[[^\]]*\])?\{[^}]*\}/g, '\n');
  t = t.replace(/\\(?:bibliography|printbibliography)\b(\{[^}]*\})?/g, '');
  // Environnements sans texte courant : formules, code, dessins.
  t = t.replace(/\\begin\{(equation|align|gather|multline|eqnarray|displaymath|math|tikzpicture|lstlisting|verbatim|minted|algorithmic|algorithm)\*?\}[\s\S]*?\\end\{\1\*?\}/g, ' ');
  t = t.replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/\\\[[\s\S]*?\\\]/g, ' ').replace(/\\\([\s\S]*?\\\)/g, ' ').replace(/(?<!\\)\$[^$]*?(?<!\\)\$/g, ' ');
  t = t.replace(/\\(?:cite[a-z]*|ref|eqref|autoref|cref|Cref|label|pageref|includegraphics|url|bibliographystyle|usepackage|documentclass|vspace|hspace|setlength|newcommand|renewcommand)\*?(?:\[[^\]]*\])*\{[^}]*\}/g, '');
  t = remplacerCommande(t, 'footnote', c => ` (${c})`);
  t = remplacerCommande(t, 'part|chapter|section|subsection|subsubsection|paragraph|subparagraph|caption|title', c => `\n\n${c}\n\n`);
  t = t.replace(/\\([`'^"~])\{?([a-zA-Z])\}?/g, (_, a, l) => (l + ACCENTS[a]).normalize('NFC'))
    .replace(/\\c\{([a-zA-Z])\}/g, (_, l) => (l + ACCENTS.c).normalize('NFC'));
  t = t.replace(/\\(begin|end)\{[^}]*\}(\{[^}]*\}|\[[^\]]*\])*/g, '\n');
  for (let n = 0; n < 6; n++) t = remplacerCommande(t, '[a-zA-Z]+', c => c);
  t = t.replace(/\\item\b(\[[^\]]*\])?/g, '\n- ').replace(/\\\\(\[[^\]]*\])?/g, '\n')
    .replace(/\\([%&$#_{}])/g, '$1').replace(/\\[,;:! ]/g, ' ').replace(/\\[a-zA-Z]+\*?/g, ' ')
    .replace(/~/g, ' ').replace(/``|''/g, '"').replace(/(?<!\\)[{}]/g, '').replace(/&/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

export function extraireLatex(fichier, nom) {
  const texte = latexVersTexte(lireTexAvecInclusions(fichier));
  const pages = Math.ceil(compterMots(texte) / (config().motsParPageEstimes || 300));
  verifierPages(pages, true, nom);
  return { nom, format: 'LaTeX (.tex)', pages, pagesEstimees: true, texte };
}

// ---------- Google Docs ----------
export async function extraireGoogleDocs(url) {
  const m = url.match(/^https:\/\/docs\.google\.com\/document\/d\/([\w-]{20,})/);
  if (!m) throw new ErreurExtraction('Lien Google Docs non reconnu (attendu : https://docs.google.com/document/d/...).');
  const rep = await fetch(`https://docs.google.com/document/d/${m[1]}/export?format=docx`, { redirect: 'follow', signal: AbortSignal.timeout(120000) });
  const type = rep.headers.get('content-type') || '';
  if (!rep.ok || !type.includes('officedocument')) {
    throw new ErreurExtraction("Google Docs n'a pas renvoyé le document. Partagez-le en « Tous les utilisateurs disposant du lien » ou téléchargez-le en .docx (Fichier > Télécharger > Microsoft Word) puis analysez ce fichier.");
  }
  // Téléchargement borné à 300 Mo.
  const morceaux = []; let total = 0;
  for await (const c of rep.body) {
    total += c.length;
    if (total > 300 * 1024 * 1024) throw new ErreurExtraction('Document Google Docs de plus de 300 Mo, refusé.');
    morceaux.push(c);
  }
  const r = await extraireDocx(Buffer.concat(morceaux), `Google Docs ${m[1]}`);
  r.format = 'Google Docs (export .docx)';
  return r;
}

// ---------- Texte brut ----------
// UTF-8 (avec ou sans BOM), UTF-16 (BOM), sinon Windows-1252 : l'encodage par défaut du Bloc-notes sous Windows en français.
export function decoderTexte(buffer) {
  if (buffer[0] === 0xFF && buffer[1] === 0xFE) return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  if (buffer[0] === 0xFE && buffer[1] === 0xFF) return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(buffer); }
  catch { return new TextDecoder('windows-1252').decode(buffer); }
}

// ---------- Point d'entrée ----------
export async function extraire(source, nomFichier) {
  if (/^https?:\/\//i.test(source)) return extraireGoogleDocs(source);
  const nom = nomFichier || path.basename(source);
  const ext = path.extname(nom).toLowerCase();
  if (ext === '.tex') return extraireLatex(source, nom);
  const buffer = fs.readFileSync(source);
  if (ext === '.docx') return extraireDocx(buffer, nom);
  if (ext === '.pdf') return extrairePdf(buffer, nom);
  if (ext === '.txt' || ext === '.md') {
    const texte = decoderTexte(buffer);
    const pages = Math.ceil(compterMots(texte) / (config().motsParPageEstimes || 300));
    verifierPages(pages, true, nom);
    return { nom, format: 'Texte', pages, pagesEstimees: true, texte };
  }
  if (ext === '.doc') throw new ErreurExtraction("Le format .doc (Word 97-2003) n'est pas lu. Enregistrez le fichier en .docx depuis Word.");
  throw new ErreurExtraction(`Format non pris en charge : ${ext || 'inconnu'}. Formats acceptés : .docx, .pdf, .tex, .txt, lien Google Docs.`);
}

export const EXTENSIONS = ['.docx', '.pdf', '.tex', '.txt', '.md'];

