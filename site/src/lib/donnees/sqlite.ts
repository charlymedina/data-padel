/**
 * Accès aux données : implémentation SQLite (better-sqlite3, lecture seule) du DepotPadel.
 * Les requêtes SQL sont volontairement simples et commentées : elles suivent le contrat
 * défini par le pipeline (tables joueurs, classements, dates_classement, clubs, ligues).
 */
import type Database from 'better-sqlite3';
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

type Ligne = Record<string, unknown>;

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

function memo<T>(calcul: () => T): () => T {
  let valeur: T | undefined;
  let calculeLe = 0;
  return () => {
    if (valeur === undefined || Date.now() - calculeLe > DUREE_CACHE_MS) {
      valeur = calcul();
      calculeLe = Date.now();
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

export function creerDepotSqlite(db: Database.Database): DepotPadel {
  const dates = memo(() => {
    const lignes = db
      .prepare(`SELECT date_classement AS d, sexe, nb_joueurs AS n FROM dates_classement ORDER BY date_classement DESC`)
      .all() as { d: string; sexe: string; n: number }[];
    const parSexe: Record<Sexe, { date: string; nb: number }[]> = { H: [], F: [] };
    for (const l of lignes) if (estSexe(l.sexe)) parSexe[l.sexe].push({ date: l.d, nb: l.n });
    return parSexe;
  });
  const derniereDate = () => {
    const d = dates();
    return [d.H[0]?.date, d.F[0]?.date].filter(Boolean).sort().at(-1) ?? null;
  };

  const ligues = memo((): Ligue[] => {
    const lignes = db.prepare(`SELECT ligue, sexe, nb_joueurs AS n FROM ligues WHERE ligue IS NOT NULL`).all() as {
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

  const clubs = memo(() => {
    const lignes = db.prepare(`SELECT club, ligue, sexe, nb_joueurs AS n FROM clubs WHERE club IS NOT NULL`).all() as {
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

  const stmtNbPublies = db.prepare(`SELECT COUNT(*) AS n FROM classements WHERE date_classement = ? AND sexe = ?`);
  const cacheNbPublies = new Map<string, number>();
  const nbPublies = (date: string, sexe: Sexe): number => {
    const cle = `${date}|${sexe}`;
    if (!cacheNbPublies.has(cle)) cacheNbPublies.set(cle, (stmtNbPublies.get(date, sexe) as { n: number }).n);
    return cacheNbPublies.get(cle)!;
  };

  const stmtJoueur = db.prepare(`SELECT * FROM joueurs WHERE slug = ?`);
  const stmtHistorique = db.prepare(
    `SELECT date_classement, rang, points, nb_tournois, club, ligue
       FROM classements WHERE id_crm = ? ORDER BY date_classement`,
  );
  const stmtTop = db.prepare(
    `SELECT slug, prenom, nom, sexe, club, ligue, rang, points
       FROM joueurs WHERE sexe = ? AND date_dernier_classement = ? AND rang IS NOT NULL
      ORDER BY rang, nom LIMIT ?`,
  );
  const stmtClub = db.prepare(
    `SELECT slug, prenom, nom, sexe, club, ligue, rang, points
       FROM joueurs WHERE club = ? AND date_dernier_classement IN (?, ?) AND rang IS NOT NULL
      ORDER BY sexe, rang LIMIT ${LIMITE_CLUB}`,
  );

  return {
    async chiffresCles(): Promise<ChiffresCles> {
      const d = dates();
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
      return dates()[sexe].map((x) => x.date);
    },

    async top(sexe, limite) {
      const date = dates()[sexe][0]?.date;
      if (!date) return [];
      return (stmtTop.all(sexe, date, Math.min(Math.max(1, limite), 100)) as Ligne[]).map(resume);
    },

    async rechercher(q, limite = 10) {
      const mots = motsRecherche(q);
      if (mots.length === 0 || mots.join('').length < 2) return [];
      const conditions = mots.map(() => `nom_recherche LIKE ? ESCAPE '\\'`).join(' AND ');
      // Les joueurs classés au dernier classement d'abord, puis par rang.
      const sql = `SELECT slug, prenom, nom, sexe, club, ligue, rang, points FROM joueurs
                    WHERE ${conditions}
                    ORDER BY (date_dernier_classement = ?) DESC, rang IS NULL, rang, nom
                    LIMIT ?`;
      const n = Math.min(Math.max(1, limite), LIMITE_RECHERCHE_MAX);
      return (db.prepare(sql).all(...mots.map(motifLike), derniereDate(), n) as Ligne[]).map(resume);
    },

    async classement(filtres: FiltresClassement): Promise<Page<LigneClassement>> {
      const datesSexe = dates()[filtres.sexe];
      const iDate = filtres.date ? datesSexe.findIndex((x) => x.date === filtres.date) : 0;
      const parPage = Math.min(Math.max(1, filtres.parPage ?? PAR_PAGE_DEFAUT), PAR_PAGE_MAX);
      const page = Math.min(Math.max(1, Math.trunc(filtres.page ?? 1)), PAGE_MAX);
      const vide = { lignes: [], total: 0, page: 1, nbPages: 1, parPage };
      const date = datesSexe[iDate]?.date;
      if (iDate < 0 || !date) return vide;
      const datePrecedente = datesSexe[iDate + 1]?.date ?? null;

      const where = [`c.date_classement = @date`, `c.sexe = @sexe`];
      const params: Record<string, unknown> = { date, sexe: filtres.sexe, datePrecedente };
      if (filtres.ligue) {
        where.push(`c.ligue = @ligue`);
        params.ligue = filtres.ligue;
      }
      motsRecherche(filtres.q ?? '').forEach((mot, i) => {
        where.push(`j.nom_recherche LIKE @mot${i} ESCAPE '\\'`);
        params[`mot${i}`] = motifLike(mot);
      });
      // Nombre de lignes réellement publiées (dates_classement.nb_joueurs compte aussi mineurs et anonymes).
      const total = where.length > 2
        ? (db
            .prepare(`SELECT COUNT(*) AS n FROM classements c JOIN joueurs j ON j.id_crm = c.id_crm WHERE ${where.join(' AND ')}`)
            .get(params) as { n: number }).n
        : nbPublies(date, filtres.sexe);
      const nbPages = Math.max(1, Math.ceil(total / parPage));
      const pageEffective = Math.min(page, nbPages);

      // Rang du classement précédent (même joueur, date juste avant) → évolution calculée ici,
      // indépendamment de la convention de signe de la colonne « evolution » de la source.
      const lignes = db
        .prepare(
          `SELECT j.slug, j.prenom, j.nom, j.sexe, c.club, c.ligue, c.rang, c.points, c.nb_tournois,
                  p.rang AS rang_precedent
             FROM classements c
             JOIN joueurs j ON j.id_crm = c.id_crm
             LEFT JOIN classements p ON p.id_crm = c.id_crm AND p.date_classement = @datePrecedente
            WHERE ${where.join(' AND ')}
            ORDER BY c.rang, j.nom
            LIMIT @limite OFFSET @decalage`,
        )
        .all({ ...params, limite: parPage, decalage: (pageEffective - 1) * parPage }) as Ligne[];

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
      const l = stmtJoueur.get(slug) as Ligne | undefined;
      if (!l) return null;
      return {
        ...resume(l),
        idCrm: Number(l.id_crm),
        nationalite: (l.nationalite as string | null) ?? null,
        comite: (l.comite as string | null) ?? null,
        nbTournois: (l.nb_tournois as number | null) ?? null,
        meilleurRang: (l.meilleur_rang as number | null) ?? null,
        assimile: Boolean(l.assimile),
        datePremierClassement: (l.date_premier_classement as string | null) ?? null,
        dateDernierClassement: (l.date_dernier_classement as string | null) ?? null,
        classeActuellement: l.date_dernier_classement != null && l.date_dernier_classement === dates()[resume(l).sexe][0]?.date,
      } satisfies Joueur;
    },

    async historique(idCrm) {
      const lignes = stmtHistorique.all(idCrm) as Ligne[];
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
      return ligues().find((l) => l.slug === slug) ?? null;
    },

    async clubsDeLigue(ligue) {
      return [...clubs().values()]
        .filter((c) => c.ligue === ligue)
        .sort((a, b) => b.nbH + b.nbF - (a.nbH + a.nbF) || a.club.localeCompare(b.club, 'fr'));
    },

    async clubParSlug(slug) {
      return clubs().get(slug) ?? null;
    },

    async joueursClub(club) {
      const d = dates();
      return (stmtClub.all(club, d.H[0]?.date ?? '', d.F[0]?.date ?? '') as Ligne[]).map(resume);
    },

    async slugClub(club, ligue) {
      for (const c of clubs().values()) if (c.club === club && (c.ligue ?? null) === (ligue ?? null)) return c.slug;
      for (const c of clubs().values()) if (c.club === club) return c.slug;
      return null;
    },
  };
}
