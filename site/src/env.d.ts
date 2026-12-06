/// <reference types="astro/client" />

/** Vrai pour une version de test non référencée (constante fixée au build, cf. astro.config.mjs). */
declare const __SITE_TEST__: boolean;

/** Implémentation des données choisie au build (alias Vite, cf. astro.config.mjs et src/lib/donnees/index.ts). */
declare module 'donnees-source' {
  export function depot(): import('./lib/donnees/types').DepotPadel;
}

/** Module fourni par le runtime Cloudflare Workers (cible cloudflare uniquement). */
declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}
