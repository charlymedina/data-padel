/** Réglages du site. */

/** ⚠️ À REMPLACER avant la mise en ligne : adresse de contact pour les demandes de retrait (RGPD). */
export const EMAIL_CONTACT = 'contact@EXEMPLE';

export const NOM_SITE = 'Classement padel';

/** Lien « Demander le retrait de ma fiche » pré-rempli. */
export function lienRetrait(nomJoueur: string, urlFiche: string): string {
  const sujet = `Demande de retrait de fiche : ${nomJoueur}`;
  const corps = `Bonjour,\n\nJe demande le retrait de ma fiche : ${urlFiche}\n\nNom et prénom :\n\nMerci.`;
  return `mailto:${EMAIL_CONTACT}?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(corps)}`;
}

/**
 * En-têtes de cache HTTP. Les données changent une fois par mois : les pages peuvent être gardées
 * quelques minutes par le navigateur et plus longtemps par un cache partagé (Cloudflare plus tard).
 */
export const CACHE_PAGE = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';
export const CACHE_API = 'public, max-age=600, s-maxage=3600';

/**
 * Indexation des fiches joueurs par les moteurs de recherche.
 * Par prudence RGPD (cf. recherche/03-cadre-legal.md §5, point 12), désactivée par défaut :
 * mettre INDEXER_FICHES=1 dans l'environnement pour l'activer quand la décision sera prise.
 */
export function indexerFiches(): boolean {
  return process.env.INDEXER_FICHES === '1';
}
