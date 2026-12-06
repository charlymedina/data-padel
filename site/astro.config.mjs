// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// Site rendu à la demande (≈ 300 000 joueurs : impossible de tout générer à l'avance).
// Serveur Node autonome ; les données viennent d'une base SQLite en lecture seule (variable PADEL_DB).
export default defineConfig({
  site: process.env.SITE_URL ?? 'http://localhost:4321',
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  trailingSlash: 'never',
  server: { host: '0.0.0.0', port: 4321 },
  vite: {
    build: { assetsInlineLimit: 0 },
    ssr: { external: ['better-sqlite3'] },
  },
});
