// Outils de base sur le texte : normalisation, mots avec positions, phrases, zones exclues.

export function sansAccents(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export function normaliserMot(m) {
  return sansAccents(m.toLowerCase()).replace(/[’']/g, '');
}

// Renvoie les mots avec leur position dans le texte d'origine.
export function mots(texte) {
  const res = [];
  const re = /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu;
  let m;
  while ((m = re.exec(texte)) !== null) {
    res.push({ brut: m[0], norm: normaliserMot(m[0]), debut: m.index, fin: m.index + m[0].length });
  }
  return res;
}

export function compterMots(texte) {
  const m = texte.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu);
  return m ? m.length : 0;
}

// Découpe en phrases en gardant les positions.
export function phrases(texte) {
  const res = [];
  // Un point suivi d'autre chose qu'un espace (URL, 3.5, p.12) ne termine pas la phrase.
  const re = /(?:[^.!?…\n]|[.!?…](?![\s.!?…]|$))+(?:[.!?…]+|\n|$)/gu;
  let m;
  while ((m = re.exec(texte)) !== null) {
    const t = m[0];
    if (!t.trim()) { if (m[0].length === 0) re.lastIndex++; continue; }
    const decal = t.length - t.trimStart().length;
    res.push({ texte: t.trim(), debut: m.index + decal, fin: m.index + t.trimEnd().length });
  }
  return res;
}

// Paragraphes (séparés par une ligne vide ou un saut de ligne simple).
export function paragraphes(texte) {
  const res = [];
  const re = /[^\n]+/g;
  let m;
  while ((m = re.exec(texte)) !== null) {
    if (m[0].trim()) res.push({ texte: m[0], debut: m.index, fin: m.index + m[0].length });
  }
  return res;
}

// Zones entre guillemets (citations) : « ... », “ ... ”, " ... ".
export function zonesCitations(texte) {
  const zones = [];
  const motifs = [/«[^«»]{1,3000}»/g, /“[^“”]{1,3000}”/g, /"[^"\n]{1,3000}"/g];
  for (const re of motifs) {
    let m;
    while ((m = re.exec(texte)) !== null) zones.push([m.index, m.index + m[0].length]);
  }
  return fusionnerZones(zones);
}

// Début de la bibliographie : dernier titre de ce type dans le dernier tiers du document.
export function debutBibliographie(texte) {
  const re = /^[ \t]*(?:\d+[.)]?\s*)?(bibliographie|r[ée]f[ée]rences(?: bibliographiques)?|references|bibliography|webographie|liste des r[ée]f[ée]rences|sources(?: et bibliographie)?)[ \t]*:?[ \t]*$/gimu;
  let m, pos = -1, secours = -1;
  while ((m = re.exec(texte)) !== null) {
    if (m.index > texte.length * 0.5) pos = m.index;
    // Document court ou annexes longues : titre accepté plus tôt s'il est suivi d'au moins 3 lignes datées (références).
    else if ((texte.slice(m.index, m.index + 4000).match(/^.{10,}\b(1[5-9]\d\d|20[0-4]\d)[a-z]?\b.*$/gmu) || []).length >= 3) secours = m.index;
  }
  return pos >= 0 ? pos : secours;
}

export function fusionnerZones(zones) {
  const z = zones.slice().sort((a, b) => a[0] - b[0]);
  const res = [];
  for (const [d, f] of z) {
    if (res.length && d <= res[res.length - 1][1]) res[res.length - 1][1] = Math.max(res[res.length - 1][1], f);
    else res.push([d, f]);
  }
  return res;
}

export function dansZones(pos, zones) {
  let g = 0, d = zones.length - 1;
  while (g <= d) {
    const mi = (g + d) >> 1;
    if (pos < zones[mi][0]) d = mi - 1;
    else if (pos >= zones[mi][1]) g = mi + 1;
    else return true;
  }
  return false;
}

export function echapperHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function echapperRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Hachage 53 bits (cyrb53), suffisant pour des empreintes sans collision pratique.
export function hacher(str, graine = 0) {
  let h1 = 0xdeadbeef ^ graine, h2 = 0x41c6ce57 ^ graine;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
