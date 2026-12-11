// Fabrique l'archive de distribution site/SknIADetector-<version>.zip.
// Exclus : node_modules, rapports (documents analysés), corpus, fichiers temporaires,
// état local de la mise à jour et résumés HAL bruts (re-téléchargeables avec evaluation/collecter.js).
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { RACINE } from '../src/config.js';

const version = JSON.parse(fs.readFileSync(path.join(RACINE, 'package.json'), 'utf8')).version;
const EXCLUS = [/^node_modules\//, /^rapports\//, /^corpus\//, /^site\//, /^test\/tmp\//, /^data\/etat-maj\.json$/, /^data\/index-corpus\.json$/, /^evaluation\/donnees\/humains\.json$/, /^evaluation\/donnees\/theses-bilingues\.json$/, /^data\/index-semantique\.json$/, /^data\/modeles\//, /^modeles\//, /^\.claude\//, /(^|\/)\.git\//];
const zip = new JSZip();
const dossier = zip.folder('SknIADetector');
let n = 0;
(function parcourir(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const abs = path.join(d, e.name);
    const rel = path.relative(RACINE, abs).replace(/\\/g, '/') + (e.isDirectory() ? '/' : '');
    if (EXCLUS.some(r => r.test(rel))) continue;
    if (e.isDirectory()) parcourir(abs);
    else { dossier.file(rel, fs.readFileSync(abs)); n++; }
  }
})(RACINE);
for (const d of ['corpus', 'rapports']) dossier.file(`${d}/.garder`, '');
fs.mkdirSync(path.join(RACINE, 'site'), { recursive: true });
const sortie = path.join(RACINE, 'site', `SknIADetector-${version}.zip`);
fs.writeFileSync(sortie, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
console.log(`${n} fichiers -> ${sortie} (${(fs.statSync(sortie).size / 1024).toFixed(0)} Ko)`);
