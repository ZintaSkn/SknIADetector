import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.join(RACINE, 'data');

export function chemin(...p) { return path.join(RACINE, ...p); }

export function lireJSON(fichier, defaut) {
  try { return JSON.parse(fs.readFileSync(fichier, 'utf8')); } catch { return defaut; }
}

export function ecrireJSON(fichier, obj) {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  fs.writeFileSync(fichier, JSON.stringify(obj, null, 2), 'utf8');
}

export function config() {
  return lireJSON(chemin('config.json'), {});
}

export const pause = ms => new Promise(r => setTimeout(r, ms));
