import { defineMiddleware } from 'astro:middleware';
import { BaseIndisponible } from './lib/donnees';
import { CACHE_PAGE } from './lib/site';

/** En-têtes communs : cache raisonnable pour les pages, sécurité de base, et page 503 si la base manque. */
export const onRequest = defineMiddleware(async (_contexte, suivant) => {
  let reponse: Response;
  try {
    reponse = await suivant();
  } catch (erreur) {
    if (erreur instanceof BaseIndisponible) {
      console.error(`[données] ${erreur.message}`);
      return new Response('Les données du classement sont momentanément indisponibles. Réessayez dans quelques minutes.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '300' },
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
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  return reponse;
});
