// Projet LaTeX envoyé en .zip : extraction confinée et bornée (chemins, nombre de fichiers, taille décompressée).
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

export class ErreurArchive extends Error {}

// Projet LaTeX en .zip : seuls les fichiers texte LaTeX sont extraits, dans un dossier temporaire.
export async function deziperLatex(fichierZip, dossier) {
  const zip = await JSZip.loadAsync(fs.readFileSync(fichierZip));
  const entrees = Object.values(zip.files).filter(f => !f.dir);
  if (entrees.length > 5000) throw new ErreurArchive('Archive refusée : plus de 5000 fichiers.');
  const racine = path.resolve(dossier);
  const MAX = 200 * 1024 * 1024;
  const utiles = entrees.filter(f => /\.(tex|bib|bbl|sty|cls|txt)$/i.test(f.name));
  // Taille annoncée vérifiée AVANT toute décompression (archive piégée : quelques Ko qui se décompressent en Go).
  const annonce = utiles.reduce((a, f) => a + (f._data?.uncompressedSize ?? 0), 0);
  if (annonce > MAX || utiles.some(f => f._data?.uncompressedSize == null)) throw new ErreurArchive('Archive refusée : plus de 200 Mo de LaTeX décompressé, ou taille non indiquée.');
  let total = 0, principal = null;
  for (const f of utiles) {
    const cible = path.resolve(racine, f.name);
    if (!cible.startsWith(racine + path.sep)) throw new ErreurArchive(`Archive refusée : chemin interdit (${f.name}).`);
    const contenu = await f.async('nodebuffer');
    total += contenu.length;
    // Contrôle réel : une archive peut mentir sur la taille annoncée.
    if (total > MAX || contenu.length > (f._data.uncompressedSize || 0) + 1024) throw new ErreurArchive('Archive refusée : taille décompressée différente de la taille annoncée, ou plus de 200 Mo.');
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    fs.writeFileSync(cible, contenu);
    if (/\.tex$/i.test(f.name) && /\\documentclass/.test(contenu.toString('utf8')) && (!principal || cible.length < principal.length)) principal = cible;
  }
  if (!principal) throw new ErreurArchive("Aucun fichier .tex contenant \\documentclass dans l'archive.");
  return principal;
}

