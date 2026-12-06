#!/usr/bin/env node
/**
 * Transforme l'export SQLite du pipeline (contrat : pipeline/CONTRAT.md v1.1) en fichiers SQL
 * à exécuter dans Cloudflare D1, dans l'ordre alphabétique, avec `wrangler d1 execute --file`.
 *
 *   000-schema.sql      supprime puis recrée les tables (import idempotent : on repart de zéro)
 *   1TT-<table>-NNNN.sql données, en INSERT de plusieurs lignes (TT = rang de la table : joueurs avant classements)
 *   900-index.sql       index (créés après les données : plus rapide) + PRAGMA optimize
 *
 * Limites D1 respectées : une requête SQL ≤ 100 Ko (on vise ≤ 90 Ko) ; pas de BEGIN/COMMIT
 * (refusés par l'import D1) ; fichiers de ≤ 40 Mo chacun pour des envois raisonnables.
 *
 * Usage : node scripts/d1-sql.mjs [--base chemin.sqlite] [--sortie dossier] [--depuis AAAA-MM-JJ]
 *   --depuis : ne garde que les classements publiés à partir de cette date (pour rester sous les 500 Mo
 *              de la base D1 gratuite) ; la table joueurs reste complète.
 * Les fichiers produits contiennent des données joueurs : dossier ignoré par git (scripts/.d1-import/).
 */
import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = dirname(fileURLToPath(import.meta.url));
const TAILLE_REQUETE_MAX = 90_000;
const TAILLE_FICHIER_MAX = 40_000_000;
/** Ordre d'insertion compatible avec la clé étrangère classements → joueurs (D1 vérifie les clés étrangères). */
const TABLES = ['meta', 'dates_classement', 'ligues', 'clubs', 'joueurs', 'classements'];
const TABLES_FILTRABLES_PAR_DATE = new Set(['classements', 'dates_classement']);

function lireArguments(argv) {
  const valeur = (nom, defaut) => {
    const i = argv.indexOf(nom);
    return i >= 0 ? argv[i + 1] : defaut;
  };
  const depuis = valeur('--depuis', process.env.D1_DEPUIS || undefined);
  if (depuis && !/^\d{4}-\d{2}-\d{2}$/.test(depuis)) throw new Error(`--depuis invalide : ${depuis} (attendu AAAA-MM-JJ)`);
  return {
    base: resolve(valeur('--base', process.env.PADEL_DB ?? resolve(ICI, '../../pipeline/data/export/padel.sqlite'))),
    sortie: resolve(valeur('--sortie', resolve(ICI, '.d1-import'))),
    depuis,
  };
}

/** Valeur SQL littérale : texte entre apostrophes (doublées), nombres tels quels, NULL. */
function litteral(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return 'NULL';
    return String(v);
  }
  if (typeof v === 'bigint') return v.toString();
  if (Buffer.isBuffer(v)) return `X'${v.toString('hex')}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** Écrit des fichiers numérotés en coupant entre deux requêtes quand la taille maximale est atteinte. */
function creerEcrivain(dossier, prefixe) {
  let numero = 0;
  let morceaux = [];
  let taille = 0;
  const fichiers = [];
  const vider = () => {
    if (morceaux.length === 0) return;
    numero += 1;
    const nom = `${prefixe}-${String(numero).padStart(4, '0')}.sql`;
    writeFileSync(join(dossier, nom), morceaux.join(''));
    fichiers.push(nom);
    morceaux = [];
    taille = 0;
  };
  return {
    ecrire(requete) {
      if (taille + requete.length > TAILLE_FICHIER_MAX) vider();
      morceaux.push(requete);
      taille += requete.length;
    },
    fermer() {
      vider();
      return fichiers;
    },
  };
}

function exporterTable(db, table, dossier, ordre, depuis) {
  const colonnes = db.prepare(`SELECT name FROM pragma_table_info(?) ORDER BY cid`).all(table).map((c) => c.name);
  const filtre = depuis && TABLES_FILTRABLES_PAR_DATE.has(table) ? ` WHERE date_classement >= ?` : '';
  const stmt = db.prepare(`SELECT ${colonnes.join(', ')} FROM ${table}${filtre}`).raw(true);
  const entete = `INSERT INTO ${table} (${colonnes.join(', ')}) VALUES\n`;
  const ecrivain = creerEcrivain(dossier, `${ordre}-${table}`);
  let lignes = [];
  let taille = entete.length;
  let total = 0;
  const flush = () => {
    if (lignes.length === 0) return;
    ecrivain.ecrire(`${entete}${lignes.join(',\n')};\n`);
    lignes = [];
    taille = entete.length;
  };
  for (const ligne of filtre ? stmt.iterate(depuis) : stmt.iterate()) {
    const valeurs = `(${ligne.map(litteral).join(',')})`;
    if (entete.length + valeurs.length + 2 > TAILLE_REQUETE_MAX) throw new Error(`Ligne trop longue dans ${table}`);
    if (taille + valeurs.length + 2 > TAILLE_REQUETE_MAX) flush();
    lignes.push(valeurs);
    taille += valeurs.length + 2;
    total += 1;
  }
  flush();
  return { fichiers: ecrivain.fermer(), total };
}

function principal() {
  const { base, sortie, depuis } = lireArguments(process.argv.slice(2));
  const db = new Database(base, { readonly: true, fileMustExist: true });
  const objets = db
    .prepare(`SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'`)
    .all();
  const manquantes = TABLES.filter((t) => !objets.some((o) => o.type === 'table' && o.name === t));
  if (manquantes.length > 0) throw new Error(`Tables absentes de l'export : ${manquantes.join(', ')}`);

  rmSync(sortie, { recursive: true, force: true });
  mkdirSync(sortie, { recursive: true });

  // Schéma : on supprime dans l'ordre inverse des dépendances, puis on recrée.
  const schema = [
    ...[...TABLES].reverse().map((t) => `DROP TABLE IF EXISTS ${t};\n`),
    ...TABLES.map((t) => `${objets.find((o) => o.type === 'table' && o.name === t).sql};\n`),
  ];
  writeFileSync(join(sortie, '000-schema.sql'), schema.join(''));

  for (const [i, table] of TABLES.entries()) {
    const { fichiers, total } = exporterTable(db, table, sortie, String(100 + i), depuis);
    console.log(`  ${table} : ${total} lignes, ${fichiers.length} fichier(s)`);
  }

  const index = objets.filter((o) => o.type === 'index').map((o) => `${o.sql};\n`);
  writeFileSync(join(sortie, '900-index.sql'), `${index.join('')}PRAGMA optimize;\n`);
  db.close();

  const tailleTotale = readdirSync(sortie).reduce((s, f) => s + statSync(join(sortie, f)).size, 0);
  const tailleBase = statSync(base).size;
  console.log(`SQL écrit dans ${sortie} (${(tailleTotale / 1e6).toFixed(1)} Mo de SQL ; export SQLite : ${(tailleBase / 1e6).toFixed(1)} Mo)`);
  if (!depuis && tailleBase > 450e6) {
    console.warn('ATTENTION : la base dépasse probablement les 500 Mo de D1 gratuit. Utiliser --depuis AAAA-MM-JJ (ou D1_DEPUIS).');
  }
}

principal();
