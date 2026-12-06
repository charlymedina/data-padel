/**
 * Limite de débit très simple, en mémoire, par adresse IP (fenêtre glissante d'une minute).
 * Suffisant pour un seul serveur ; derrière Cloudflare, des règles anti-robots prendront le relais.
 */
const FENETRE_MS = 60_000;
const MAX_ADRESSES = 10_000;
const compteurs = new Map<string, { debut: number; n: number }>();

export function autoriser(ip: string, maxParMinute: number, maintenant = Date.now()): boolean {
  const c = compteurs.get(ip);
  if (!c || maintenant - c.debut > FENETRE_MS) {
    if (compteurs.size >= MAX_ADRESSES) compteurs.clear(); // protège la mémoire
    compteurs.set(ip, { debut: maintenant, n: 1 });
    return true;
  }
  c.n += 1;
  return c.n <= maxParMinute;
}
