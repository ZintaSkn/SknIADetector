// Essais de bout en bout : node test/essai.js [--sans-web]
// Fabrique des documents dans test/tmp, les analyse et vérifie les résultats attendus.
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { chemin, config } from '../src/config.js';
import { analyserDocument } from '../src/analyse.js';
import { extraire, latexVersTexte } from '../src/extraction.js';
import { ecrireSorties, bilan } from '../src/sorties.js';
import { correctionsSures } from '../src/reecriture.js';

const sansWeb = process.argv.includes('--sans-web');
const TMP = chemin('test', 'tmp');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
let echecs = 0;
const verifier = (cond, msg) => { console.log(`${cond ? 'OK   ' : 'ÉCHEC'} ${msg}`); if (!cond) echecs++; };

// ---------- Fabrication de fichiers ----------
async function docx(fichier, paragraphes, pages) {
  const zip = new JSZip();
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>');
  zip.file('docProps/app.xml', `<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Pages>${pages}</Pages></Properties>`);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphes.map(p => `<w:p><w:r><w:t xml:space="preserve">${esc(p)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  fs.writeFileSync(fichier, await zip.generateAsync({ type: 'nodebuffer' }));
}

// PDF minimal (Helvetica, WinAnsi) : une page par élément de `pages`, lignes de 90 caractères.
function pdf(fichier, pages) {
  const objets = [];
  const ajouter = s => objets.push(s) && objets.length;
  ajouter('<< /Type /Catalog /Pages 2 0 R >>');
  ajouter('PAGES');
  ajouter('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const kids = [];
  for (const texte of pages) {
    const lignes = (texte.match(/.{1,90}(\s|$)/g) || ['']).slice(0, 60);
    const flux = 'BT /F1 10 Tf 40 800 Td 12 TL ' + lignes.map(l => `(${l.trim().replace(/[\\()]/g, '\\$&')}) '`).join(' ') + ' ET';
    const fluxLatin = Buffer.from(flux, 'latin1');
    const c = ajouter(`<< /Length ${fluxLatin.length} >>\nstream\n${flux}\nendstream`);
    kids.push(ajouter(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${c} 0 R >>`));
  }
  objets[1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n'; const pos = [];
  objets.forEach((o, i) => { pos.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  fs.writeFileSync(fichier, Buffer.from(out, 'latin1'));
}

// ---------- Textes d'essai ----------
const HUMAIN = [
  "Le marché de Rood Woko a brûlé en 2003. Les commerçants se sont alors installés dans les rues voisines, sur des tables louées à la journée, et beaucoup n'en sont jamais revenus.",
  "Nous avons interrogé 42 vendeuses entre mars et mai 2024. Trente d'entre elles vendaient des légumes ; les autres, du tissu ou des produits de beauté.",
  "Pourquoi rester dehors quand le marché a rouvert ? La réponse la plus fréquente tient au loyer : une place dans le bâtiment neuf coûte trois fois plus cher qu'une table dans la rue.",
  "Une vendeuse résume : on gagne moins de monde, mais on garde ses clients. Elle tient la même table depuis onze ans.",
  "Ce chapitre décrit d'abord le terrain, puis les trajectoires de reconversion, et enfin la manière dont la mairie a réparti les nouvelles places."
];
const IA = [
  "Dans un paysage en constante évolution, le commerce urbain joue un rôle crucial et témoigne de la résilience des populations, soulignant ainsi leur capacité d'adaptation.",
  "Ce n'est pas seulement une question économique, c'est un enjeu majeur de société qui s'inscrit dans une dynamique plus large.",
  "Non seulement les commerçants doivent s'adapter, mais aussi les autorités doivent favoriser un environnement durable et renforcer la cohésion sociale.",
  "De plus, il est important de noter que ces transformations mettent en lumière une véritable mutation des pratiques — une mutation indéniable.",
  "En outre, selon les experts, ce phénomène marque un tournant majeur et reflète des tendances plus larges observées dans toute la région.",
  "En conclusion, malgré ces défis, le marché continue de jouer un rôle essentiel et primordial dans la vie de la cité, consolidant ainsi son héritage durable.",
  "J'espère que cela vous aide. N'hésitez pas à me demander une autre version. Source : https://exemple.org/page?utm_source=chatgpt.com"
];
const CORPUS = "L'économie informelle urbaine en Afrique de l'Ouest repose sur des réseaux de crédit rotatif que les commerçantes appellent tontines, et ces tontines permettent de financer le stock sans passer par les banques commerciales qui exigent des garanties foncières que la plupart des vendeuses ne possèdent pas.";

const CORPUS2 = "Les membres versent chaque semaine une somme fixe et la cagnotte revient à tour de rôle à chacune, selon un ordre tiré au sort lors de la première réunion du groupe.";

async function principal() {
  // Corpus local d'essai.
  const dossierCorpus = chemin(config().similarite.dossierCorpus, 'essai');
  fs.mkdirSync(dossierCorpus, { recursive: true });
  fs.writeFileSync(path.join(dossierCorpus, 'memoire-2019-tontines.txt'), 'Mémoire de master, 2019.\n\n' + CORPUS + '\n\n' + CORPUS2 + '\n\nLa suite du mémoire traite des taux pratiqués.', 'utf8');

  // Passage copié de Wikipédia (récupéré en direct pour l'essai).
  let wiki = '';
  if (!sansWeb) {
    const d = await (await fetch('https://fr.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&titles=Ouagadougou&format=json', { headers: { 'User-Agent': config().web.userAgent } })).json();
    wiki = Object.values(d.query.pages)[0].extract.split('\n').filter(l => l.split(' ').length > 25)[0] || '';
  }

  // 1. LaTeX avec \input.
  fs.writeFileSync(path.join(TMP, 'chapitre1.tex'), `\\section{Terrain}\n${HUMAIN.slice(0, 3).join('\n\n')} % commentaire à ignorer\n\\begin{equation} E = mc^2 \\end{equation}\nVoir \\cite{dupont2020} et la figure~\\ref{fig:1}. Le taux est de 15\\,\\%.`, 'utf8');
  fs.writeFileSync(path.join(TMP, 'these.tex'), `\\documentclass{report}\n\\usepackage[french]{babel}\n\\begin{document}\n\\chapter{Introduction}\n\\textbf{R\\'esum\\'e} : ${HUMAIN[3]}\\footnote{Note de bas de page.}\n\\input{chapitre1}\n\\begin{itemize}\\item Premier point \\item Second point\\end{itemize}\n\\end{document}`, 'utf8');
  const tex = await extraire(path.join(TMP, 'these.tex'));
  verifier(tex.texte.includes('Rood Woko') && tex.texte.includes('Résumé'), 'LaTeX : texte et accents récupérés, \\input suivi');
  verifier(!/\\|E = mc|commentaire à ignorer|dupont2020/.test(tex.texte), 'LaTeX : commandes, formules, commentaires et citations retirés');
  verifier(tex.texte.includes('15 %') || tex.texte.includes('15%') || tex.texte.includes('15,%') || tex.texte.includes('15 %'), 'LaTeX : caractères échappés rendus (15 %)');
  verifier(latexVersTexte('\\begin{center}\\centering Texte centré\\end{center}').includes('Texte centré'), 'LaTeX : \\centering ne casse pas le texte');

  // 2. Word mêlant texte humain, texte à marques, copie de corpus, copie Wikipédia et citation.
  const paragraphesDocx = ['Introduction', ...HUMAIN, ...IA, CORPUS, wiki, 'Une enquêtée décrit la tontine : « ' + CORPUS2 + ' »', 'Bibliographie', 'Dupont, A. (2020). Les marchés de Ouagadougou. Paris : Karthala.'].filter(Boolean);
  await docx(path.join(TMP, 'memoire.docx'), paragraphesDocx, 12);
  const r = await analyserDocument(path.join(TMP, 'memoire.docx'), { web: !sansWeb, journal: () => {} });
  const f = ecrireSorties(r, TMP);
  console.log(`     similitude ${r.similarite.tauxSimilarite.toFixed(1)} %, hors citations ${r.similarite.tauxHorsCitationsBiblio.toFixed(1)} %, IA ${r.ia.tauxIA.toFixed(1)} %, sources : ${r.similarite.sources.map(s => s.titre).join(' ; ')}`);
  verifier(r.document.pages === 12 && !r.document.pagesEstimees, 'Word : nombre de pages lu dans docProps/app.xml');
  verifier(r.similarite.sources.some(s => s.titre.includes('tontines')), 'Similitude : copie du corpus local retrouvée');
  if (!sansWeb && wiki) verifier(r.similarite.sources.some(s => /Ouagadougou/.test(s.titre)), 'Similitude : copie de Wikipédia retrouvée par la recherche web');
  verifier(r.similarite.passages.some(p => p.citation), 'Similitude : passage entre guillemets reconnu comme citation');
  verifier(r.similarite.tauxHorsCitationsBiblio < r.similarite.tauxSimilarite, 'Similitude : le taux hors citations est plus bas que le taux brut');
  verifier(r.ia.residus >= 1, "Marques IA : paramètre utm_source=chatgpt.com détecté comme résidu d'outil");
  const segIA = r.ia.segments.filter(s => s.score >= r.ia.seuil);
  verifier(segIA.length >= 1, `Marques IA : au moins un segment signalé (${segIA.length})`);
  const motsHumains = r.ia.marques.filter(m => m.debut < r.texte.indexOf(IA[0]));
  verifier(motsHumains.length === 0, `Marques IA : aucune marque dans le texte humain d'essai (${motsHumains.map(m => m.nom).join(', ')})`);
  const debutIA = r.texte.indexOf(IA[0]), finIA = r.texte.indexOf(IA[6]) + IA[6].length;
  verifier(r.ia.phrasesSignalees.every(([d]) => d >= debutIA - 5 && d < finIA), "Marques IA : seules des phrases du passage à marques sont comptées dans le taux");
  verifier(r.ia.tauxIA > 20 && r.ia.tauxIA < 80, `Marques IA : taux entre 20 et 80 % pour un document à moitié marqué (${r.ia.tauxIA.toFixed(1)} %)`);
  verifier(r.corrections.texte.includes('utm_') === false && !r.corrections.texte.includes('—') && !/J'espère que cela vous aide/.test(r.corrections.texte), 'Version de travail : résidus, tirets longs et formules de chatbot retirés');
  verifier(fs.existsSync(f.rapport) && fs.readFileSync(f.rapport, 'utf8').includes('Plan pour passer sous'), 'Rapport HTML écrit');
  verifier(r.declaration.startsWith('Je déclare'), 'Modèle de déclaration repris du SKILL.md');
  const b = bilan(r);
  verifier(['conforme', 'a_surveiller', 'a_verifier', 'incomplet', 'irrecevable'].includes(b.etat) && b.actions.length > 0 && b.couverture.length > 0, `Bilan : état « ${b.etat} », ${b.actions.length} action(s), couverture décrite`);
  verifier(fs.readFileSync(f.rapport, 'utf8').includes('<h2>Bilan</h2>'), 'Bilan : affiché dans le rapport HTML');

  // 2 bis. Reformulation légère d'un passage du corpus (articles, accords et liaisons changés).
  const REFORM = "L'économie informelle urbaine d'Afrique de l'Ouest repose surtout sur un réseau de crédits rotatifs que des commerçantes nomment tontines ; ces tontines permettent alors de financer leurs stocks sans passer par une banque commerciale.";
  fs.writeFileSync(path.join(TMP, 'reformulation.txt'), HUMAIN.join('\n\n') + '\n\n' + REFORM, 'utf8');
  const rr = await analyserDocument(path.join(TMP, 'reformulation.txt'), { web: false });
  verifier(rr.similarite.passages.some(p => p.reformulation) && rr.similarite.tauxReformulation > 0, `Similitude : reformulation légère retrouvée (${rr.similarite.tauxReformulation.toFixed(1)} %)`);
  fs.writeFileSync(path.join(TMP, 'temoin.txt'), HUMAIN.join('\n\n'), 'utf8');
  const rt = await analyserDocument(path.join(TMP, 'temoin.txt'), { web: false });
  verifier(rt.similarite.tauxSimilarite === 0, 'Similitude : aucun faux positif sur un texte original');

  // 2 ter. Sécurité LaTeX : une inclusion hors du dossier du document est ignorée.
  fs.mkdirSync(path.join(TMP, 'projet'), { recursive: true });
  fs.writeFileSync(path.join(TMP, 'secret.tex'), 'CONTENU SECRET HORS PROJET', 'utf8');
  fs.writeFileSync(path.join(TMP, 'projet', 'main.tex'), '\\documentclass{article}\\begin{document}Texte du projet. \\input{../secret} \\input{C:/Windows/win.ini}\\end{document}', 'utf8');
  const tp = await extraire(path.join(TMP, 'projet', 'main.tex'));
  verifier(tp.texte.includes('Texte du projet') && !tp.texte.includes('SECRET'), 'Sécurité : \\input hors du dossier du projet ignoré');

  // 3. Exceptions : « développement durable » et « mots-clés » ne comptent pas.
  const ex = correctionsSures('A — B');
  verifier(ex.texte === 'A, B', 'Corrections sûres : tiret long remplacé par une virgule');
  fs.writeFileSync(path.join(TMP, 'exceptions.txt'), 'Mots-clés : développement durable, objectifs de développement durable, marché.\n\n' + 'Les données ont été collectées auprès de quarante ménages ruraux en 2019. '.repeat(6), 'utf8');
  const rx = await analyserDocument(path.join(TMP, 'exceptions.txt'), { web: false });
  verifier(rx.ia.marques.length === 0, `Exceptions : expressions légitimes ignorées (${rx.ia.marques.map(m => m.nom).join(', ')})`);

  // 4. PDF : lecture, puis refus au-delà de 1500 pages.
  pdf(path.join(TMP, 'rapport.pdf'), [HUMAIN.join(' '), IA.slice(0, 3).join(' '), CORPUS]);
  const p = await extraire(path.join(TMP, 'rapport.pdf'));
  verifier(p.pages === 3 && p.texte.includes('tontines') && p.texte.includes('Rood Woko'), 'PDF : 3 pages lues, texte accentué récupéré');
  pdf(path.join(TMP, 'trop-long.pdf'), Array.from({ length: 1501 }, (_, i) => `Page ${i + 1} du document.`));
  let refuse = false;
  try { await extraire(path.join(TMP, 'trop-long.pdf')); } catch (e) { refuse = /1500/.test(e.message); }
  verifier(refuse, 'PDF : document de 1501 pages refusé');

  // 5. Performance : texte d'environ 1500 pages (450 000 mots), sans web.
  const gros = Array.from({ length: 7400 }, (_, i) => `Paragraphe ${i}. ` + HUMAIN[i % HUMAIN.length] + ' ' + IA[i % 7].replace(/utm_source=chatgpt\.com/, '') + ' ' + `Observation numéro ${i} relevée sur le site ${i % 37}.`).join('\n\n');
  fs.writeFileSync(path.join(TMP, 'gros.txt'), gros, 'utf8');
  const t0 = Date.now();
  const rg = await analyserDocument(path.join(TMP, 'gros.txt'), { web: false });
  const s = (Date.now() - t0) / 1000;
  console.log(`     ${rg.document.mots} mots, ${rg.document.pages} pages estimées, ${s.toFixed(1)} s, ${rg.ia.marques.length} marques`);
  verifier(rg.document.pages <= 1500 && s < 300, 'Performance : document d\'environ 1500 pages analysé en moins de 5 minutes');
  ecrireSorties(rg, TMP);

  // Références : extraction, cohérence texte/bibliographie, citations APA et ISO 690 ; vérification en ligne si web.
  const { extraireReferences, verifierReferences, coherenceCitations } = await import('../src/references.js');
  const { apa, iso690 } = await import('../src/citations.js');
  const { debutBibliographie } = await import('../src/texte.js');
  const tr = `Selon Hart (1973), le secteur informel est central. Les tontines sont anciennes (Ardener, 1964 ; Kouassi, 2018).\n${'Développement du mémoire. '.repeat(120)}\n\nBibliographie\nArdener, S. (1964). The comparative study of rotating credit associations. The Journal of the Royal Anthropological Institute of Great Britain and Ireland, 94(2), 201-229.\nHart, K. (1973). Informal income opportunities and urban employment in Ghana. The Journal of Modern African Studies, 11(1), 61-89. https://doi.org/10.1017/S0022278X00008089\nOuédraogo, B. (2020). Gouvernance algorithmique des marchés de Ouagadougou. Cahiers d'études urbaines sahéliennes, 8, 101-130. https://doi.org/10.4000/cus.99999\n`;
  const refs = extraireReferences(tr, debutBibliographie(tr));
  verifier(refs.length === 3 && refs[1].doi.startsWith('10.1017') && refs[0].annee === 1964, 'Références : 3 références extraites, DOI et année lus');
  const coh = coherenceCitations(tr, debutBibliographie(tr), refs);
  verifier(coh.absentesBiblio.some(x => x.citation.startsWith('Kouassi')) && coh.jamaisCitees.some(x => x.reference.startsWith('Ouédraogo')), 'Références : citation absente de la bibliographie et référence jamais citée repérées');
  const m = { auteurs: [{ nom: 'Hart', prenom: 'Keith' }], annee: 1973, titre: 'Informal income opportunities', revue: 'The Journal of Modern African Studies', volume: '11', numero: '1', pages: '61-89', doi: '10.1017/S0022278X00008089' };
  verifier(apa(m) === 'Hart, K. (1973). Informal income opportunities. The Journal of Modern African Studies, 11(1), 61-89. https://doi.org/10.1017/S0022278X00008089' && iso690(m).startsWith('HART, Keith. Informal income opportunities. The Journal of Modern African Studies. 1973, vol. 11, no 1, p. 61-89.'), 'Citations : formats APA 7 et ISO 690 corrects');
  if (!sansWeb) {
    const v = await verifierReferences(refs);
    const st = v.references.map(x => x.statut).join(', ');
    verifier(v.references[0].statut === 'confirmee' && v.references[1].statut === 'confirmee' && v.references[2].statut === 'doi_invalide', `Références : 2 vraies confirmées, DOI inventé repéré (${st})`);
  }

  // Traduction : le corpus contient un texte anglais, le document en reprend une traduction française.
  const { modelePresent } = await import('../src/semantique.js');
  if (modelePresent() || !sansWeb) {
    fs.writeFileSync(path.join(dossierCorpus, 'article-anglais.txt'), 'Rotating savings and credit associations are widespread among market women in West African cities. Each member contributes a fixed amount every week, and the whole pot goes to one member in turn. These associations allow traders to buy stock without collateral, which commercial banks usually require. However, defaults are frequent when prices rise sharply, and groups often dissolve after a bad harvest.', 'utf8');
    const TRAD = "Les associations rotatives d'épargne et de crédit sont très répandues chez les commerçantes des villes d'Afrique de l'Ouest. Chaque membre verse une somme fixe chaque semaine et la totalité de la cagnotte revient à tour de rôle à un membre. Ces associations permettent aux commerçantes d'acheter du stock sans garantie, ce que les banques commerciales exigent généralement.";
    fs.writeFileSync(path.join(TMP, 'traduction.txt'), HUMAIN.join('\n\n') + '\n\n' + TRAD, 'utf8');
    const rs = await analyserDocument(path.join(TMP, 'traduction.txt'), { web: !sansWeb, journal: () => {} });
    const trad = rs.sens.passages.filter(p => p.type === 'traduction');
    verifier(trad.length >= 2 && trad.every(p => p.source.titre.includes('article-anglais')), `Similitude de sens : traduction d'un texte anglais du corpus retrouvée (${trad.length} phrase(s), scores ${trad.map(p => p.score.toFixed(2)).join(', ')})`);
    verifier(rs.sens.passages.every(p => p.debut >= rs.texte.indexOf(TRAD)), 'Similitude de sens : aucune phrase originale signalée');
    verifier(bilan(rs).etat !== 'conforme' && bilan(rs).actions.some(a => /traduites/.test(a)), `Similitude de sens : bilan non « conforme » (${bilan(rs).etat}) et traduction à vérifier dans les actions`);
  } else console.log('     (similitude de sens non testée : modèle absent et web désactivé)');

  // Ruptures de style : un chapitre rédigé par IA parmi des chapitres humains (données du banc d'essai).
  const fh = chemin('evaluation', 'donnees', 'humains.json'), fa = chemin('evaluation', 'donnees', 'ia-a.json');
  if (fs.existsSync(fh) && fs.existsSync(fa)) {
    const { rupturesStyle } = await import('../src/ruptures.js');
    const H = JSON.parse(fs.readFileSync(fh, 'utf8')).filter(x => x.discipline.startsWith('shs')), A = JSON.parse(fs.readFileSync(fa, 'utf8'));
    const chap = [H.slice(0, 5), H.slice(5, 10), A.slice(0, 5), H.slice(10, 15), H.slice(15, 20)];
    const texteR = chap.map((c, i) => `Chapitre ${i + 1}\n` + c.map(x => x.texte).join('\n')).join('\n');
    const ru = rupturesStyle(texteR);
    verifier(ru.methode === 'chapitres' && ru.parties.length === 5 && ru.parties[2].ruptureIA && ru.parties.filter(p => p.rupture).length === 1, `Ruptures : chapitre 3 (IA) seul signalé (indices ${ru.parties.map(p => p.indiceIA.toFixed(2)).join(', ')})`);
  } else console.log('     (ruptures de style non testées : données du banc d\'essai absentes)');

  // theses.fr : une phrase copiée d'un résumé de thèse est retrouvée.
  if (!sansWeb) {
    const { CHERCHEURS, expressionCentrale } = await import('../src/similarite.js');
    const PH = "Façonné pour servir le seul objectif d’ouverture des marchés du Sud aux excédents agricoles du Nord, l’Accord Agricole du GATT et de l’OMC les met en concurrence avec des producteurs hautement productifs.";
    const res = await CHERCHEURS.theses.f([expressionCentrale(PH)], config().web.userAgent);
    verifier(res.some(x => x.id === 'theses:2008MON10021'), 'theses.fr : résumé de thèse retrouvé à partir d\'une phrase copiée');
  }

  // ---------- Cas limites (audit 1.3.1) ----------
  const fic = (n, c) => { const p = path.join(TMP, n); fs.writeFileSync(p, c); return p; };
  let refus = null;
  try { await analyserDocument(fic('vide.txt', ''), { web: false }); } catch (e) { refus = e.message; }
  verifier(refus && /au moins 50/.test(refus), 'Document vide refusé au lieu d\'être déclaré conforme');

  const court = 'Les enquêtes menées à Bobo-Dioulasso montrent que les ménages dépensent une part croissante de leur revenu pour la scolarité des enfants. '.repeat(4);
  const rc = await analyserDocument(fic('court.txt', court), { web: false });
  verifier(rc.ia.tauxIA === null && /trop court/.test(rc.ia.nonCalcule) && bilan(rc).couverture.some(x => /Taux IA non calculé/.test(x)), `Texte court (${rc.document.mots} mots) : taux IA non calculé et signalé`);

  const en = 'The results show that smallholder farmers in northern Ghana adopted improved maize varieties when extension services were available. Households with access to credit were more likely to adopt, while land tenure insecurity reduced investment in soil conservation. ';
  const re_ = await analyserDocument(fic('anglais.txt', en.repeat(12)), { web: false });
  verifier(re_.ia.tauxIA === null && /anglais/.test(re_.ia.nonCalcule), 'Texte anglais : taux IA non calculé (modèle validé en français)');

  const p1252 = fic('windows-1252.txt', Buffer.from('Les élèves étudient à l\'école. Ça fonctionne très bien pour les enquêtés du Sénégal et du Bénin. '.repeat(10), 'latin1'));
  const d1252 = await extraire(p1252);
  verifier(d1252.texte.includes('élèves') && d1252.texte.includes('Ça') && !d1252.texte.includes('�'), 'Fichier texte Windows-1252 : accents lus correctement');

  const zn = new JSZip();
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  zn.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zn.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zn.file('docProps/app.xml', '<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Pages>1</Pages></Properties>');
  zn.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>${Array.from({ length: 40 }, (_, i) => `<w:p><w:r><w:t>Paragraphe ${i} du corps du texte, assez long pour occuper de la place sur la page imprimée du mémoire.</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  zn.file('word/footnotes.xml', `<?xml version="1.0"?><w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:t>SEPARATEUR</w:t></w:r></w:p></w:footnote><w:footnote w:id="1"><w:p><w:r><w:t>Texte en note de bas de page copié &amp; repris.</w:t></w:r></w:p></w:footnote></w:footnotes>`);
  zn.file('word/endnotes.xml', `<?xml version="1.0"?><w:endnotes ${W}><w:endnote w:id="2"><w:p><w:r><w:t>Texte en note de fin.</w:t></w:r></w:p></w:endnote></w:endnotes>`);
  const pn = path.join(TMP, 'notes.docx'); fs.writeFileSync(pn, await zn.generateAsync({ type: 'nodebuffer' }));
  const dn = await extraire(pn);
  verifier(dn.texte.includes('note de bas de page copié & repris') && dn.texte.includes('note de fin') && !dn.texte.includes('SEPARATEUR'), 'Word : notes de bas de page et de fin lues');
  verifier(dn.pages > 1 && dn.pagesEstimees, `Word : nombre de pages annoncé (1) corrigé par l'estimation (${dn.pages})`);

  const rh = await analyserDocument(fic('hors-ligne.txt', court.repeat(3)), { web: false });
  const bh = bilan(rh);
  verifier(bh.etat === 'incomplet' && /corpus local/.test(bh.titre), `Sans recherche web : bilan « ${bh.titre} »`);

  const { deziperLatex } = await import('../src/archives.js');
  const zb = new JSZip(); zb.file('these.tex', '\\documentclass{article}\\begin{document}' + 'a'.repeat(210 * 1024 * 1024) + '\\end{document}');
  const pz = path.join(TMP, 'bombe.zip'); fs.writeFileSync(pz, await zb.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  let bombe = null;
  try { await deziperLatex(pz, path.join(TMP, 'bombe')); } catch (e) { bombe = e.message; }
  verifier(bombe && /200 Mo/.test(bombe) && !fs.existsSync(path.join(TMP, 'bombe', 'these.tex')), `Archive .zip piégée (${Math.round(fs.statSync(pz).size / 1024)} Ko compressés, 210 Mo décompressés) refusée avant décompression`);

  const { purgerRapports } = await import('../src/sorties.js');
  const dr = path.join(TMP, 'rapports'); fs.mkdirSync(dr);
  const vieux = path.join(dr, 'vieux-rapport.html'), recent = path.join(dr, 'recent-rapport.html');
  fs.writeFileSync(vieux, 'x'); fs.writeFileSync(recent, 'x');
  const il = new Date(Date.now() - 40 * 86400000); fs.utimesSync(vieux, il, il);
  verifier(purgerRapports(dr, 30) === 1 && !fs.existsSync(vieux) && fs.existsSync(recent), 'Rapports de plus de 30 jours supprimés, rapports récents conservés');

  verifier(/https:\/\//.test(config().web.userAgent), 'Identifiant web conforme aux règles de Wikipédia (adresse du projet)');

  fs.rmSync(dossierCorpus, { recursive: true, force: true });
  console.log(echecs ? `\n${echecs} échec(s).` : '\nTous les essais sont passés.');
  process.exitCode = echecs ? 1 : 0;
}

principal().catch(e => { console.error(e); process.exitCode = 1; });
