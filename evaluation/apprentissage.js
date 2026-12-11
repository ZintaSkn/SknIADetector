// Régression logistique régularisée utilisée par le modèle stylométrique (partagée par les bancs d'essai).
import { traits, NOMS_TRAITS } from '../src/stylometrie.js';
import { detecterMarques } from '../src/marquesIA.js';

export const vecteur = t => { const f = traits(t); const n = t.split(/\s+/).length; return [...NOMS_TRAITS.map(k => f[k]), 100 * detecterMarques(t).reduce((a, m) => a + m.poids, 0) / n]; };

export function apprendre(Xa, ya, lambda = 0.05) {
  const d = Xa[0].length;
  const mu = Array.from({ length: d }, (_, j) => Xa.reduce((a, x) => a + x[j], 0) / Xa.length);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(Xa.reduce((a, x) => a + (x[j] - mu[j]) ** 2, 0) / Xa.length) || 1);
  const Z = Xa.map(x => x.map((v, j) => (v - mu[j]) / sd[j]));
  // Poids des classes équilibrés (166 humains, 60 IA).
  const n1 = ya.filter(Boolean).length, n0 = ya.length - n1;
  const wc = c => c ? ya.length / (2 * n1) : ya.length / (2 * n0);
  let w = new Array(d).fill(0), b = 0;
  for (let it = 0; it < 3000; it++) {
    const g = new Array(d).fill(0); let gb = 0;
    for (let i = 0; i < Z.length; i++) {
      const p = 1 / (1 + Math.exp(-(b + Z[i].reduce((a, v, j) => a + v * w[j], 0))));
      const e = (p - ya[i]) * wc(ya[i]);
      for (let j = 0; j < d; j++) g[j] += e * Z[i][j];
      gb += e;
    }
    for (let j = 0; j < d; j++) w[j] -= 0.1 * (g[j] / Z.length + lambda * w[j]);
    b -= 0.1 * gb / Z.length;
  }
  return { moyennes: mu, ecarts: sd, poids: w, biais: b };
}
