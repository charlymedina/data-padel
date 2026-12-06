/**
 * Données côté Cloudflare Workers : base D1 exposée sous le nom de binding `DB` (cf. wrangler.jsonc).
 * Le dépôt est créé une fois par instance du Worker : ses petits caches (dates, ligues, clubs)
 * évitent de relire D1 à chaque page.
 */
import { env } from 'cloudflare:workers';
import type { D1Database } from '@cloudflare/workers-types';
import { creerDepotD1 } from './d1';
import { BaseIndisponible } from './erreurs';
import type { DepotPadel } from './types';

let courant: { depot: DepotPadel; db: D1Database } | null = null;

export function depot(): DepotPadel {
  const db = (env as { DB?: D1Database }).DB;
  if (!db) throw new BaseIndisponible('Binding D1 « DB » absent (voir wrangler.jsonc)');
  if (courant?.db !== db) courant = { depot: creerDepotD1(db), db };
  return courant.depot;
}
