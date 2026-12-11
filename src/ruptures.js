// Ruptures de style entre les parties d'un même document.
// Un auteur garde d'un chapitre à l'autre des habitudes stables (longueur des phrases, ponctuation,
// vocabulaire, première personne). Une partie qui s'écarte nettement des autres mérite une relecture :
// autre auteur, texte généré, ou simplement un genre différent (annexe, entretien retranscrit).
// Ce n'est jamais une preuve.
import { traits, probabiliteIA } from './stylometrie.js';
import { modeleIA, detecterMarques } from './marquesIA.js';
import { compterMots } from './texte.js';
import { config } from './config.js';

// Traits comparés, avec leur libellé et un écart minimal en dessous duquel une différence est jugée négligeable.
const TRAITS = {
  longueurPhrase: { lib: 'longueur moyenne des phrases (mots)', min: 2 },
  cvPhrases: { lib: 'variation de la longueur des phrases', min: 0.08 },
  virgulesParPhrase: { lib: 'virgules par phrase', min: 0.3 },
  diversite: { lib: 'diversité du vocabulaire', min: 0.02 },
  longueurMot: { lib: 'longueur moyenne des mots (lettres)', min: 0.15 },
  premierePersonne: { lib: 'première personne (pour 100 mots)', min: 0.3 },
  chiffres: { lib: 'chiffres (pour 100 mots)', min: 0.5 },
  parentheses: { lib: 'parenthèses (pour 100 mots)', min: 0.2 },
  pointVirgule: { lib: 'points-virgules et deux-points (pour 100 mots)', min: 0.2 }
};

const TITRE_CHAPITRE = /^[ \t]*(?:chapitre|partie|chapter|part|titre)\s+(?:[IVXLC]+|\d+|premi[eè]re?|deuxi[eè]me|troisi[eè]me|quatri[eè]me|cinqui[eè]me|un|deux|trois|quatre|cinq|six|one|two|three|four|five)\b[^\n]{0,120}$/gimu;
const TITRE_SECTION = /^[ \t]*(?:(?:\d{1,2}|[IVX]{1,4})[.)]?[ \t]+\p{Lu}[^\n]{2,110}|(?:introduction(?: g[ée]n[ée]rale)?|conclusion(?: g[ée]n[ée]rale)?|revue de (?:la )?litt[ée]rature|cadre th[ée]orique|m[ée]thodologie|mat[ée]riels? et m[ée]thodes?|r[ée]sultats(?: et discussion)?|discussion(?: g[ée]n[ée]rale)?|perspectives))[ \t]*:?[ \t]*$/gimu;

// Découpe la prose en parties : chapitres s'il y en a au moins 3, sinon grandes sections, sinon blocs réguliers.
export function decouperParties(texte, finProse = texte.length, { motsMin = 400, tailleBloc = 1500 } = {}) {
  const prose = texte.slice(0, finProse);
  const titres = re => { const l = []; let m; re.lastIndex = 0; while ((m = re.exec(prose)) !== null) if (!/[.;,]\s*$/.test(m[0].trim()) || /^\s*(chapitre|partie|chapter|part)/i.test(m[0])) l.push({ pos: m.index, titre: m[0].trim().slice(0, 90) }); return l; };
  let reperes = titres(TITRE_CHAPITRE), methode = 'chapitres';
  if (reperes.length < 3) { reperes = titres(TITRE_SECTION); methode = 'sections'; }
  let parties = [];
  if (reperes.length >= 3) {
    if (reperes[0].pos > 0) reperes.unshift({ pos: 0, titre: 'Début du document' });
    for (let i = 0; i < reperes.length; i++) {
      const debut = reperes[i].pos, fin = i + 1 < reperes.length ? reperes[i + 1].pos : prose.length;
      parties.push({ titre: reperes[i].titre, debut, fin });
    }
    // Les parties trop courtes (sommaire, sous-titres rapprochés) sont fusionnées avec la précédente.
    const fusion = [];
    for (const p of parties) {
      p.mots = compterMots(prose.slice(p.debut, p.fin));
      const prec = fusion[fusion.length - 1];
      if (prec && (p.mots < motsMin || prec.mots < motsMin)) {
        if (prec.mots < motsMin && p.mots >= motsMin) prec.titre = p.titre; // le titre de la partie substantielle l'emporte
        prec.fin = p.fin; prec.mots += p.mots;
      }
      else fusion.push(p);
    }
    parties = fusion.filter(p => p.mots >= motsMin);
  }
  if (parties.length < 3) {
    // Blocs réguliers d'environ tailleBloc mots, coupés en fin de paragraphe.
    methode = 'blocs';
    parties = [];
    const re = /[^\n]+/g; let m, debut = 0, n = 0;
    while ((m = re.exec(prose)) !== null) {
      n += compterMots(m[0]);
      if (n >= tailleBloc) { parties.push({ titre: '', debut, fin: m.index + m[0].length, mots: n }); debut = m.index + m[0].length; n = 0; }
    }
    if (n >= motsMin) parties.push({ titre: '', debut, fin: prose.length, mots: n });
    else if (parties.length && n) { parties[parties.length - 1].fin = prose.length; parties[parties.length - 1].mots += n; }
    parties.forEach((p, i) => { p.titre = `Bloc ${i + 1}`; });
  }
  return { methode, parties };
}

const mediane = l => { const s = [...l].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Pour chaque partie : écart de style aux autres parties, et indice IA du modèle stylométrique
// calculé sur la partie entière (plus fiable qu'à l'échelle d'un paragraphe).
export function rupturesStyle(texte, finProse = texte.length, { modele = modeleIA() } = {}) {
  const cfg = config().ruptures || {};
  const seuil = cfg.seuil ?? 4.5;
  const ecartIA = cfg.ecartIndiceIA ?? 0.25;
  const { methode, parties } = decouperParties(texte, finProse, cfg);
  if (parties.length < 3) return { applicable: false, raison: 'document trop court : il faut au moins trois parties de 400 mots', methode, parties: [], ruptures: 0 };
  for (const p of parties) {
    const t = texte.slice(p.debut, p.fin);
    p.traits = traits(t);
    const densite = (100 * detecterMarques(t).reduce((a, m) => a + m.poids, 0)) / Math.max(1, p.mots);
    p.indiceIA = modele ? probabiliteIA(modele, p.traits, densite) : null;
  }
  // Pour chaque trait : médiane du document et écart robuste (MAD), avec un plancher pour ne pas
  // grossir des différences minimes quand les parties se ressemblent beaucoup.
  const ref = {};
  for (const [c, d] of Object.entries(TRAITS)) {
    const v = parties.map(p => p.traits[c]);
    const med = mediane(v);
    ref[c] = { med, ecart: Math.max(1.4826 * mediane(v.map(x => Math.abs(x - med))), d.min) };
  }
  const medIA = modele ? mediane(parties.map(p => p.indiceIA)) : null;
  for (const p of parties) {
    const z = Object.entries(TRAITS).map(([c, d]) => ({ trait: c, libelle: d.lib, valeur: p.traits[c], reference: ref[c].med, z: (p.traits[c] - ref[c].med) / ref[c].ecart }))
      .sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
    // Distance : moyenne quadratique des trois traits les plus éloignés (un changement d'auteur
    // se voit sur quelques habitudes, pas sur toutes).
    p.distance = Math.sqrt(z.slice(0, 3).reduce((a, x) => a + Math.min(x.z * x.z, 36), 0) / 3);
    p.ecarts = z.filter(x => Math.abs(x.z) >= 2).slice(0, 3);
    p.ruptureStyle = p.distance >= seuil && p.ecarts.length >= 2;
    p.ruptureIA = modele ? p.indiceIA >= (cfg.indiceIAMin ?? 0.5) && p.indiceIA - medIA >= ecartIA : false;
    p.rupture = p.ruptureStyle || p.ruptureIA;
    delete p.traits;
  }
  return { applicable: true, methode, seuil, indiceIAMedian: medIA, parties, ruptures: parties.filter(p => p.rupture).length };
}