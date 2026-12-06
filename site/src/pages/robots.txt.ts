import type { APIRoute } from 'astro';
import { estSiteTest } from '../lib/site';

// Version de test : tout est interdit aux robots. Pas de sitemap (ni en test, ni pour l'instant en production).
// TODO : sitemap paginé (50 000 URL max par fichier) quand l'indexation des fiches sera décidée.
const REGLES = estSiteTest()
  ? ['User-agent: *', 'Disallow: /', '']
  : ['User-agent: *', 'Disallow: /api/', 'Disallow: /recherche', 'Allow: /', ''];

export const GET: APIRoute = () =>
  new Response(REGLES.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
  });
