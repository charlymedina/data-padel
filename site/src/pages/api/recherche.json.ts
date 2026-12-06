import type { APIRoute } from 'astro';
import { depot } from '../../lib/donnees';
import { autoriser } from '../../lib/limite-debit';
import { CACHE_API } from '../../lib/site';
import { libelle, nomAffiche } from '../../lib/texte';

const MAX_REQUETES_PAR_MINUTE = 60;
const LONGUEUR_MAX = 60;

/** Recherche de joueurs pour l'autocomplétion : /api/recherche.json?q=char%20med */
export const GET: APIRoute = async ({ url, clientAddress, request }) => {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || clientAddress || 'inconnue';
  if (!autoriser(ip, MAX_REQUETES_PAR_MINUTE)) {
    return Response.json({ erreur: 'Trop de requêtes, réessayez dans une minute.' }, { status: 429, headers: { 'Retry-After': '60' } });
  }
  const q = (url.searchParams.get('q') ?? '').slice(0, LONGUEUR_MAX);
  const joueurs = await depot().rechercher(q, 10);
  const resultats = joueurs.map((j) => ({
    slug: j.slug,
    nom: nomAffiche(j.prenom, j.nom),
    sexe: j.sexe,
    rang: j.rang,
    club: j.club ? libelle(j.club) : null,
  }));
  return Response.json(resultats, { headers: { 'Cache-Control': CACHE_API, 'X-Robots-Tag': 'noindex' } });
};
