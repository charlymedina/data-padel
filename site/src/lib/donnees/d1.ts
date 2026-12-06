/**
 * Moteur Cloudflare D1 pour la logique commune de requetes.ts (mêmes requêtes SQL que la version SQLite :
 * D1 est du SQLite). Seuls les paramètres positionnels `?` sont utilisés.
 */
import type { D1Database } from '@cloudflare/workers-types';
import { BaseIndisponible } from './erreurs';
import { creerDepot, type Executeur, type Ligne } from './requetes';
import type { DepotPadel } from './types';

/** Table absente (base vide ou import en cours) → page « momentanément indisponible » plutôt qu'une erreur 500. */
async function avecDiagnostic<T>(requete: () => Promise<T>): Promise<T> {
  try {
    return await requete();
  } catch (erreur) {
    if (erreur instanceof Error && /no such table/i.test(erreur.message)) throw new BaseIndisponible(`D1 : ${erreur.message}`);
    throw erreur;
  }
}

export function executeurD1(db: D1Database): Executeur {
  return {
    tous: (sql, params = []) =>
      avecDiagnostic(async () => (await db.prepare(sql).bind(...params).all<Ligne>()).results),
    premier: (sql, params = []) =>
      avecDiagnostic(async () => (await db.prepare(sql).bind(...params).first<Ligne>()) ?? undefined),
  };
}

export function creerDepotD1(db: D1Database): DepotPadel {
  return creerDepot(executeurD1(db));
}
