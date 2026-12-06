/**
 * Point d'entrée des pages vers les données.
 * L'implémentation est choisie AU BUILD (alias Vite `donnees-source`, cf. astro.config.mjs) :
 *  - cible Node (défaut) : `node.ts`, base SQLite locale en lecture seule (better-sqlite3) ;
 *  - cible Cloudflare (CIBLE=cloudflare) : `cloudflare.ts`, base Cloudflare D1 (binding DB).
 * Les pages n'importent que ce fichier : elles ne savent pas quelle base est derrière.
 */
export { depot } from 'donnees-source';
export { BaseIndisponible } from './erreurs';
export type * from './types';
