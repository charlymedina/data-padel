/**
 * Ce que le site sait demander aux données. Les pages ne parlent qu'à cette interface :
 * aujourd'hui une base SQLite locale (better-sqlite3), demain Cloudflare D1 sans toucher aux pages.
 * Toutes les méthodes sont asynchrones pour cette raison (D1 l'est).
 */
import type { Sexe } from '../texte';

export interface JoueurResume {
  slug: string;
  prenom: string;
  nom: string;
  sexe: Sexe;
  club: string | null;
  ligue: string | null;
  rang: number | null;
  points: number | null;
}

export interface Joueur extends JoueurResume {
  idCrm: number;
  nationalite: string | null;
  comite: string | null;
  nbTournois: number | null;
  meilleurRang: number | null;
  assimile: boolean;
  datePremierClassement: string | null;
  dateDernierClassement: string | null;
  /** Vrai si le joueur figure dans le dernier classement publié. */
  classeActuellement: boolean;
}

export interface PointHistorique {
  date: string;
  rang: number;
  points: number | null;
  nbTournois: number | null;
  club: string | null;
  ligue: string | null;
  /** Places gagnées depuis le classement précédent du joueur (positif = progression). */
  evolution: number | null;
}

export interface LigneClassement extends JoueurResume {
  nbTournois: number | null;
  /** Places gagnées par rapport au classement publié juste avant (positif = progression). */
  evolution: number | null;
}

export interface Page<T> {
  lignes: T[];
  total: number;
  page: number;
  nbPages: number;
  parPage: number;
}

export interface FiltresClassement {
  sexe: Sexe;
  /** Date ISO d'un classement publié ; absente = le plus récent. */
  date?: string;
  ligue?: string;
  /** Recherche sur le nom (insensible aux accents). */
  q?: string;
  page?: number;
  parPage?: number;
}

export interface ChiffresCles {
  derniereDate: string | null;
  premiereDate: string | null;
  nbClassesH: number;
  nbClassesF: number;
  nbDates: number;
}

export interface Ligue {
  ligue: string;
  slug: string;
  nbH: number;
  nbF: number;
}

export interface Club {
  club: string;
  slug: string;
  ligue: string | null;
  nbH: number;
  nbF: number;
}

export interface DepotPadel {
  chiffresCles(): Promise<ChiffresCles>;
  /** Dates de classement publiées pour un sexe, de la plus récente à la plus ancienne. */
  dates(sexe: Sexe): Promise<string[]>;
  top(sexe: Sexe, limite: number): Promise<JoueurResume[]>;
  rechercher(q: string, limite?: number): Promise<JoueurResume[]>;
  classement(filtres: FiltresClassement): Promise<Page<LigneClassement>>;
  joueur(slug: string): Promise<Joueur | null>;
  historique(idCrm: number): Promise<PointHistorique[]>;
  ligues(): Promise<Ligue[]>;
  ligueParSlug(slug: string): Promise<Ligue | null>;
  clubsDeLigue(ligue: string): Promise<Club[]>;
  clubParSlug(slug: string): Promise<Club | null>;
  /** Joueurs classés au dernier classement dans un club, tous sexes, triés par rang. */
  joueursClub(club: string): Promise<JoueurResume[]>;
  /** Slug de la page d'un club (null si le club n'a plus de classé au dernier classement). */
  slugClub(club: string, ligue: string | null): Promise<string | null>;
}
