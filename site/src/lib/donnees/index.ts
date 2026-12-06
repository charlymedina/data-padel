/**
 * Point d'entrée des pages vers les données.
 * La base SQLite est ouverte en LECTURE SEULE depuis le chemin de la variable d'environnement PADEL_DB
 * (par défaut ../pipeline/data/export/padel.sqlite, l'export du pipeline ; contrat : pipeline/CONTRAT.md).
 * Si le pipeline remplace le fichier (nouveau classement), la base est rouverte automatiquement.
 */
import Database from 'better-sqlite3';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { creerDepotSqlite } from './sqlite';
import type { DepotPadel } from './types';

export type * from './types';

const VERIFICATION_FICHIER_MS = 60 * 1000;

export function cheminBase(): string {
  return resolve(process.env.PADEL_DB ?? '../pipeline/data/export/padel.sqlite');
}

export function ouvrirBase(chemin: string): Database.Database {
  const db = new Database(chemin, { readonly: true, fileMustExist: true });
  db.pragma('query_only = ON');
  verifierIndex(db);
  return db;
}

/** Sans index sur classements(date_classement, sexe, rang), la page Classement parcourt toute la table : on prévient. */
function verifierIndex(db: Database.Database): void {
  const index = db
    .prepare(`SELECT name FROM pragma_index_list('classements') AS il
               WHERE (SELECT name FROM pragma_index_info(il.name) WHERE seqno = 0) = 'date_classement'`)
    .all();
  if (index.length === 0) {
    console.warn('[données] Aucun index sur classements(date_classement, sexe, rang) : la page Classement sera lente.');
  }
}

let courant: { depot: DepotPadel; db: Database.Database; signature: string; verifieLe: number } | null = null;

function signatureFichier(chemin: string): string {
  const s = statSync(chemin);
  return `${s.ino}-${s.size}-${s.mtimeMs}`;
}

export class BaseIndisponible extends Error {}

/** Dépôt de données partagé par toutes les requêtes. */
export function depot(): DepotPadel {
  const chemin = cheminBase();
  const maintenant = Date.now();
  if (courant && maintenant - courant.verifieLe < VERIFICATION_FICHIER_MS) return courant.depot;
  if (!existsSync(chemin)) {
    if (courant) return courant.depot; // fichier en cours de remplacement : on garde l'ancienne base
    throw new BaseIndisponible(`Base introuvable : ${chemin} (variable PADEL_DB)`);
  }
  const signature = signatureFichier(chemin);
  if (courant && courant.signature === signature) {
    courant.verifieLe = maintenant;
    return courant.depot;
  }
  const db = ouvrirBase(chemin);
  const ancien = courant;
  courant = { depot: creerDepotSqlite(db), db, signature, verifieLe: maintenant };
  ancien?.db.close();
  return courant.depot;
}
