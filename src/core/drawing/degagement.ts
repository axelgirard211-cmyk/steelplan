import { arcEnPoints, lignesDe } from './encombrement';
import { boitesSeTouchent, coinsDuTexte, emprise } from './geometrie2d';
import { pt, type Bbox, type DrawEntity, type Pt } from './scene';

/**
 * TEXTES DÉGAGÉS — un trait s'interrompt au passage d'un nombre (ISO 129-1).
 *
 * ⚠ « 36000 » coupé en deux par l'axe de la file 4, « 84,3° » à travers une
 * semelle, « GC3 » sous le trait de la bulle voisine : au papier, un chiffre
 * barré se devine, et on perce où l'on a deviné. Le dossier d'un hangar en
 * comptait deux cents. Aucune règle de placement ne les évite tous : le dessin
 * est plein là où il y a le plus à coter.
 *
 * Les moteurs qui PEIGNENT (écran, PDF) demandent donc ici leur ordre de tracé :
 * les traits, les bulles de repère sur leur disque de papier, un fond sous chaque
 * texte encore traversé, puis les textes. La planche garde ses entités telles
 * quelles : le dessinateur n'a pas de fonds à déplacer dans l'éditeur, et le DXF,
 * qui n'en connaît pas, n'en reçoit pas.
 */
export function aPeindre(entites: readonly DrawEntity[]): readonly DrawEntity[] {
  const bulles = bullesDe(entites);
  const obstacles = entites.flatMap((e, rang) => (e.kind === 'texte' || FILETS.has(e.layer) || estClair(e) ? [] : [{ rang, e, boite: emprise([e]) }]));
  const papiers = entites.flatMap((e, rang) => (estPapier(e) ? [{ rang, e }] : [])).reverse();
  const disques = [...bulles.keys()].flatMap((b): DrawEntity[] =>
    obstacles.some((o) => !bulles.has(o.e as Cercle) && entreDans(b, o.e)) ? [fond(arcEnPoints(b.c, b.r, 0, 2 * Math.PI))] : [],
  );
  const dansUneBulle = new Set<DrawEntity>(bulles.values());
  const fonds = entites.flatMap((e, rang): DrawEntity[] => {
    // ⚠ Pas de fond sous un repère : le disque suffit, et un rectangle mordrait le cercle.
    if (e.kind !== 'texte' || dansUneBulle.has(e)) return [];
    const coins = coinsDuTexte(e);
    const boite: Bbox = { min: pt(Math.min(...coins.map((q) => q.x)), Math.min(...coins.map((q) => q.y))), max: pt(Math.max(...coins.map((q) => q.x)), Math.max(...coins.map((q) => q.y))) };
    // Un fond déjà posé sous le texte a caché tout ce qui le précède.
    const milieu = pt((boite.min.x + boite.max.x) / 2, (boite.min.y + boite.max.y) / 2);
    const cache = papiers.find((p) => p.rang < rang && contient(p.e, milieu))?.rang ?? -1;
    const repere = new Repere(coins);
    const barre = obstacles.some((o) => o.rang > cache && boitesSeTouchent(o.boite, boite) && repere.estTraversePar(o.e));
    return barre ? [fond(repere.contour())] : [];
  });
  if (fonds.length + disques.length === 0) return entites;
  const traits = entites.filter((e) => e.kind !== 'texte' && !bulles.has(e as Cercle));
  // ⚠ Tous les textes après tous les fonds : aucun n'efface son voisin.
  return [...traits, ...disques, ...bulles.keys(), ...fonds, ...entites.filter((e) => e.kind === 'texte')];
}

const fond = (contour: readonly Pt[]): DrawEntity => ({ kind: 'remplissage', contour, trous: [], gris: 1, layer: 'texte' });

type Cercle = Extract<DrawEntity, { kind: 'cercle' }>;
type Texte = Extract<DrawEntity, { kind: 'texte' }>;

/** Cercles de repérage qui portent un repère en leur centre, et ce repère. */
function bullesDe(entites: readonly DrawEntity[]): Map<Cercle, Texte> {
  const centres = entites.filter((e): e is Texte => e.kind === 'texte' && e.ancrage === 'centre' && e.ligneDeBase === 'milieu');
  return new Map(
    entites.flatMap((e): [Cercle, Texte][] => {
      if (e.kind !== 'cercle' || e.layer !== 'reperage') return [];
      const t = centres.find((x) => Math.hypot(x.at.x - e.c.x, x.at.y - e.c.y) < 0.1);
      return t ? [[e, t]] : [];
    }),
  );
}

/** L'entité passe-t-elle derrière la bulle ? Un trait de rappel qui s'arrête à son bord, non. */
function entreDans(b: Cercle, e: DrawEntity): boolean {
  const boite = emprise([e]);
  const r = b.r - RETRAIT;
  if (!boitesSeTouchent(boite, { min: pt(b.c.x - r, b.c.y - r), max: pt(b.c.x + r, b.c.y + r) })) return false;
  const passe = (p: Pt, q: Pt): boolean => {
    const [dx, dy] = [q.x - p.x, q.y - p.y];
    const t = Math.min(1, Math.max(0, ((b.c.x - p.x) * dx + (b.c.y - p.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x + t * dx - b.c.x, p.y + t * dy - b.c.y) < r;
  };
  return lignesDe(e).some((l) => l.some((q, i) => i > 0 && passe(l[i - 1] as Pt, q))) || ('contour' in e && contient(e, b.c));
}

/** Cadre et cartouche sont des cases : leurs filets bordent les textes, ils ne les barrent pas. */
const FILETS: ReadonlySet<DrawEntity['layer']> = new Set(['cadre', 'cartouche']);

/** Le fond déborde les lettres, moins que l'écart entre un nombre et sa ligne de cote (mm). */
const DEBORD = { x: 0.4, y: 0.3 } as const;
/** Frôler n'est pas barrer : le texte est rentré d'autant avant d'être comparé aux traits (mm). */
const RETRAIT = 0.2;

type Aplat = Extract<DrawEntity, { kind: 'remplissage' }>;
const estPapier = (e: DrawEntity): e is Aplat => e.kind === 'remplissage' && e.gris >= 0.999;
/** Un gris clair laisse lire le texte qu'il porte. */
const estClair = (e: DrawEntity): boolean => e.kind === 'remplissage' && e.gris > 0.5;

function contient(e: { readonly contour: readonly Pt[]; readonly trous: readonly (readonly Pt[])[] }, p: Pt): boolean {
  let dedans = false;
  for (const poly of [e.contour, ...e.trous]) {
    for (const [i, a] of poly.entries()) {
      const b = poly[(i + 1) % poly.length] as Pt;
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dedans = !dedans;
    }
  }
  return dedans;
}

/** Le texte vu dans ses propres axes : un rectangle droit, quelle que soit sa rotation. */
class Repere {
  private readonly o: Pt;
  private readonly u: Pt;
  private readonly v: Pt;
  private readonly l: number;
  private readonly h: number;

  constructor(coins: readonly Pt[]) {
    const [o, a, , b] = coins as [Pt, Pt, Pt, Pt];
    this.o = o;
    this.l = Math.hypot(a.x - o.x, a.y - o.y);
    this.h = Math.hypot(b.x - o.x, b.y - o.y);
    this.u = pt((a.x - o.x) / this.l, (a.y - o.y) / this.l);
    this.v = pt(-this.u.y, this.u.x);
  }

  contour(): Pt[] {
    const { x, y } = DEBORD;
    return [this.vers(-x, -y), this.vers(this.l + x, -y), this.vers(this.l + x, this.h + y), this.vers(-x, this.h + y)];
  }

  estTraversePar(e: DrawEntity): boolean {
    return (
      lignesDe(e).some((l) => l.some((q, i) => i > 0 && this.coupe(l[i - 1] as Pt, q))) ||
      ('contour' in e && contient(e, this.vers(this.l / 2, this.h / 2)))
    );
  }

  private vers(x: number, y: number): Pt {
    return pt(this.o.x + this.u.x * x + this.v.x * y, this.o.y + this.u.y * x + this.v.y * y);
  }

  /** Le segment passe-t-il dans le rectangle ? On le raccourcit bord après bord (Liang et Barsky). */
  private coupe(a: Pt, b: Pt): boolean {
    const local = (q: Pt): Pt => pt((q.x - this.o.x) * this.u.x + (q.y - this.o.y) * this.u.y, (q.x - this.o.x) * this.v.x + (q.y - this.o.y) * this.v.y);
    const [p, q] = [local(a), local(b)];
    let [t0, t1] = [0, 1];
    for (const [depuis, d, max] of [[p.x, q.x - p.x, this.l], [p.y, q.y - p.y, this.h]] as const) {
      const [bas, haut] = [RETRAIT, max - RETRAIT];
      if (Math.abs(d) < 1e-9) {
        if (depuis <= bas || depuis >= haut) return false;
        continue;
      }
      const [x, y] = [(bas - depuis) / d, (haut - depuis) / d];
      t0 = Math.max(t0, Math.min(x, y));
      t1 = Math.min(t1, Math.max(x, y));
    }
    return t0 < t1;
  }
}
