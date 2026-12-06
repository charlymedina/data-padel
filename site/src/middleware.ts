import { defineMiddleware } from 'astro:middleware';
import { BaseIndisponible } from './lib/donnees';
import { CACHE_PAGE, estSiteTest, ROBOTS_SITE_TEST } from './lib/site';

/**
 * En-têtes communs : cache raisonnable pour les pages, sécurité de base, et page 503 si la base manque.
 * En version de test : X-Robots-Tag noindex sur TOUTES les réponses (pages, API, erreurs).
 */
export const onRequest = defineMiddleware(async (_contexte, suivant) => {
  let reponse: Response;
  try {
    reponse = await suivant();
  } catch (erreur) {
    if (erreur instanceof BaseIndisponible) {
      console.error(`[données] ${erreur.message}`);
      const headers: Record<string, string> = { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '300' };
      if (estSiteTest()) headers['X-Robots-Tag'] = ROBOTS_SITE_TEST;
      return new Response('Les données du classement sont momentanément indisponibles. Réessayez dans quelques minutes.', {
        status: 503,
        headers,
      });
    }
    throw erreur;
  }
  const h = reponse.headers;
  const html = h.get('Content-Type')?.includes('text/html');
  if (html && reponse.status === 200 && !h.has('Cache-Control')) h.set('Cache-Control', CACHE_PAGE);
  if (html && reponse.status >= 400) h.set('Cache-Control', 'no-store');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('X-Frame-Options', 'DENY');
  if (estSiteTest()) h.set('X-Robots-Tag', ROBOTS_SITE_TEST);
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  return reponse;
});
