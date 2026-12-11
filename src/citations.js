// Citations prêtes à l'emploi, en APA 7 et en ISO 690, à partir de métadonnées normalisées :
// { auteurs: [{ nom, prenom }], annee, titre, revue, volume, numero, pages, editeur, doi, url, type, consulte }
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const dateFr = d => `${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`;
const initiales = p => (p || '').split(/[\s-]+/).filter(Boolean).map(x => x[0].toUpperCase() + '.').join(p?.includes('-') ? '-' : ' ');
const point = s => (s && !/[.?!]$/.test(s) ? s + '.' : s || '');

// « Prénom Nom » ou « Nom, Prénom » -> { nom, prenom }. Le dernier mot est pris pour le nom, sauf particules.
export function decouperNom(complet) {
  const s = String(complet || '').trim();
  if (!s) return null;
  if (s.includes(',')) { const [nom, prenom] = s.split(',').map(x => x.trim()); return { nom, prenom }; }
  const m = s.split(/\s+/);
  if (m.length === 1) return { nom: m[0], prenom: '' };
  let i = m.length - 1;
  while (i > 1 && /^(de|du|des|da|van|von|der|le|la|ben|ibn|el|al)$/i.test(m[i - 1])) i--;
  return { nom: m.slice(i).join(' '), prenom: m.slice(0, i).join(' ') };
}

function auteursAPA(a) {
  if (!a?.length) return '';
  const f = x => x.prenom ? `${x.nom}, ${initiales(x.prenom)}` : x.nom;
  if (a.length === 1) return f(a[0]);
  if (a.length <= 20) return a.slice(0, -1).map(f).join(', ') + ', & ' + f(a[a.length - 1]);
  return a.slice(0, 19).map(f).join(', ') + ', ... ' + f(a[a.length - 1]);
}

export function apa(m) {
  const consulte = m.consulte ? new Date(m.consulte) : new Date();
  if (m.type === 'Wikipédia') return `${point(m.titre)} (s.d.). Dans Wikipédia. Consulté le ${dateFr(consulte)}, à l'adresse ${m.url}`;
  if (!m.auteurs?.length && !m.titre) return '[À compléter : auteur, année, titre, éditeur ou revue]';
  const auteurs = auteursAPA(m.auteurs);
  const annee = `(${m.annee || 's.d.'})`;
  let s = auteurs ? `${point(auteurs)} ${annee}. ${point(m.titre)}` : `${point(m.titre)} ${annee}.`;
  if (m.revue) {
    s += ` ${m.revue}`;
    if (m.volume) s += `, ${m.volume}${m.numero ? `(${m.numero})` : ''}`;
    if (m.pages) s += `, ${m.pages}`;
    s += '.';
  } else if (m.editeur) s += ` ${point(m.editeur)}`;
  if (m.doi) s += ` https://doi.org/${m.doi}`;
  else if (m.url) s += ` ${m.url}`;
  return s;
}

export function iso690(m) {
  const consulte = m.consulte ? new Date(m.consulte) : new Date();
  if (m.type === 'Wikipédia') return `${point(m.titre)} Wikipédia [en ligne]. [Consulté le ${dateFr(consulte)}]. Disponible à l'adresse : ${m.url}`;
  if (!m.auteurs?.length && !m.titre) return '[À compléter : NOM, Prénom. Titre. Lieu : Éditeur, année.]';
  const a = (m.auteurs || []).slice(0, 3).map(x => x.prenom ? `${x.nom.toUpperCase()}, ${x.prenom}` : x.nom.toUpperCase()).join(', ') + ((m.auteurs || []).length > 3 ? ', et al' : '');
  let s = a ? `${point(a)} ` : '';
  s += point(m.titre);
  if (m.revue) s += ` ${m.revue}. ${m.annee || 's.d.'}${m.volume ? `, vol. ${m.volume}` : ''}${m.numero ? `, no ${m.numero}` : ''}${m.pages ? `, p. ${m.pages}` : ''}.`;
  else s += ` ${m.editeur ? m.editeur + ', ' : ''}${m.annee || 's.d.'}.`;
  if (m.doi) s += ` DOI ${m.doi}.`;
  else if (m.url) s += ` Disponible à l'adresse : ${m.url} [consulté le ${dateFr(consulte)}].`;
  return s;
}
