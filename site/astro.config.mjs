// @ts-check
import { defineConfig } from 'astro/config';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Site rendu à la demande (≈ 300 000 joueurs : impossible de tout générer à l'avance).
// Deux cibles, choisies au build par la variable CIBLE :
//  - « node » (défaut) : serveur Node autonome, base SQLite en lecture seule (variable PADEL_DB) ;
//  - « cloudflare »    : Cloudflare Workers + base D1 (binding DB, cf. wrangler.jsonc). Version de test.
const CIBLE = process.env.CIBLE ?? 'node';
if (!['node', 'cloudflare'].includes(CIBLE)) throw new Error(`CIBLE inconnue : ${CIBLE} (attendu : node ou cloudflare)`);
const surCloudflare = CIBLE === 'cloudflare';

// Version de test non référencée : SITE_TEST=1, ou cible Cloudflare (sauf SITE_TEST=0).
const SITE_TEST = process.env.SITE_TEST === '1' || (surCloudflare && process.env.SITE_TEST !== '0');

/**
 * En-têtes des fichiers statiques servis directement par Cloudflare (le middleware Astro ne les voit pas).
 * Ajoutés à la fin du fichier _headers (l'adaptateur y écrit déjà le cache des fichiers /_astro/*).
 */
const enTetesStatiquesTest = {
  name: 'en-tetes-statiques-test',
  hooks: {
    /** @param {{ dir: URL }} options */
    'astro:build:done': ({ dir }) => {
      appendFileSync(new URL('_headers', dir), '\n/*\n  X-Robots-Tag: noindex, nofollow\n');
    },
  },
};

const adaptateur = surCloudflare
  ? (await import('@astrojs/cloudflare')).default({ imageService: 'passthrough' })
  : (await import('@astrojs/node')).default({ mode: 'standalone' });

const sourceDonnees = fileURLToPath(new URL(`./src/lib/donnees/${surCloudflare ? 'cloudflare' : 'node'}.ts`, import.meta.url));

export default defineConfig({
  site: process.env.SITE_URL ?? 'http://localhost:4321',
  output: 'server',
  adapter: adaptateur,
  // Le site n'utilise pas les sessions Astro : sur Cloudflare, cela évite de créer un espace KV « SESSION ».
  ...(surCloudflare ? { session: false } : {}),
  integrations: surCloudflare && SITE_TEST ? [enTetesStatiquesTest] : [],
  trailingSlash: 'never',
  server: { host: '0.0.0.0', port: 4321 },
  vite: {
    build: { assetsInlineLimit: 0 },
    define: { __SITE_TEST__: JSON.stringify(SITE_TEST) },
    resolve: { alias: { 'donnees-source': sourceDonnees } },
    ...(surCloudflare ? {} : { ssr: { external: ['better-sqlite3'] } }),
  },
});
