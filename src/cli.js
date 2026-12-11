#!/usr/bin/env node
// Ligne de commande : node src/cli.js <commande> [options]
import fs from 'node:fs';
import path from 'node:path';
import { analyserDocument } from './analyse.js';
import { ecrireSorties, ecrireReecriture, bilanTexte } from './sorties.js';
import { mettreAJourMarqueurs, listerCandidats, appliquerValidation, etatMiseAJour } from './miseAJour.js';
import { calibrer } from './marquesIA.js';
import { indexerCorpus } from './similarite.js';
import { extraire, EXTENSIONS } from './extraction.js';
import { passagesAReecrire, reecrireAvecClaude } from './reecriture.js';
import { config } from './config.js';

const AIDE = `SknIADetector : similitude et marques d'écriture IA

  analyser <fichier | lien Google Docs> [--sans-web | --approfondi] [--reecrire --autorise]
        --approfondi : teste jusqu'à 3000 phrases sur le web (recherche web : 30 min au plus) au lieu de 400 (4 min).
        La vérification des références et la comparaison par le sens s'ajoutent à cette durée.
        Analyse un document (.docx, .pdf, .tex, .txt, Google Docs, 1500 pages au plus)
        et écrit le rapport HTML, le résumé JSON, les conseils et la version de travail dans rapports/.
        --reecrire --autorise : demande à Claude une réécriture des passages signalés.
        À n'utiliser que si le règlement de votre établissement autorise cette aide.
  maj                     Met à jour les marqueurs (Wikipédia...) et la veille sur les publications.
  candidats               Liste les marqueurs trouvés par la mise à jour, en attente de validation.
  valider <id...|tous>    Ajoute des candidats aux marqueurs actifs.
  rejeter <id...|tous>    Écarte des candidats.
  corpus                  Réindexe le dossier corpus/ (vos documents de référence).
  calibrer --humain <dossier> --ia <dossier>
                          Ajuste l'indice IA sur des textes d'origine connue et mesure sa précision.
  modele                  Télécharge le modèle multilingue (118 Mo) qui repère traductions et paraphrases.
  serveur                 Lance l'interface dans le navigateur.
`;

const args = process.argv.slice(2);
const cmd = args[0];
const option = n => args.includes(n);
const valeur = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const journal = m => console.log('  ' + m);

async function textesDossier(d) {
  const res = [];
  for (const f of fs.readdirSync(d)) {
    if (!EXTENSIONS.includes(path.extname(f).toLowerCase())) continue;
    try { res.push((await extraire(path.join(d, f))).texte); } catch (e) { journal(`${f} ignoré : ${e.message}`); }
  }
  return res;
}

async function principal() {
  switch (cmd) {
    case 'analyser': {
      const source = args[1];
      if (!source) return console.log(AIDE);
      const etat = etatMiseAJour();
      if (etat.aFaire) journal(`Marqueurs non mis à jour depuis plus de ${config().miseAJour.joursEntreMAJ} jours : lancez « node src/cli.js maj ».`);
      if (etat.revisionSkillDepassee) journal(`Le SKILL.md prévoyait une révision en ${etat.revisionSkill} : relisez-le.`);
      const r = await analyserDocument(source, { web: !option('--sans-web'), approfondi: option('--approfondi'), journal });
      const f = ecrireSorties(r);
      console.log(`\n${r.document.nom}\n`);
      console.log(bilanTexte(r));
      console.log(`\nRapport : ${f.rapport}\nConseils : ${f.conseils}\nVersion de travail : ${f.versionTravail}`);
      if (option('--reecrire')) {
        const el = passagesAReecrire(r.texte, r.ia, r.plan, r.similarite);
        console.log(`\nRéécriture assistée de ${Math.min(el.length, config().reecriture.passagesMax)} passage(s)...`);
        const res = await reecrireAvecClaude(r.texte, el, { autorisation: option('--autorise'), journal });
        console.log(`Réécriture : ${ecrireReecriture(r, res)}`);
      }
      break;
    }
    case 'maj': await mettreAJourMarqueurs(journal); break;
    case 'candidats': {
      const c = listerCandidats();
      if (!c.length) return console.log('Aucun candidat en attente.');
      for (const x of c) console.log(`${x.id}  ${x.terme}  [${x.langue}] ${x.precision ? '(' + x.precision + ') ' : ''}· ${x.section} · ${x.references} réf. · ${x.source}`);
      break;
    }
    case 'valider': case 'rejeter': {
      const ids = args.slice(1).includes('tous') ? listerCandidats().map(c => c.id) : args.slice(1);
      console.log(`${appliquerValidation(ids, cmd === 'valider' ? 'valide' : 'rejete')} candidat(s) traité(s).`);
      break;
    }
    case 'corpus': { const i = await indexerCorpus(journal); console.log(`${Object.keys(i.documents).length} document(s) indexé(s).`); break; }
    case 'calibrer': {
      const h = valeur('--humain'), ia = valeur('--ia');
      if (!h || !ia) return console.log(AIDE);
      const r = calibrer(await textesDossier(h), await textesDossier(ia));
      console.log(`Segments : ${r.segmentsApprentissage} pour l'apprentissage, ${r.segmentsTest} pour le test.`);
      console.log(`Sur le test : AUC ${r.aucTest.toFixed(3)}, exactitude ${(100 * r.exactitudeTest).toFixed(1)} %, faux positifs ${r.tauxFauxPositifsTest === null ? 'n.d.' : (100 * r.tauxFauxPositifsTest).toFixed(1) + ' %'}.`);
      console.log('Poids enregistrés dans data/poids-ia.json.');
      break;
    }
    case 'modele': {
      const { telechargerModele, modelePresent, dossierModeles } = await import('./semantique.js');
      if (modelePresent()) console.log(`Modèle déjà présent dans ${dossierModeles()}.`);
      else { await telechargerModele(journal); console.log(`Modèle installé dans ${dossierModeles()}.`); }
      break;
    }
    case 'serveur': await import('./serveur.js'); break;
    default: console.log(AIDE);
  }
}

principal().catch(e => { console.error('Erreur : ' + e.message); process.exitCode = 1; });
