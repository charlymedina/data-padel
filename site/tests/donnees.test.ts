import { beforeAll, describe, expect, test } from 'vitest';
import { resolve } from 'node:path';
import { ouvrirBase } from '../src/lib/donnees/index';
import { creerDepotSqlite, motsRecherche, PAR_PAGE_MAX } from '../src/lib/donnees/sqlite';
import type { DepotPadel } from '../src/lib/donnees/types';

const FIXTURE = resolve(import.meta.dirname, 'fixtures/padel-test.sqlite');
let depot: DepotPadel;

beforeAll(() => {
  depot = creerDepotSqlite(ouvrirBase(FIXTURE));
});

describe('motsRecherche', () => {
  test('retire accents, majuscules et ponctuation', () => {
    expect(motsRecherche('  Jean-Éric DUPONT ')).toEqual(['jean', 'eric', 'dupont']);
  });
  test('limite à 4 mots', () => {
    expect(motsRecherche('a b c d e f')).toHaveLength(4);
  });
});

describe('chiffresCles et dates', () => {
  test('dernière date = décembre 2026, première = octobre 2018', async () => {
    const c = await depot.chiffresCles();
    expect(c.derniereDate).toBe('2026-12-01');
    expect(c.premiereDate?.startsWith('2018-10')).toBe(true);
    expect(c.nbClassesH).toBeGreaterThan(0);
    expect(c.nbClassesF).toBeGreaterThan(0);
  });
  test('dates triées de la plus récente à la plus ancienne', async () => {
    const d = await depot.dates('F');
    expect(d[0]).toBe('2026-12-01');
    expect([...d].sort().reverse()).toEqual(d);
  });
});

describe('top', () => {
  test('renvoie les meilleurs du sexe demandé, triés par rang', async () => {
    const top = await depot.top('F', 10);
    expect(top).toHaveLength(10);
    expect(top.every((j) => j.sexe === 'F')).toBe(true);
    expect(top[0]?.rang).toBe(1);
    const rangs = top.map((j) => j.rang ?? 0);
    expect([...rangs].sort((a, b) => a - b)).toEqual(rangs);
  });
});

describe('rechercher', () => {
  test('insensible aux accents et à la casse', async () => {
    const avec = await depot.rechercher('LÉA');
    const sans = await depot.rechercher('lea');
    expect(avec.length).toBeGreaterThan(0);
    expect(avec.map((j) => j.slug)).toEqual(sans.map((j) => j.slug));
    expect(avec.every((j) => j.prenom === 'Léa')).toBe(true);
  });
  test('plusieurs mots = tous doivent correspondre', async () => {
    const [premier] = await depot.top('H', 1);
    const r = await depot.rechercher(`${premier!.prenom} ${premier!.nom}`);
    expect(r.map((j) => j.slug)).toContain(premier!.slug);
  });
  test('moins de 2 caractères ou jokers SQL → rien', async () => {
    expect(await depot.rechercher('a')).toEqual([]);
    expect(await depot.rechercher('%%')).toEqual([]);
  });
  test('limite respectée', async () => {
    expect((await depot.rechercher('an', 3)).length).toBeLessThanOrEqual(3);
  });
});

describe('classement', () => {
  test('pagination et total du dernier classement', async () => {
    const p1 = await depot.classement({ sexe: 'H', parPage: 20 });
    expect(p1.lignes).toHaveLength(20);
    expect(p1.total).toBe((await depot.chiffresCles()).nbClassesH);
    const p2 = await depot.classement({ sexe: 'H', parPage: 20, page: 2 });
    expect(p2.lignes[0]!.rang!).toBeGreaterThanOrEqual(p1.lignes.at(-1)!.rang!);
  });
  test('filtre par date historique', async () => {
    const p = await depot.classement({ sexe: 'F', date: '2020-01-07' });
    expect(p.total).toBeGreaterThan(0);
    expect(p.lignes[0]?.rang).toBe(1);
  });
  test('date inconnue → page vide', async () => {
    const p = await depot.classement({ sexe: 'F', date: '1999-01-01' });
    expect(p.lignes).toEqual([]);
  });
  test('filtre ligue', async () => {
    const [ligue] = await depot.ligues();
    const p = await depot.classement({ sexe: 'H', ligue: ligue!.ligue });
    expect(p.lignes.length).toBeGreaterThan(0);
    expect(p.lignes.every((l) => l.ligue === ligue!.ligue)).toBe(true);
  });
  test('filtre nom', async () => {
    const p = await depot.classement({ sexe: 'F', q: 'camille' });
    expect(p.lignes.every((l) => l.prenom === 'Camille')).toBe(true);
  });
  test('page hors limites ramenée à la dernière page, parPage plafonné', async () => {
    const p = await depot.classement({ sexe: 'H', page: 99999, parPage: 9999 });
    expect(p.parPage).toBe(PAR_PAGE_MAX);
    expect(p.page).toBe(p.nbPages);
  });
  test('évolution = rang précédent − rang actuel', async () => {
    const p = await depot.classement({ sexe: 'H', parPage: 50 });
    const avecEvo = p.lignes.find((l) => l.evolution !== null)!;
    const j = await depot.joueur(avecEvo.slug);
    const h = await depot.historique(j!.idCrm);
    const [avant, apres] = h.slice(-2);
    expect(avecEvo.evolution).toBe(avant!.rang - apres!.rang);
  });
});

describe('joueur et historique', () => {
  test('fiche complète et historique chronologique', async () => {
    const [premier] = await depot.top('F', 1);
    const j = await depot.joueur(premier!.slug);
    expect(j?.classeActuellement).toBe(true);
    expect(j?.meilleurRang).toBe(1);
    const h = await depot.historique(j!.idCrm);
    expect(h.length).toBeGreaterThan(1);
    expect(h[0]!.date).toBe(j!.datePremierClassement);
    expect(h.at(-1)!.date).toBe(j!.dateDernierClassement);
    expect(h[0]!.evolution).toBeNull();
  });
  test('slug inconnu → null', async () => {
    expect(await depot.joueur('inconnu-123')).toBeNull();
  });
});

describe('ligues et clubs', () => {
  test('ligues avec slug et effectifs', async () => {
    const ligues = await depot.ligues();
    expect(ligues.length).toBeGreaterThan(0);
    const l = await depot.ligueParSlug(ligues[0]!.slug);
    expect(l?.ligue).toBe(ligues[0]!.ligue);
  });
  test('clubs d\'une ligue → page club → joueurs du club', async () => {
    const [ligue] = await depot.ligues();
    const clubs = await depot.clubsDeLigue(ligue!.ligue);
    expect(clubs.length).toBeGreaterThan(0);
    const club = await depot.clubParSlug(clubs[0]!.slug);
    expect(club?.club).toBe(clubs[0]!.club);
    const joueurs = await depot.joueursClub(club!.club);
    expect(joueurs.length).toBe(club!.nbH + club!.nbF);
    expect(await depot.slugClub(club!.club, club!.ligue)).toBe(club!.slug);
  });
});
