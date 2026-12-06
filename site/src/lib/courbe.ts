/**
 * Courbe d'évolution en SVG, sans librairie : la même fonction sert côté serveur (affichage
 * immédiat, sans JavaScript) et côté navigateur (redessin à la largeur réelle de l'écran).
 * Une seule série par graphique, un seul axe vertical (le rang et les points ont deux graphiques).
 */

export interface PointCourbe {
  date: string; // ISO AAAA-MM-JJ
  valeur: number;
}

export interface OptionsCourbe {
  largeur: number;
  hauteur: number;
  /** Axe inversé : la plus petite valeur en haut (rang 1 en haut). */
  inverse?: boolean;
  /** Libellé accessible du graphique. */
  titre: string;
  formatValeur?: (v: number) => string;
}

const MARGE = { haut: 14, droite: 16, bas: 26, gauche: 52 };

/** Graduations « rondes » (1, 2, 5 × 10ⁿ) couvrant [min, max]. */
export function graduations(min: number, max: number, nbVise = 4): number[] {
  if (min === max) return [min];
  const brut = (max - min) / nbVise;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const pas = [1, 2, 5, 10].map((m) => m * puissance).find((p) => p >= brut) ?? brut;
  const debut = Math.ceil(min / pas) * pas;
  const res: number[] = [];
  for (let v = debut; v <= max + pas * 1e-9; v += pas) res.push(Math.round(v * 1e6) / 1e6);
  return res;
}

function echapper(t: string): string {
  return t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function temps(dateIso: string): number {
  return Date.parse(`${dateIso}T00:00:00Z`);
}

export interface GeometrieCourbe {
  x: (date: string) => number;
  y: (v: number) => number;
  gauche: number;
  droite: number;
  haut: number;
  bas: number;
  vMin: number;
  vMax: number;
}

export function geometrie(points: PointCourbe[], o: OptionsCourbe): GeometrieCourbe {
  const t0 = temps(points[0]!.date);
  const t1 = temps(points.at(-1)!.date);
  const valeurs = points.map((p) => p.valeur);
  let vMin = Math.min(...valeurs);
  let vMax = Math.max(...valeurs);
  if (o.inverse) vMin = Math.max(1, vMin);
  if (vMin === vMax) {
    vMin = o.inverse ? Math.max(1, vMin - 1) : Math.max(0, vMin - 1);
    vMax = vMax + 1;
  }
  const marge = (vMax - vMin) * 0.06;
  vMin = o.inverse ? Math.max(1, vMin - marge) : Math.max(0, vMin - marge);
  vMax += marge;
  const gauche = MARGE.gauche;
  const droite = o.largeur - MARGE.droite;
  const haut = MARGE.haut;
  const bas = o.hauteur - MARGE.bas;
  return {
    x: (date) => (t1 === t0 ? (gauche + droite) / 2 : gauche + ((temps(date) - t0) / (t1 - t0)) * (droite - gauche)),
    y: (v) => {
      const r = (v - vMin) / (vMax - vMin);
      return o.inverse ? haut + r * (bas - haut) : bas - r * (bas - haut);
    },
    gauche,
    droite,
    haut,
    bas,
    vMin,
    vMax,
  };
}

/** Produit le SVG complet (chaîne) ; les couleurs viennent des variables CSS du thème. */
export function svgCourbe(points: PointCourbe[], o: OptionsCourbe): string {
  if (points.length === 0) return '';
  const fmt = o.formatValeur ?? ((v: number) => String(v));
  const g = geometrie(points, o);
  const parts: string[] = [];

  // Grille horizontale + valeurs de l'axe (graduations entières pour le rang).
  const ticks = graduations(g.vMin, g.vMax, o.hauteur < 200 ? 3 : 5).filter((v) => !o.inverse || (Number.isInteger(v) && v >= 1));
  // Rang : on montre toujours « 1 » quand la courbe l'atteint (graduations 2, 4, 6… sinon).
  const pas = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1;
  if (o.inverse && g.vMin <= 1 && ticks[0] !== 1 && (ticks[0] ?? 2) - 1 >= pas / 2) ticks.unshift(1);
  for (const v of ticks) {
    const y = g.y(v).toFixed(1);
    parts.push(`<line class="grille" x1="${g.gauche}" x2="${g.droite}" y1="${y}" y2="${y}"/>`);
    parts.push(`<text class="axe" x="${g.gauche - 8}" y="${y}" text-anchor="end" dominant-baseline="middle">${echapper(fmt(v))}</text>`);
  }

  // Axe du temps : une graduation par année (au plus ~1 tous les 70 px).
  const annees = [...new Set(points.map((p) => p.date.slice(0, 4)))];
  const pasAnnee = Math.max(1, Math.ceil(annees.length / Math.max(1, Math.floor((g.droite - g.gauche) / 70))));
  annees.forEach((a, i) => {
    if (i % pasAnnee !== 0) return;
    const date = `${a}-01-01` < points[0]!.date ? points[0]!.date : `${a}-01-01`;
    const x = g.x(date);
    if (x > g.droite - 10) return;
    parts.push(`<line class="repere" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${g.bas}" y2="${g.bas + 4}"/>`);
    parts.push(`<text class="axe" x="${x.toFixed(1)}" y="${g.bas + 17}" text-anchor="middle">${a}</text>`);
  });
  parts.push(`<line class="ligne-base" x1="${g.gauche}" x2="${g.droite}" y1="${g.bas}" y2="${g.bas}"/>`);

  // La courbe. Un mois sans classement (trou de plus de 45 jours) coupe la ligne.
  let d = '';
  points.forEach((p, i) => {
    const trou = i > 0 && temps(p.date) - temps(points[i - 1]!.date) > 45 * 86_400_000;
    d += `${i === 0 || trou ? 'M' : 'L'}${g.x(p.date).toFixed(1)},${g.y(p.valeur).toFixed(1)}`;
  });
  parts.push(`<path class="serie" d="${d}"/>`);
  if (points.length === 1) parts.push(`<circle class="point" cx="${g.x(points[0]!.date)}" cy="${g.y(points[0]!.valeur)}" r="4"/>`);

  // Dernier point mis en avant, avec sa valeur (seule étiquette directe).
  const dernier = points.at(-1)!;
  const xd = g.x(dernier.date);
  const yd = g.y(dernier.valeur);
  parts.push(`<circle class="point-fin" cx="${xd.toFixed(1)}" cy="${yd.toFixed(1)}" r="4.5"/>`);

  // Calque de survol (déplacé par le script) : ligne verticale + point.
  parts.push(
    `<g class="survol" visibility="hidden"><line class="curseur" x1="0" x2="0" y1="${g.haut}" y2="${g.bas}"/><circle class="point-survol" r="5" cx="0" cy="0"/></g>`,
  );

  return `<svg viewBox="0 0 ${o.largeur} ${o.hauteur}" width="${o.largeur}" height="${o.hauteur}" role="img" aria-label="${echapper(o.titre)}">${parts.join('')}</svg>`;
}
