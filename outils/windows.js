// Fabrique la version Windows sans installation : site/SknIADetector-<version>-windows.zip
// Contenu : l'application (mêmes fichiers que l'archive standard), ses dépendances, node.exe (Node.js, licence MIT)
// et un lanceur « Lancer SknIADetector.cmd ». Rien à installer : décompresser puis double-cliquer.
// À lancer après outils/paquet.js : node outils/windows.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import JSZip from 'jszip';
import { RACINE } from '../src/config.js';

if (process.platform !== 'win32') { console.error('À lancer sous Windows (copie node.exe de cette machine).'); process.exit(1); }
const version = JSON.parse(fs.readFileSync(path.join(RACINE, 'package.json'), 'utf8')).version;
const zipStandard = path.join(RACINE, 'site', `SknIADetector-${version}.zip`);
if (!fs.existsSync(zipStandard)) { console.error('Lancez d\'abord : node outils/paquet.js'); process.exit(1); }

const travail = fs.mkdtempSync(path.join(os.tmpdir(), 'sknia-win-'));
const app = path.join(travail, 'SknIADetector');
const zip = await JSZip.loadAsync(fs.readFileSync(zipStandard));
for (const [nom, f] of Object.entries(zip.files)) {
  const cible = path.join(travail, nom);
  if (!cible.startsWith(travail + path.sep)) throw new Error('chemin suspect dans l\'archive : ' + nom);
  if (f.dir) fs.mkdirSync(cible, { recursive: true });
  else { fs.mkdirSync(path.dirname(cible), { recursive: true }); fs.writeFileSync(cible, await f.async('nodebuffer')); }
}
fs.cpSync(path.join(RACINE, 'node_modules'), path.join(app, 'node_modules'), { recursive: true });
// Moteur ONNX : seul le binaire Windows de cette architecture est utile ; onnxruntime-web ne sert qu'au navigateur.
const bin = path.join(app, 'node_modules', 'onnxruntime-node', 'bin');
for (const d of fs.readdirSync(bin)) for (const plateforme of fs.readdirSync(path.join(bin, d))) {
  if (plateforme !== 'win32') fs.rmSync(path.join(bin, d, plateforme), { recursive: true, force: true });
  else for (const arch of fs.readdirSync(path.join(bin, d, plateforme))) if (arch !== process.arch) fs.rmSync(path.join(bin, d, plateforme, arch), { recursive: true, force: true });
}
fs.rmSync(path.join(app, 'node_modules', 'onnxruntime-web'), { recursive: true, force: true });
// Modèle multilingue embarqué (118 Mo) : l'analyse des traductions marche hors ligne dès le premier lancement.
const { dossierModeles, modelePresent, MODELE } = await import('../src/semantique.js');
if (!modelePresent()) { console.error('Modèle absent : lancez d\'abord node src/cli.js modele'); process.exit(1); }
fs.cpSync(path.join(dossierModeles(), MODELE), path.join(app, 'modeles', MODELE), { recursive: true, filter: s => !s.endsWith('.partiel') });
fs.mkdirSync(path.join(app, 'node'));
fs.copyFileSync(process.execPath, path.join(app, 'node', 'node.exe'));

fs.writeFileSync(path.join(app, 'Lancer SknIADetector.cmd'), [
  '@echo off',
  'chcp 65001 >nul',
  'title SknIADetector',
  'cd /d "%~dp0"',
  'echo SknIADetector demarre. Gardez cette fenetre ouverte pendant l\'utilisation ; fermez-la pour arreter.',
  'echo.',
  '"%~dp0node\\node.exe" src\\cli.js serveur --ouvrir',
  'if errorlevel 1 pause',
  ''
].join('\r\n'), 'utf8');

fs.writeFileSync(path.join(app, 'LISEZ-MOI.txt'), [
  `SknIADetector ${version} pour Windows (sans installation)`,
  '',
  '1. Décompressez cette archive dans un dossier (clic droit > Extraire tout).',
  '2. Double-cliquez sur « Lancer SknIADetector.cmd ».',
  '3. L\'interface s\'ouvre dans votre navigateur (http://127.0.0.1:8765).',
  '   Gardez la fenêtre noire ouverte pendant l\'utilisation ; fermez-la pour arrêter.',
  '',
  'Au premier lancement, Windows SmartScreen peut afficher « Windows a protégé votre ordinateur » :',
  'le lanceur n\'est pas signé. Cliquez sur « Informations complémentaires » puis « Exécuter quand même ».',
  'Le pare-feu ne devrait rien demander : le logiciel n\'écoute que sur cet ordinateur (127.0.0.1).',
  '',
  'Vos documents restent sur votre ordinateur. Les rapports sont enregistrés dans le dossier « rapports ».',
  'Mode d\'emploi complet : README.md. Résultats d\'évaluation : EVALUATION.md.',
  ''
].join('\r\n'), 'utf8');

fs.writeFileSync(path.join(app, 'node', 'LICENCE-Node.js.txt'), `node.exe : Node.js ${process.version} (https://nodejs.org), distribué sans modification.

Node.js is licensed for use as follows:

Copyright Node.js contributors. All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

Node.js inclut des composants tiers sous leurs propres licences : voir https://github.com/nodejs/node/blob/main/LICENSE
`, 'utf8');

const sortie = path.join(RACINE, 'site', `SknIADetector-${version}-windows.zip`);
fs.rmSync(sortie, { force: true });
execFileSync('tar', ['-a', '-c', '-f', sortie, '-C', travail, 'SknIADetector'], { stdio: 'inherit' });
fs.rmSync(travail, { recursive: true, force: true });
console.log(`${sortie} (${(fs.statSync(sortie).size / 1048576).toFixed(1)} Mo)`);
