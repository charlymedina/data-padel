/**
 * Accès aux données : logique commune du DepotPadel, indépendante du moteur SQL.
 * Les requêtes SQL sont volontairement simples et commentées : elles suivent le contrat
 * défini par le pipeline (tables joueurs, classements, dates_classement, clubs, ligues).
 *
 * Le moteur est fourni par un « Executeur » (deux fonctions : toutes les lignes / la première ligne),
 * implémenté pour SQLite local (sqlite.ts, better-sqlite3) et pour Cloudflare D1 (d1.ts).
 * Paramètres positionnels `?` uniquement : c'est ce que D1 sait lier.
 */
import { estSexe, sansAccents, slugifier, type Sexe } from '../texte';
import type {
  ChiffresCles,
  Club,
  DepotPadel,
  FiltresClassement,
  Joueur,
  JoueurResume,
  LigneClassement,
  Ligue,
  Page,
  PointHistorique,
} from './types';

export const PAR_PAGE_DEFAUT = 50;
export const PAR_PAGE_MAX = 200;
export const PAGE_MAX = 10_000;
const LIMITE_RECHERCHE_MAX = 30;
const LIMITE_CLUB = 1000;
/** Les listes (ligues, clubs, dates) changent une fois par mois : on les garde 5 min en mémoire. */
const DUREE_CACHE_MS = 5 * 60 * 1000;

export type Ligne = Record<string, unknown>;
export type Parametre = string | number | null;

/** Ce que la logique du site attend d'un moteur SQL (asynchrone, car D1 l'est). */
export interface Executeur {
  tous(sql: string, params?: Parametre[]): Promise<Ligne[]>;
  premier(sql: string, params?: Parametre[]): Promise<Ligne | undefined>;
}

/** Découpe une saisie en mots sans accents (« Jean-Éric  Dupont » → ["jean", "eric", "dupont"]). */
export function motsRecherche(q: string): string[] {
  return sansAccents(q)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((m) => m.length > 0)
    .slice(0, 4);
}

/** Échappe % et _ pour un LIKE (ESCAPE '\'). */
function motifLike(mot: string): string {
  return `%${mot.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function resume(l: Ligne): JoueurResume {
  return {
    slug: String(l.slug),
    prenom: String(l.prenom ?? ''),
    nom: String(l.nom ?? ''),
    sexe: estSexe(l.sexe) ? l.sexe : 'H',
    club: (l.club as string | null) ?? null,
    ligue: (l.ligue as string | null) ?? null,
    rang: (l.rang as number | null) ?? null,
    points: (l.points as number | null) ?? null,
  };
}

/** Garde en mémoire le résultat d'un calcul asynchrone pendant DUREE_CACHE_MS (une seule requête en vol). */
function memo<T>(calcul: () => Promise<T>): () => Promise<T> {
  let valeur: Promise<T> | undefined;
  let calculeLe = 0;
  return () => {
    if (valeur === undefined || Date.now() - calculeLe > DUREE_CACHE_MS) {
      calculeLe = Date.now();
      valeur = calcul().catch((erreur: unknown) => {
        valeur = undefined; // pas de mise en cache d'un échec
        throw erreur;
      });
    }
    return valeur;
  };
}

/** Attribue un slug unique à chaque libellé ; en cas de doublon, on ajoute le slug du complément (ex. la ligue). */
function slugsUniques<T>(elements: T[], libelle: (e: T) => string, complement: (e: T) => string): Map<string, T> {
  const parSlug = new Map<string, T>();
  const compte = new Map<string, number>();
  for (const e of elements) compte.set(slugifier(libelle(e)), (compte.get(slugifier(libelle(e))) ?? 0) + 1);
  for (const e of elements) {
    const base = slugifier(libelle(e)) || 'sans-nom';
    const slug = (compte.get(base) ?? 0) > 1 ? `${base}-${slugifier(complement(e))}` : base;
    parSlug.set(slug, e);
  }
  return parSlug;
}

type DatesParSexe = Record<Sexe, { date: string; nb: number }[]>;

export function creerDepot(sql: Executeur): DepotPadel {
  const dates = memo(async (): Promise<DatesParSexe> => {
    const lignes = (await sql.tous(
      `SELECT date_classement AS d, sexe, nb_joueurs AS n FROM dates_classement ORDER BY date_classement DESC`,
    )) as { d: string; sexe: string; n: number }[];
    const parSexe: DatesParSexe = { H: [], F: [] };
    for (const l of lignes) if (estSexe(l.sexe)) parSexe[l.sexe].push({ date: l.d, nb: l.n });
    return parSexe;
  });
  const derniereDate = async () => {
    const d = await dates();
    return [d.H[0]?.date, d.F[0]?.date].filter(Boolean).sort().at(-1) ?? null;
  };

  const ligues = memo(async (): Promise<Ligue[]> => {
    const lignes = (await sql.tous(`SELECT ligue, sexe, nb_joueurs AS n FROM ligues WHERE ligue IS NOT NULL`)) as {
      ligue: string;
      sexe: string;
      n: number;
    }[];
    const parLigue = new Map<string, { ligue: string; nbH: number; nbF: number }>();
    for (const l of lignes) {
      const e = parLigue.get(l.ligue) ?? { ligue: l.ligue, nbH: 0, nbF: 0 };
      if (l.sexe === 'H') e.nbH += l.n;
      if (l.sexe === 'F') e.nbF += l.n;
      parLigue.set(l.ligue, e);
    }
    return [...parLigue.values()]
      .map((e) => ({ ...e, slug: slugifier(e.ligue) }))
      .sort((a, b) => a.ligue.localeCompare(b.ligue, 'fr'));
  });

  const clubs = memo(async (): Promise<Map<string, Club>> => {
    const lignes = (await sql.tous(`SELECT club, ligue, sexe, nb_joueurs AS n FROM clubs WHERE club IS NOT NULL`)) as {
      club: string;
      ligue: string | null;
      sexe: string;
      n: number;
    }[];
    const parCle = new Map<string, Omit<Club, 'slug'>>();
    for (const l of lignes) {
      const cle = `${l.club}|${l.ligue ?? ''}`;
      const e = parCle.get(cle) ?? { club: l.club, ligue: l.ligue, nbH: 0, nbF: 0 };
      if (l.sexe === 'H') e.nbH += l.n;
      if (l.sexe === 'F') e.nbF += l.n;
      parCle.set(cle, e);
    }
    const parSlug = slugsUniques([...parCle.values()], (c) => c.club, (c) => c.ligue ?? 'autre');
    return new Map([...parSlug].map(([slug, c]) => [slug, { ...c, slug }]));
  });

  const cacheNbPublies = new Map<string, Promise<number>>();
  const nbPublies = (date: string, sexe: Sexe): Promise<number> => {
    const cle = `${date}|${sexe}`;
    let n = cacheNbPublies.get(cle);
    if (!n) {
      n = sql
        .premier(`SELECT COUNT(*) AS n FROM classements WHERE date_classement = ? AND sexe = ?`, [date, sexe])
        .then((l) => Number(l?.n ?? 0));
      n.catch(() => cacheNbPublies.delete(cle));
      cacheNbPublies.set(cle, n);
    }
    return n;
  };

  return {
    async chiffresCles(): Promise<ChiffresCles> {
      const d = await dates();
      const toutes = new Set([...d.H, ...d.F].map((x) => x.date));
      const triees = [...toutes].sort();
      return {
        derniereDate: triees.at(-1) ?? null,
        premiereDate: triees[0] ?? null,
        nbClassesH: d.H[0]?.nb ?? 0,
        nbClassesF: d.F[0]?.nb ?? 0,
        nbDates: toutes.size,
      };
    },

    async dates(sexe) {
      return (await dates())[sexe].map((x) => x.date);
    },

    async top(sexe, limite) {
      const date = (await dates())[sexe][0]?.date;
      if (!date) return [];
      const lignes = await sql.tous(
        `SELECT slug, prenom, nom, sexe, club, ligue, rang, points
           FROM joueurs WHERE sexe = ? AND date_dernier_classement = ? AND rang IS NOT NULL
          ORDER BY rang, nom LIMIT ?`,
        [sexe, date, Math.min(Math.max(1, limite), 100)],
      );
      return lignes.map(resume);
    },

    async rechercher(q, limite = 10) {
      const mots = motsRecherche(q);
      if (mots.length === 0 || mots.join('').length < 2) return [];
      const conditions = mots.map(() => `nom_recherche LIKE ? ESCAPE '\\'`).join(' AND ');
      // Les joueurs classés au dernier classement d'abord, puis par rang.
      const requete = `SELECT slug, prenom, nom, sexe, club, ligue, rang, points FROM joueurs
                    WHERE ${conditions}
                    ORDER BY (date_dernier_classement = ?) DESC, rang IS NULL, rang, nom
                    LIMIT ?`;
      const n = Math.min(Math.max(1, limite), LIMITE_RECHERCHE_MAX);
      const lignes = await sql.tous(requete, [...mots.map(motifLike), await derniereDate(), n]);
      return lignes.map(resume);
    },

    async classement(filtres: FiltresClassement): Promise<Page<LigneClassement>> {
      const datesSexe = (await dates())[filtres.sexe];
      const iDate = filtres.date ? datesSexe.findIndex((x) => x.date === filtres.date) : 0;
      const parPage = Math.min(Math.max(1, filtres.parPage ?? PAR_PAGE_DEFAUT), PAR_PAGE_MAX);
      const page = Math.min(Math.max(1, Math.trunc(filtres.page ?? 1)), PAGE_MAX);
      const vide = { lignes: [], total: 0, page: 1, nbPages: 1, parPage };
      const date = datesSexe[iDate]?.date;
      if (iDate < 0 || !date) return vide;
      const datePrecedente = datesSexe[iDate + 1]?.date ?? null;

      const where = [`c.date_classement = ?`, `c.sexe = ?`];
      const params: Parametre[] = [date, filtres.sexe];
      if (filtres.ligue) {
        where.push(`c.ligue = ?`);
        params.push(filtres.ligue);
      }
      for (const mot of motsRecherche(filtres.q ?? '')) {
        where.push(`j.nom_recherche LIKE ? ESCAPE '\\'`);
        params.push(motifLike(mot));
      }
      // Nombre de lignes réellement publiées (dates_classement.nb_joueurs compte aussi mineurs et anonymes).
      const total =
        where.length > 2
          ? Number(
              (await sql.premier(
                `SELECT COUNT(*) AS n FROM classements c JOIN joueurs j ON j.id_crm = c.id_crm WHERE ${where.join(' AND ')}`,
                params,
              ))?.n ?? 0,
            )
          : await nbPublies(date, filtres.sexe);
      const nbPages = Math.max(1, Math.ceil(total / parPage));
      const pageEffective = Math.min(page, nbPages);

      // Rang du classement précédent (même joueur, date juste avant) → évolution calculée ici,
      // indépendamment de la convention de signe de la colonne « evolution » de la source.
      const lignes = await sql.tous(
        `SELECT j.slug, j.prenom, j.nom, j.sexe, c.club, c.ligue, c.rang, c.points, c.nb_tournois,
                p.rang AS rang_precedent
           FROM classements c
           JOIN joueurs j ON j.id_crm = c.id_crm
           LEFT JOIN classements p ON p.id_crm = c.id_crm AND p.date_classement = ?
          WHERE ${where.join(' AND ')}
          ORDER BY c.rang, j.nom
          LIMIT ? OFFSET ?`,
        [datePrecedente, ...params, parPage, (pageEffective - 1) * parPage],
      );

      return {
        lignes: lignes.map((l) => ({
          ...resume(l),
          nbTournois: (l.nb_tournois as number | null) ?? null,
          evolution: l.rang_precedent == null ? null : (l.rang_precedent as number) - (l.rang as number),
        })),
        total,
        page: pageEffective,
        nbPages,
        parPage,
      };
    },

    async joueur(slug) {
      const l = await sql.premier(`SELECT * FROM joueurs WHERE slug = ?`, [slug]);
      if (!l) return null;
      const r = resume(l);
      const dernierClassementSexe = (await dates())[r.sexe][0]?.date;
      return {
        ...r,
        idCrm: Number(l.id_crm),
        nationalite: (l.nationalite as string | null) ?? null,
        comite: (l.comite as string | null) ?? null,
        nbTournois: (l.nb_tournois as number | null) ?? null,
        meilleurRang: (l.meilleur_rang as number | null) ?? null,
        assimile: Boolean(l.assimile),
        datePremierClassement: (l.date_premier_classement as string | null) ?? null,
        dateDernierClassement: (l.date_dernier_classement as string | null) ?? null,
        classeActuellement: l.date_dernier_classement != null && l.date_dernier_classement === dernierClassementSexe,
      } satisfies Joueur;
    },

    async historique(idCrm) {
      const lignes = await sql.tous(
        `SELECT date_classement, rang, points, nb_tournois, club, ligue
           FROM classements WHERE id_crm = ? ORDER BY date_classement`,
        [idCrm],
      );
      return lignes.map((l, i): PointHistorique => {
        const precedent = i > 0 ? (lignes[i - 1]?.rang as number) : null;
        return {
          date: String(l.date_classement),
          rang: Number(l.rang),
          points: (l.points as number | null) ?? null,
          nbTournois: (l.nb_tournois as number | null) ?? null,
          club: (l.club as string | null) ?? null,
          ligue: (l.ligue as string | null) ?? null,
          evolution: precedent == null ? null : precedent - Number(l.rang),
        };
      });
    },

    async ligues() {
      return ligues();
    },

    async ligueParSlug(slug) {
      return (await ligues()).find((l) => l.slug === slug) ?? null;
    },

    async clubsDeLigue(ligue) {
      return [...(await clubs()).values()]
        .filter((c) => c.ligue === ligue)
        .sort((a, b) => b.nbH + b.nbF - (a.nbH + a.nbF) || a.club.localeCompare(b.club, 'fr'));
    },

    async clubParSlug(slug) {
      return (await clubs()).get(slug) ?? null;
    },

    async joueursClub(club) {
      const d = await dates();
      const lignes = await sql.tous(
        `SELECT slug, prenom, nom, sexe, club, ligue, rang, points
           FROM joueurs WHERE club = ? AND date_dernier_classement IN (?, ?) AND rang IS NOT NULL
          ORDER BY sexe, rang LIMIT ${LIMITE_CLUB}`,
        [club, d.H[0]?.date ?? '', d.F[0]?.date ?? ''],
      );
      return lignes.map(resume);
    },

    async slugClub(club, ligue) {
      const tous = [...(await clubs()).values()];
      const exact = tous.find((c) => c.club === club && (c.ligue ?? null) === (ligue ?? null));
      return (exact ?? tous.find((c) => c.club === club))?.slug ?? null;
    },
  };
}
