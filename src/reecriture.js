// Propositions de réécriture.
// 1. Corrections locales sûres (résidus, tirets longs, formules de chatbot, Markdown) appliquées automatiquement.
// 2. Conseils par passage (vocabulaire, constructions, passages similaires à une source).
// 3. Plan de réduction de la similarité sous le seuil visé : citer ou reformuler en citant, jamais masquer.
// 4. Réécriture assistée par Claude (facultative), sur autorisation explicite de l'auteur.
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { FICHIER_SKILL } from './marqueurs.js';
import { config } from './config.js';

const ALTERNATIVES = {
  crucial: 'nécessaire, ou dire ce qui dépend de ce point', essentiel: 'nécessaire, ou supprimer', primordial: 'premier, prioritaire, ou supprimer',
  incontournable: 'supprimer, ou dire pourquoi on ne peut s\'en passer', 'temoigne de': 'montre', souligne: 'montre, indique', 'met en lumiere': 'montre',
  'met en valeur': 'montre', "s'inscrit dans": 'relève de, fait partie de', favoriser: 'augmenter, faciliter (préciser comment)', renforcer: 'augmenter (préciser de combien)',
  consolider: 'préciser l\'action réelle', ameliorer: 'préciser ce qui change et de combien', durable: 'préciser la durée', perenne: 'préciser la durée',
  meticuleux: 'décrire la procédure suivie', precieux: 'utile, ou dire à quoi', 'de plus': 'supprimer ou commencer par le fait', 'en outre': 'supprimer ou commencer par le fait',
  veritable: 'supprimer', indeniable: 'donner la preuve, ou supprimer', 'enjeu majeur': 'nommer l\'enjeu précis', 'role crucial': 'dire le rôle exact',
  'tournant majeur': 'dater et décrire le changement', 'en somme': 'supprimer', susciter: 'provoquer, entraîner', interaction: 'relation (préciser laquelle)',
  delve: 'examine, study', crucial_en: 'important, or state what depends on it', enhance: 'improve (say how much)', foster: 'encourage, build', showcase: 'show',
  underscore: 'show', highlight: 'show', pivotal: 'central, or state why', landscape: 'field, market (name it)', tapestry: 'remove', testament: 'shows that',
  additionally: 'also, or remove', 'align with': 'match, follow', boast: 'has', garner: 'get, receive', meticulous: 'describe the procedure', vibrant: 'remove',
  intricate: 'complex (say how)', interplay: 'relation (name it)', valuable: 'useful (say for what)', enduring: 'lasting (give the duration)', key: 'main, or remove'
};

const CONSEILS_CATEGORIE = {
  vocabulaire: 'Mot surreprésenté dans les textes générés. Remplacez-le par un fait, un chiffre ou un mot plus simple.',
  emphase: 'Formule qui gonfle l\'importance du sujet sans fait précis. Donnez le fait ou supprimez la formule.',
  formule: 'Formule de remplissage. Supprimez-la ou remplacez-la par l\'information qu\'elle annonce.',
  chatbot: 'Formule de conversation de chatbot. Supprimez-la du texte.',
  construction: 'Construction typique (parallélisme, commentaire au participe). Écrivez directement l\'idée.',
  ponctuation: 'Tiret long. Remplacez-le par une virgule, un deux-points ou des parenthèses.',
  forme: 'Mise en forme résiduelle (Markdown, Title Case, emoji). Corrigez la mise en forme.',
  gabarit: 'Gabarit non rempli. Complétez l\'information ou retirez le passage.',
  residu: 'Résidu d\'outil d\'IA. À supprimer : il signale un copier-coller depuis un assistant.'
};

function alternative(nom) {
  const k = nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return ALTERNATIVES[k] || null;
}

// Corrections automatiques sûres : elles ne changent ni les idées ni les faits.
export function correctionsSures(texte) {
  const journal = [];
  let t = texte;
  const appliquer = (re, rempl, libelle) => {
    const n = (t.match(re) || []).length;
    if (n) { t = t.replace(re, rempl); journal.push(`${libelle} : ${n}`); }
  };
  appliquer(/[?&]utm_[a-z]+=[^\s&)]*/gi, '', 'Paramètres utm_ retirés des liens');
  appliquer(/\b(?:turn\d+search\d+|contentReference\[[^\]]*\](?:\{[^}]*\})?|oaicite:\d+|:contentReference|oai_citation[^\s]*|attributableIndex[^\s]*|attached_file[^\s]*)/g, '', 'Résidus d\'outil retirés');
  appliquer(/\s*—\s*/g, ', ', 'Tirets longs remplacés par une virgule');
  appliquer(/\*\*([^*\n]+)\*\*/g, '$1', 'Gras Markdown retiré');
  appliquer(/^#{1,6}\s+/gm, '', 'Dièses de titres Markdown retirés');
  appliquer(/(?:^|(?<=[.!?]\s))(?:Bien sûr|Certainement|Of course|Certainly)\s*!\s*/gm, '', 'Formules de chatbot retirées');
  appliquer(/[^.!?\n]*\b(?:J['’]espère que cela vous aide|N['’]hésitez pas à|I hope this helps|Let me know if)[^.!?\n]*[.!?]\s*/gi, '', 'Phrases d\'adresse au lecteur retirées');
  appliquer(/(^|[.!?]\s+|\n)(?:En conclusion|En résumé|Dans l['’]ensemble|En somme),\s*(\p{L})/gu, (_, a, l) => a + l.toUpperCase(), 'Ouvertures « En conclusion, » retirées');
  appliquer(/ ,/g, ',', 'Espaces avant virgule');
  return { texte: t, journal };
}

export function conseils(texte, analyseIA, analyseSim) {
  const seuil = analyseIA.seuil;
  const items = [];
  for (const s of analyseIA.segments) {
    if (s.score < seuil) continue;
    for (const m of s.marques) {
      const alt = alternative(m.nom);
      items.push({
        type: 'ia', debut: m.debut, fin: m.fin, extrait: texte.slice(m.debut, m.fin).slice(0, 200), marque: m.nom, categorie: m.categorie,
        conseil: CONSEILS_CATEGORIE[m.categorie] + (alt ? ` Piste : ${alt}.` : '')
      });
    }
    if (s.cv !== null && s.cv < 0.3) {
      items.push({ type: 'ia', debut: s.debut, fin: s.debut, extrait: texte.slice(s.debut, s.debut + 160), marque: 'phrases de longueur très régulière', categorie: 'rythme',
        conseil: `Les phrases de ce passage ont presque toutes la même longueur (coefficient de variation ${s.cv.toFixed(2)}). Variez la construction selon ce que chaque phrase dit.` });
    }
  }
  for (const p of analyseSim.passages) {
    const src = analyseSim.sourcesInfos[p.source];
    items.push({
      type: 'similarite', debut: p.debut, fin: p.fin, extrait: texte.slice(p.debut, p.fin).slice(0, 300), mots: p.mots, source: src,
      conseil: p.bibliographie ? 'Entrée de bibliographie : normal, aucune action.'
        : p.citation ? `Citation entre guillemets (${p.mots} mots) identique à « ${src?.titre} ». Vérifiez qu'elle est référencée avec la page exacte. Si elle dépasse trois lignes, résumez-la avec vos mots et citez la source : les longues citations comptent dans le taux de similitude.`
        : `${p.mots} mots identiques à « ${src?.titre} ». Soit vous mettez le passage entre guillemets avec sa référence (citation), soit vous le reformulez entièrement avec vos mots en gardant l'appel de citation. Changer quelques mots sans citer reste du plagiat.`
    });
  }
  return items.sort((a, b) => a.debut - b.debut);
}

// Plan de réduction : passages non cités à traiter en priorité pour passer sous le seuil visé.
export function planReduction(analyseSim) {
  const cfg = config().seuils;
  const cible = Math.min(cfg.similariteCible ?? 10, cfg.similariteCAMES ?? 20);
  const total = analyseSim.motsTotal;
  const enTrop = Math.max(0, analyseSim.tauxSimilarite - cible);
  const aTraiter = [];
  if (enTrop > 0) {
    let gagne = 0;
    const tries = analyseSim.passages.filter(p => !p.bibliographie).sort((a, b) => (a.citation - b.citation) || (b.mots - a.mots));
    for (const p of tries) {
      if (gagne >= enTrop) break;
      aTraiter.push(p); gagne += (100 * p.mots) / total;
    }
  }
  return {
    cible, seuilCAMES: cfg.similariteCAMES ?? 20, tauxActuel: analyseSim.tauxSimilarite,
    pointsAReduire: enTrop, passages: aTraiter,
    tauxApres: Math.max(0, analyseSim.tauxSimilarite - aTraiter.reduce((a, p) => a + (100 * p.mots) / total, 0)),
    remarque: 'Estimation : un passage reformulé avec vos mots ne compte plus, un passage mis entre guillemets reste compté par la plupart des logiciels (Compilatio inclut les citations dans le taux de similitude sauf réglage contraire).'
  };
}

export function modeleDeclaration() {
  const md = fs.readFileSync(FICHIER_SKILL, 'utf8');
  return (md.match(/«\s*(Je déclare avoir utilisé[^»]+)»/) || [])[1]?.trim() || '';
}

// ---------- Réécriture assistée par Claude (facultative) ----------
const CONSIGNES = `Tu reçois un passage d'un travail universitaire et la liste des problèmes détectés.
Réécris uniquement ce passage en appliquant les règles ci-dessus.
Garde les idées, les résultats, les chiffres et les références de l'auteur. N'ajoute aucun fait, chiffre ni référence.
Si le passage reprend une source indiquée, reformule-le entièrement avec d'autres mots et une autre construction, et garde un appel de citation vers cette source sous la forme [Source : titre, à compléter selon la norme du document].
Si une information manque, mets un crochet explicite (« [préciser ...] »).
Réponds avec le passage réécrit, puis une ligne contenant exactement POINTS À VÉRIFIER, puis la liste numérotée des points à vérifier par l'auteur.`;

export async function reecrireAvecClaude(texte, elements, { autorisation, journal = () => {} } = {}) {
  if (!autorisation) throw new Error("Réécriture assistée refusée : l'auteur doit confirmer que le règlement de son établissement autorise cette aide (production substantielle) et qu'il la déclarera.");
  const cfg = config().reecriture;
  const client = new Anthropic();
  const systeme = fs.readFileSync(FICHIER_SKILL, 'utf8').replace(/^---[\s\S]*?---/, '').trim() + '\n\n' + CONSIGNES;
  const liste = elements.slice(0, cfg.passagesMax || 40);
  const resultats = [];
  let suivant = 0;
  async function travailleur() {
    while (suivant < liste.length) {
      const i = suivant++;
      const el = liste[i];
      const passage = texte.slice(el.debut, el.fin);
      const problemes = el.problemes.join('\n- ');
      journal(`Réécriture assistée : passage ${i + 1} sur ${liste.length}`);
      try {
        const rep = await client.beta.messages.create({
          model: cfg.modele || 'claude-opus-5-5',
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          thinking: { type: 'adaptive' },
          output_config: { effort: 'medium' },
          system: systeme,
          messages: [{ role: 'user', content: `Problèmes détectés :\n- ${problemes}\n\nPassage :\n<<<\n${passage}\n>>>` }]
        });
        if (rep.stop_reason === 'refusal') { resultats[i] = { ...el, original: passage, erreur: 'Demande refusée par le modèle.' }; continue; }
        const sortie = rep.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
        const [proposition, points = ''] = sortie.split(/\n\s*POINTS À VÉRIFIER\s*:?\s*\n/);
        resultats[i] = { ...el, original: passage, proposition: proposition.trim(), points: points.trim(), tronque: rep.stop_reason === 'max_tokens' };
      } catch (e) {
        resultats[i] = { ...el, original: passage, erreur: e instanceof Anthropic.AuthenticationError ? `Identifiants API absents ou invalides (ant auth login ou ANTHROPIC_API_KEY).${process.env.ANTHROPIC_AUTH_TOKEN && !process.env.ANTHROPIC_API_KEY ? ' Une variable ANTHROPIC_AUTH_TOKEN est définie : elle passe avant la connexion ant ; supprimez-la si elle ne vient pas de la Console Anthropic.' : ''}` : e.message };
      }
    }
  }
  await Promise.all([travailleur(), travailleur(), travailleur()]);
  return resultats;
}

// Passages proposés à la réécriture assistée : segments IA signalés et passages du plan de réduction.
export function passagesAReecrire(texte, analyseIA, plan, analyseSim) {
  const el = [];
  for (const s of analyseIA.segments) {
    if (s.score < analyseIA.seuil) continue;
    const noms = [...new Set(s.marques.map(m => m.nom))].slice(0, 15);
    el.push({ debut: s.debut, fin: s.fin, origine: 'ia', problemes: [`Marques d'écriture IA : ${noms.join(', ') || 'rythme régulier'}`] });
  }
  for (const p of plan.passages) {
    if (p.citation) continue;
    const src = analyseSim.sourcesInfos[p.source];
    el.push({ debut: p.debut, fin: p.fin, origine: 'similarite', problemes: [`${p.mots} mots identiques à la source « ${src?.titre} »${src?.url ? ' (' + src.url + ')' : ''}`] });
  }
  return el.sort((a, b) => a.debut - b.debut);
}
