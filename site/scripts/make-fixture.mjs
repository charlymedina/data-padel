#!/usr/bin/env node
/**
 * Génère une petite base SQLite au format du contrat (pipeline → site) pour développer et tester
 * le site tant que le vrai export `pipeline/data/export/padel.sqlite` n'existe pas (contrat : pipeline/CONTRAT.md v1.1).
 *
 * Deux modes :
 *  - `--synthetique` : noms 100 % inventés (utilisé par les tests, sans aucune donnée réelle) ;
 *  - par défaut : hommes repris des échantillons Ten'Up de `recherche/echantillons/` (vrais noms →
 *    le fichier produit est ignoré par git, cf. *.sqlite dans .gitignore) + femmes inventées.
 * L'historique (oct. 2018 → déc. 2026) est SIMULÉ : il ne reflète pas la réalité.
 *
 * Usage : node scripts/make-fixture.mjs [--synthetique] [--out chemin.sqlite]
 */
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = dirname(fileURLToPath(import.meta.url));
const DOSSIER_ECHANTILLONS = resolve(ICI, '../../../recherche/echantillons');
const SORTIE_DEFAUT = resolve(ICI, '../../data/padel-dev.sqlite');

const args = process.argv.slice(2);
const synthetique = args.includes('--synthetique');
const iOut = args.indexOf('--out');
const sortie = iOut >= 0 ? resolve(args[iOut + 1]) : SORTIE_DEFAUT;

// Générateur pseudo-aléatoire déterministe (mêmes données à chaque génération).
let graine = 42;
function alea() {
  graine = (graine * 1664525 + 1013904223) % 4294967296;
  return graine / 4294967296;
}
const entre = (min, max) => Math.floor(min + alea() * (max - min + 1));
const choisir = (liste) => liste[Math.floor(alea() * liste.length)];

/** Comme le pipeline : minuscules sans accents, ponctuation → espace. */
function nomRecherche(texte) {
  return sansAccents(texte).replace(/[^a-z0-9]+/g, ' ').trim();
}

export function sansAccents(texte) {
  return texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
export function slugifier(texte) {
  return sansAccents(texte).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Dates de classement mensuelles : 1er mardi de chaque mois, d'oct. 2018 à déc. 2026. */
function datesMensuelles() {
  const dates = [];
  for (let a = 2018, m = 9; a < 2026 || (a === 2026 && m <= 11); m++) {
    if (m === 12) { m = 0; a++; }
    const j = new Date(Date.UTC(a, m, 1));
    while (j.getUTCDay() !== 2) j.setUTCDate(j.getUTCDate() + 1);
    dates.push(j.toISOString().slice(0, 10));
  }
  return dates;
}

const LIGUES = [
  ['ILE DE FRANCE', ['PARIS', 'HAUTS DE SEINE', 'ESSONNE']],
  ['OCCITANIE', ['HERAULT', 'HAUTE GARONNE']],
  ['AUVERGNE RHONE-ALPES', ['RHONE', 'ISERE', 'HAUTE SAVOIE']],
  ['PROVENCE ALPES COTE D\'AZUR', ['BOUCHES DU RHONE', 'ALPES MARITIMES']],
  ['BRETAGNE', ['ILLE ET VILAINE', 'FINISTERE']],
  ['CENTRE-VAL DE LOIRE', ['INDRE ET LOIRE', 'LOIRET']],
  ['NOUVELLE AQUITAINE', ['GIRONDE']],
];
const CLUBS_FICTIFS = ['PADEL ARENA', 'TC DES TILLEULS', 'SPORTING PADEL', 'CLUB DU LAC', 'PADEL FACTORY', 'TENNIS CLUB MUNICIPAL'];
const PRENOMS_F = ['Camille', 'Léa', 'Manon', 'Chloé', 'Inès', 'Zoé', 'Clémence', 'Élodie', 'Margaux', 'Sarah', 'Julie', 'Anaïs', 'Océane', 'Laura', 'Pauline'];
const PRENOMS_H = ['Hugo', 'Lucas', 'Théo', 'Nathan', 'Maxime', 'Julien', 'Antoine', 'Clément', 'Rémi', 'Bastien', 'Loïc', 'Kévin', 'Jérôme', 'Mathis', 'Noé'];
const NOMS = ['Martin', 'Bernard', 'Dubois', 'Lefèvre', 'Moreau', 'Garnier', 'Faure', 'Rousseau', 'Blanc', 'Guérin', 'Muller', 'Henry', 'Roussel', 'Nicolas', 'Perrin', 'Morin', 'Mathieu', 'Clément', 'Gauthier', 'Dumont', 'Lopez', 'Fontaine', 'Chevalier', 'Robin', 'Masson', 'Sanchez', 'Gérard', 'Nguyen', 'Boyer', 'Denis'];

function joueurFictif(sexe, i) {
  const [ligue, comites] = choisir(LIGUES);
  const ville = choisir(comites);
  return {
    idCrm: (sexe === 'F' ? 9_000_000_000 : 8_000_000_000) + i,
    nom: choisir(NOMS).toUpperCase(),
    prenom: choisir(sexe === 'F' ? PRENOMS_F : PRENOMS_H),
    sexe,
    nationalite: alea() < 0.92 ? 'FRA' : choisir(['BEL', 'ESP', 'ITA']),
    club: `${choisir(CLUBS_FICTIFS)} ${ville}`,
    ligue,
    comite: ville,
    ageSportif: entre(19, 55),
    assimile: alea() < 0.05,
  };
}

/** Hommes issus des échantillons réels (noms, club, ligue). */
function joueursEchantillons() {
  if (!existsSync(DOSSIER_ECHANTILLONS)) return [];
  const parId = new Map();
  for (const f of readdirSync(DOSSIER_ECHANTILLONS).filter((n) => n.endsWith('.json'))) {
    const sexe = /_F_/.test(f) ? 'F' : 'H';
    const donnees = JSON.parse(readFileSync(join(DOSSIER_ECHANTILLONS, f), 'utf8'));
    for (const j of donnees.joueurs ?? []) {
      if (!j.idCrm || !j.nom || (j.ageSportif ?? 99) < 18) continue; // mineurs exclus, comme le pipeline
      parId.set(j.idCrm, {
        idCrm: j.idCrm, nom: j.nom, prenom: j.prenom, sexe,
        nationalite: j.nationalite, club: j.club, ligue: j.ligue, comite: j.comite,
        ageSportif: j.ageSportif, assimile: Boolean(j.assimilation),
      });
    }
  }
  return [...parId.values()];
}

function construireJoueurs() {
  const reels = synthetique ? [] : joueursEchantillons();
  const joueurs = [...reels];
  const nbH = synthetique ? 120 : Math.max(0, 40 - reels.length);
  for (let i = 0; i < nbH; i++) joueurs.push(joueurFictif('H', i));
  for (let i = 0; i < 80; i++) joueurs.push(joueurFictif('F', i));
  // Slugs uniques « prenom-nom-idcrm ».
  for (const j of joueurs) j.slug = slugifier(`${j.prenom} ${j.nom} ${j.idCrm}`);
  return joueurs;
}

/** Historique simulé : chaque joueur débute à une date aléatoire et ses points évoluent par marche aléatoire. */
function simulerHistorique(joueurs, dates) {
  const lignes = []; // { idCrm, date, points, nbTournois, club, ligue }
  for (const j of joueurs) {
    const debut = entre(0, dates.length - 6);
    const fin = alea() < 0.1 ? entre(debut + 3, dates.length - 2) : dates.length - 1; // 10 % ont arrêté
    let points = entre(20, 400);
    const pente = entre(-30, 260);
    const ancienClub = alea() < 0.25 ? `${choisir(CLUBS_FICTIFS)} ${j.comite}` : j.club;
    const moisChangement = entre(debut, fin);
    for (let d = debut; d <= fin; d++) {
      points = Math.max(0, Math.round(points + pente + entre(-180, 220)));
      lignes.push({
        idCrm: j.idCrm, sexe: j.sexe, date: dates[d], points,
        nbTournois: entre(0, 24), club: d < moisChangement ? ancienClub : j.club, ligue: j.ligue,
      });
    }
  }
  // Rangs : tri par points décroissants, par date et par sexe (ex æquo = même rang).
  const groupes = new Map();
  for (const l of lignes) {
    const cle = `${l.date}|${l.sexe}`;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(l);
  }
  for (const groupe of groupes.values()) {
    groupe.sort((a, b) => b.points - a.points);
    groupe.forEach((l, i) => { l.rang = i > 0 && groupe[i - 1].points === l.points ? groupe[i - 1].rang : i + 1; });
  }
  return { lignes, groupes };
}

const SCHEMA = `
CREATE TABLE joueurs (
  id_crm INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, nom TEXT NOT NULL, prenom TEXT NOT NULL,
  sexe TEXT NOT NULL CHECK (sexe IN ('H','F')), nationalite TEXT, club TEXT, ligue TEXT, comite TEXT,
  age_sportif INTEGER, rang INTEGER, points REAL, nb_tournois INTEGER, meilleur_rang INTEGER,
  assimile INTEGER NOT NULL DEFAULT 0, date_premier_classement TEXT, date_dernier_classement TEXT,
  licence TEXT, nom_recherche TEXT NOT NULL
);
CREATE TABLE classements (
  id_crm INTEGER NOT NULL, date_classement TEXT NOT NULL, sexe TEXT NOT NULL, rang INTEGER NOT NULL, points REAL,
  nb_tournois INTEGER, evolution INTEGER, club TEXT, ligue TEXT, PRIMARY KEY (id_crm, date_classement)
);
CREATE TABLE dates_classement (date_classement TEXT NOT NULL, sexe TEXT NOT NULL, nb_joueurs INTEGER NOT NULL, PRIMARY KEY (date_classement, sexe));
CREATE TABLE meta (cle TEXT PRIMARY KEY, valeur TEXT);
CREATE TABLE clubs (club TEXT NOT NULL, ligue TEXT, sexe TEXT NOT NULL, nb_joueurs INTEGER NOT NULL);
CREATE TABLE ligues (ligue TEXT NOT NULL, sexe TEXT NOT NULL, nb_joueurs INTEGER NOT NULL);
CREATE INDEX idx_classements_date ON classements(date_classement, sexe, rang);
CREATE INDEX idx_joueurs_nom ON joueurs(nom_recherche);
CREATE INDEX idx_joueurs_sexe_rang ON joueurs(sexe, rang);
CREATE INDEX idx_joueurs_club ON joueurs(club, sexe, rang);
CREATE INDEX idx_joueurs_ligue ON joueurs(ligue, sexe, rang);
INSERT INTO meta VALUES ('version_contrat', '1.1'), ('source', 'fixture simulée (site/scripts/make-fixture.mjs)');
`;

function ecrireBase(joueurs, dates) {
  const { lignes, groupes } = simulerHistorique(joueurs, dates);
  mkdirSync(dirname(sortie), { recursive: true });
  rmSync(sortie, { force: true });
  const db = new Database(sortie);
  db.exec(SCHEMA);

  const parJoueur = new Map();
  for (const l of lignes) {
    if (!parJoueur.has(l.idCrm)) parJoueur.set(l.idCrm, []);
    parJoueur.get(l.idCrm).push(l);
  }
  const insClassement = db.prepare(`INSERT INTO classements VALUES (?,?,?,?,?,?,?,?,?)`);
  const insJoueur = db.prepare(`INSERT INTO joueurs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,?)`);
  const derniere = dates[dates.length - 1];

  db.transaction(() => {
    for (const j of joueurs) {
      const hist = (parJoueur.get(j.idCrm) ?? []).sort((a, b) => a.date.localeCompare(b.date));
      if (hist.length === 0) continue;
      hist.forEach((l, i) => {
        const evolution = i > 0 ? hist[i - 1].rang - l.rang : null;
        insClassement.run(j.idCrm, l.date, j.sexe, l.rang, l.points, l.nbTournois, evolution, l.club, l.ligue);
      });
      const dern = hist[hist.length - 1];
      const actif = dern.date === derniere;
      insJoueur.run(
        j.idCrm, j.slug, j.nom, j.prenom, j.sexe, j.nationalite, dern.club, j.ligue, j.comite, j.ageSportif,
        actif ? dern.rang : null, actif ? dern.points : null, actif ? dern.nbTournois : null,
        Math.min(...hist.map((h) => h.rang)), j.assimile ? 1 : 0, hist[0].date, dern.date,
        nomRecherche(`${j.prenom} ${j.nom}`),
      );
    }
    const insDate = db.prepare(`INSERT INTO dates_classement VALUES (?,?,?)`);
    for (const [cle, groupe] of groupes) {
      const [date, sexe] = cle.split('|');
      insDate.run(date, sexe, groupe.length);
    }
    db.exec(`
      INSERT INTO clubs SELECT club, ligue, sexe, COUNT(*) FROM joueurs WHERE date_dernier_classement = '${derniere}' GROUP BY club, ligue, sexe;
      INSERT INTO ligues SELECT ligue, sexe, COUNT(*) FROM joueurs WHERE date_dernier_classement = '${derniere}' GROUP BY ligue, sexe;
    `);
  })();
  const n = db.prepare('SELECT COUNT(*) n FROM joueurs').get().n;
  const c = db.prepare('SELECT COUNT(*) n FROM classements').get().n;
  db.close();
  return { n, c };
}

const { n, c } = ecrireBase(construireJoueurs(), datesMensuelles());
console.log(`Base de test écrite : ${sortie} (${n} joueurs, ${c} lignes de classement, historique simulé)`);
