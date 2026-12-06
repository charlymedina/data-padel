/** Petites fonctions de texte et de mise en forme (français). */

/** « Éloïse Müller » → « eloise muller » (même règle que la colonne nom_recherche du pipeline). */
export function sansAccents(texte: string): string {
  return texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** « TC des Tilleuls (Tours) » → « tc-des-tilleuls-tours » */
export function slugifier(texte: string): string {
  return sansAccents(texte)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** « 2026-12-01 » → « déc. 2026 » */
export function moisCourt(dateIso: string): string {
  const [a, m] = dateIso.split('-');
  return `${MOIS[Number(m) - 1] ?? '?'} ${a}`;
}

/** « 2026-12-01 » → « décembre 2026 » */
export function moisLong(dateIso: string): string {
  const [a, m] = dateIso.split('-');
  return `${MOIS_LONG[Number(m) - 1] ?? '?'} ${a}`;
}

/** « 2026-12-01 » → « 1 déc. 2026 » */
export function dateCourte(dateIso: string): string {
  const [a, m, j] = dateIso.split('-');
  return `${Number(j)} ${MOIS[Number(m) - 1] ?? '?'} ${a}`;
}

const FORMAT_NOMBRE = new Intl.NumberFormat('fr-FR');
export function nombre(n: number | null | undefined): string {
  return n === null || n === undefined ? '–' : FORMAT_NOMBRE.format(n);
}

/** Rang affiché : « 1er », « 2e », « 1 523e » */
export function rangTexte(rang: number | null | undefined): string {
  if (rang === null || rang === undefined) return '–';
  return rang === 1 ? '1er' : `${nombre(rang)}e`;
}

/** Nom affiché : « Dylan Guichard » (le nom arrive en majuscules dans les fichiers FFT). */
export function nomAffiche(prenom: string, nom: string): string {
  const casse = (s: string) => s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, l: string) => sep + l.toUpperCase());
  return `${casse(prenom)} ${casse(nom)}`.trim();
}

/** Libellés de club/ligue en majuscules → casse lisible (« ILE DE FRANCE » → « Ile De France » serait laid : on garde les petits mots). */
const PETITS_MOTS = new Set(['de', 'des', 'du', 'la', 'le', 'les', 'et', 'en', 'sur', 'sous', 'aux', 'au', "d'", "l'"]);
export function libelle(texte: string | null | undefined): string {
  if (!texte) return '–';
  return texte
    .toLowerCase()
    .split(/(\s+|-)/)
    .map((mot, i) => {
      if (i > 0 && PETITS_MOTS.has(mot)) return mot;
      if (/^(tc|ac|asc|us|as|cs|sc|ptc|tcm|asptt|fc|ttc|usm|ca)$/.test(mot)) return mot.toUpperCase();
      return mot.replace(/^(d'|l')?(\p{L})/u, (_, ap: string | undefined, l: string) => (ap ?? '') + l.toUpperCase());
    })
    .join('');
}

export const SEXES = { H: 'Messieurs', F: 'Dames' } as const;
export type Sexe = keyof typeof SEXES;
export function estSexe(v: unknown): v is Sexe {
  return v === 'H' || v === 'F';
}
