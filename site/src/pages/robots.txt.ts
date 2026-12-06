import type { APIRoute } from 'astro';

// TODO : sitemap paginé (50 000 URL max par fichier) quand l'indexation des fiches sera décidée.
export const GET: APIRoute = () =>
  new Response(['User-agent: *', 'Disallow: /api/', 'Disallow: /recherche', 'Allow: /', ''].join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
  });
