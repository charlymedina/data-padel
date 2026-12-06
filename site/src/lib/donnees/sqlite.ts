/**
 * Moteur SQLite local (better-sqlite3, lecture seule) pour la logique commune de requetes.ts.
 * Utilisé par la cible Node (serveur autonome / Docker) et par les tests.
 */
import type Database from 'better-sqlite3';
import { creerDepot, type Executeur, type Ligne } from './requetes';
import type { DepotPadel } from './types';

export { motsRecherche, PAGE_MAX, PAR_PAGE_DEFAUT, PAR_PAGE_MAX } from './requetes';

export function executeurSqlite(db: Database.Database): Executeur {
  // Requêtes préparées une seule fois (better-sqlite3 les garde compilées).
  const preparees = new Map<string, Database.Statement>();
  const preparer = (sql: string) => {
    let stmt = preparees.get(sql);
    if (!stmt) {
      stmt = db.prepare(sql);
      preparees.set(sql, stmt);
    }
    return stmt;
  };
  return {
    async tous(sql, params = []) {
      return preparer(sql).all(...params) as Ligne[];
    },
    async premier(sql, params = []) {
      return preparer(sql).get(...params) as Ligne | undefined;
    },
  };
}

export function creerDepotSqlite(db: Database.Database): DepotPadel {
  return creerDepot(executeurSqlite(db));
}
