import type { Bout } from '../../../core/geometry/coupeDAbout';
import { memberFrame } from '../../../core/geometry/member';
import type { Pt2 } from '../../../core/geometry/section';
import { add, distance, dot, normalize, scale, sub, type Vec3 } from '../../../core/math/vec3';
import type { ProjectParams } from '../../../core/model/project';
import { plateFrame } from '../../../core/build/connections/geom';
import type { Plate, StructuralModel } from '../../../core/build/types';
import { boutVisible } from '../../../core/edition3d/barres';
import { boulonsDe, copierTout, deplacerTout, retrouver } from '../../../core/edition3d/ensemble';
import { lexique } from '../../../core/edition3d/lexique';
import { translation } from '../../../core/edition3d/mouvement';
import { etirer } from '../../../core/edition3d/mouvoir';
import { reprendreTrous, trousDe, trousDuBoulon, type TrouSitue } from '../../../core/edition3d/percer';
import { planDeFace, type PlanDeTravail } from '../../../core/edition3d/plan';
import { changer } from '../../../core/edition3d/proprietes';
import { redessiner, sommetsDe } from '../../../core/edition3d/tracer';
import type { Apercu, Commande, Poste } from './conversation';
import { point, type Choisie, type Fin, type Point } from './demandes';
import { ou } from './faconner';
import { axesDe, barreEtiree, tenueDuCadre } from './mouvoir';

/**
 * POIGNÉES — les carrés d'une pièce choisie, que l'on attrape et que l'on tire.
 *
 * Tirer un about, un angle de tôle, un trou : chacune est une petite commande, avec
 * ses accrochages et sa saisie au clavier, comme les autres.
 */
export type Poignee = { readonly piece: string; readonly p: Vec3 } & (
  /** `trace` : le point tracé, quand la barre s'arrête en deçà, contre l'âme d'une poutre. */
  | { readonly sorte: 'bout'; readonly bout: Bout; readonly trace?: Vec3 }
  /** Milieu d'une barre, centre d'une tôle ou d'un jarret, boulon, cordon : la pièce entière. */
  | { readonly sorte: 'entier' }
  /** Angle d'une tôle ; ou milieu d'un bord, qui emmène ses deux angles. */
  | { readonly sorte: 'sommet' | 'bord'; readonly rang: number }
  | { readonly sorte: 'trou'; readonly trou: TrouSitue }
  /** Pointe d'un jarret : sa longueur. Son talon, sous la racine : sa hauteur. */
  | { readonly sorte: 'pointe' | 'talon'; readonly dir: Vec3 }
);

/** Au-delà, une pièce ne montre que l'essentiel : trop de carrés cachent ce qu'ils désignent. */
const SOMMETS_MAXI = 40;
const milieu = (a: Vec3, b: Vec3): Vec3 => scale(add(a, b), 0.5);

export function poigneesDe(p: ProjectParams, m: StructuralModel, ids: Iterable<string>): Poignee[] {
  const lx = lexique(m);
  const out: Poignee[] = [];
  for (const id of ids) {
    const b = lx.barres.get(id);
    const h = lx.jarrets.get(id);
    const pl = lx.toles.get(id);
    if (b) {
      const [a, z] = [boutVisible(b, 'start'), boutVisible(b, 'end')];
      const trace = (bout: Bout): { readonly trace?: Vec3 } => (b.arretes?.includes(bout) ? { trace: b[bout] } : {});
      out.push({ piece: id, sorte: 'bout', bout: 'start', p: a, ...trace('start') }, { piece: id, sorte: 'bout', bout: 'end', p: z, ...trace('end') }, { piece: id, sorte: 'entier', p: milieu(a, z) });
    } else if (h) {
      const dir = normalize(sub(h.tip, h.root));
      out.push(
        { piece: id, sorte: 'pointe', p: h.tip, dir },
        { piece: id, sorte: 'talon', p: add(h.root, scale(h.down, h.rootDepth + (h.sousAxe ?? 0))), dir: h.down },
        { piece: id, sorte: 'entier', p: milieu(h.root, h.tip) },
      );
    } else if (pl) {
      const s = sommetsDe(pl);
      if (s.length <= SOMMETS_MAXI) {
        s.forEach((q, rang) => out.push({ piece: id, sorte: 'sommet', rang, p: q }));
        s.forEach((q, rang) => {
          const suivant = s[(rang + 1) % s.length] as Vec3;
          if (distance(q, suivant) > 30) out.push({ piece: id, sorte: 'bord', rang, p: milieu(q, suivant) });
        });
      }
      out.push({ piece: id, sorte: 'entier', p: pl.origin });
      for (const trou of trousDe(p, m, id)) out.push({ piece: id, sorte: 'trou', trou, p: trou.centre });
    } else {
      const at = boulonsDe(m).get(id)?.at ?? lx.cordons.get(id)?.at;
      if (at) out.push({ piece: id, sorte: 'entier', p: at });
    }
  }
  return out;
}

/** Ce qui se tire avec cette poignée : elle, et les abouts choisis qui se trouvent au même point. */
export function solidaires(prise: Poignee, toutes: readonly Poignee[]): Poignee[] {
  if (prise.sorte !== 'bout') return [prise];
  return toutes.filter((x) => x === prise || (x.sorte === 'bout' && x.piece !== prise.piece && distance(traceDe(x), traceDe(prise)) < 1));
}

/** Où la main a tracé ce bout : deux barres d'un coin y sont ensemble, même quand l'une s'arrête contre l'autre. */
const traceDe = (x: Poignee): Vec3 => (x.sorte === 'bout' && x.trace) || x.p;

/** Contour d'une tôle, un angle ou un bord tiré de `pas`. */
function contourTire(pl: Plate, sorte: 'sommet' | 'bord', rang: number, pas: Vec3): Pt2[] {
  const { u, v } = plateFrame(pl);
  let d = { y: dot(pas, u), z: dot(pas, v) };
  const suivant = (rang + 1) % pl.outline.length;
  if (sorte === 'bord') {
    // Un bord s'écarte ou se rapproche : le long de lui-même, il ne change rien.
    const [a, b] = [pl.outline[rang] as Pt2, pl.outline[suivant] as Pt2];
    const l = Math.hypot(b.y - a.y, b.z - a.z);
    const n = { y: (b.z - a.z) / l, z: -(b.y - a.y) / l };
    const k = d.y * n.y + d.z * n.z;
    d = { y: n.y * k, z: n.z * k };
  }
  return pl.outline.map((q, i) => (i === rang || (sorte === 'bord' && i === suivant) ? { y: q.y + d.y, z: q.z + d.z } : q));
}

/** Attraper une poignée, et la mener ailleurs. */
export function* tirer(poste: Poste, prises: readonly Poignee[]): Commande {
  const [x] = prises;
  if (!x) return;
  const m = poste.modele();
  const lx = lexique(m);
  if (x.sorte === 'bout') return yield* tirerLesBouts(poste, prises);
  if (x.sorte === 'entier') return yield* tirerLaPiece(poste, x);
  if (x.sorte === 'trou') return yield* tirerLeTrou(poste, x.trou);

  if ('dir' in x) {
    const h = lx.jarrets.get(x.piece);
    if (!h) return;
    const l = x.sorte === 'pointe' ? distance(h.root, h.tip) : h.rootDepth;
    const mesure = (q: Vec3): number => l + dot(sub(q, x.p), x.dir);
    const b = yield* point(poste, {
      invite: `${x.sorte === 'pointe' ? 'Longueur' : 'Hauteur'} du jarret — nouvelle position, ou distance`,
      base: x.p,
      axes: [{ dir: x.dir, nom: x.sorte === 'pointe' ? 'la traverse' : 'la hauteur', axe: null }],
      apercu: (v) => ({ traits: [[h.root, x.sorte === 'pointe' ? add(h.root, scale(x.dir, mesure(v.p))) : v.p]], texte: `${Math.round(mesure(v.p))} mm` }),
    });
    if (b.type !== 'point') return;
    const v = Math.round(mesure(b.p) * 10) / 10;
    if (v < 20) return poste.dire('Jarret : il ne resterait rien à souder.');
    poste.executer(x.sorte === 'pointe' ? 'Changer la longueur d’un jarret' : 'Changer la hauteur d’un jarret', (p, n) =>
      changer(p, n, [x.piece], x.sorte === 'pointe' ? { longueur: v } : { hauteur: v }),
    );
    return;
  }

  const pl = lx.toles.get(x.piece);
  if (!pl) return;
  const { sorte, rang } = x;
  const b = yield* point(poste, {
    invite: sorte === 'sommet' ? 'Angle de la tôle — nouvelle position, ou distance' : 'Bord de la tôle — nouvelle position, ou distance',
    base: x.p,
    plan: planDeLaTole(pl, x.p),
    axes: axesDuPlan(planDeLaTole(pl, x.p)),
    apercu: (v) => ({ contours: [sommetsDe(pl, contourTire(pl, sorte, rang, sub(v.p, x.p)))] }),
  });
  if (b.type === 'point') poste.executer('Redessiner une tôle', (p, n) => ou(poste, 'Tôle', redessiner(p, n, pl.id, contourTire(pl, sorte, rang, sub(b.p, x.p)))));
}

const planDeLaTole = (pl: Plate, o: Vec3): PlanDeTravail => planDeFace(o, plateFrame(pl).n, plateFrame(pl).u);
const axesDuPlan = (p: PlanDeTravail) => [
  { dir: p.u, nom: 'un bord', axe: null },
  { dir: p.v, nom: 'l’autre bord', axe: null },
];

function* tirerLesBouts(poste: Poste, prises: readonly Poignee[]): Commande {
  const m = poste.modele();
  const bouts = prises.flatMap((x) => (x.sorte === 'bout' ? [{ piece: x.piece, bout: x.bout }] : []));
  const barres = bouts.flatMap((x) => m.members.filter((b) => b.id === x.piece).map((b) => ({ b, bout: x.bout })));
  const de = prises.length > 1 ? traceDe(prises[0] as Poignee) : (prises[0] as Poignee).p;
  const seule = barres.length === 1 ? barres[0]?.b : undefined;
  const b = yield* point(poste, {
    invite: `Étirer ${barres.length > 1 ? `${barres.length} barres` : 'la barre'} — nouvelle position du bout, ou distance`,
    base: de,
    // Dans l'axe d'abord : c'est ainsi qu'une barre s'allonge.
    axes: seule ? [...axesDe(m, [seule.id])] : [],
    apercu: (v): Apercu => ({ barres: barres.map((x) => barreEtiree(x.b, [x.bout], sub(v.p, de))) }),
  });
  if (b.type === 'point') poste.executer(`Étirer ${barres.length > 1 ? `${barres.length} barres` : '1 barre'}`, (p, n) => etirer(p, n, { pieces: [], bouts }, sub(b.p, de)));
}

function* tirerLaPiece(poste: Poste, x: Poignee): Commande {
  const cadre = tenueDuCadre(poste, { pieces: [x.piece] });
  let copie = false;
  let seules = false;
  for (;;) {
    const enCopie: boolean = copie;
    // Copié, un montant n'est qu'une barre de plus.
    const nue: boolean = seules || enCopie;
    const b: Point | Choisie | Fin = yield* point(poste, {
      invite: `${enCopie ? 'Copier' : `Déplacer${cadre.dit(nue)}`} — point de destination, ou distance`,
      base: x.p,
      axes: axesDe(poste.modele(), [x.piece]),
      options: [{ mot: 'C', libelle: enCopie ? 'déplacer l’original' : 'garder l’original' }, ...(enCopie ? [] : cadre.options(seules))],
      apercu: (v) => {
        const { pas, ...reste } = cadre.apercu(cadre.pas(x.p, v.p, v, nue), nue);
        return { pieces: [x.piece], mouvements: [translation(pas)], ...reste };
      },
    });
    if (b.type === 'fin') return;
    if (b.type === 'option') {
      if (b.mot === 'C') copie = !copie;
      else seules = !seules;
      continue;
    }
    const t = translation(cadre.pas(x.p, b.p, b.visee, nue));
    if (enCopie) {
      poste.executer('Copier 1 objet', (p, m) => copierTout(p, m, [x.piece], [t]));
      continue;
    }
    const avant = { p: poste.projet(), m: poste.modele() };
    const r = poste.executer('Déplacer 1 objet', (p, m) => deplacerTout(p, m, [x.piece], t, seules));
    // La pièce tirée a pu changer de nom ; le reste de la sélection n'a pas bougé.
    if (r) poste.choisir([...poste.selection().filter((id) => id !== x.piece), ...retrouver([x.piece], avant, { p: r, m: poste.modele() }, t)]);
    return;
  }
}

/** Un trou emmène ceux qui lui font face : c'est le boulon que l'on déplace. */
function* tirerLeTrou(poste: Poste, h: TrouSitue): Commande {
  let seul = false;
  const m = poste.modele();
  const b = [...boulonsDe(m).values()].find((x) => x.pieces.includes(h.piece) && trousDuBoulon(poste.projet(), m, x).some((t) => t.piece === h.piece && t.place === h.place));
  for (;;) {
    const isole: boolean = seul || !b;
    const porteuse = lexique(m).barres.get(h.piece);
    const plan = planDeFace(h.centre, h.axe, porteuse && memberFrame(porteuse).ax);
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: `${isole ? 'Trou' : 'Boulon et ses trous'} — nouvelle position, ou distance`,
      base: h.centre,
      plan,
      axes: axesDuPlan(plan),
      options: b ? [{ mot: 'S', libelle: isole ? 'avec les trous d’en face' : 'ce trou seul' }] : [],
      apercu: (v) => ({ cercles: [{ centre: add(h.centre, dansSonPlan(sub(v.p, h.centre), h.axe)), axe: h.axe, rayon: h.d / 2 }] }),
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      seul = !seul;
      continue;
    }
    const pas = dansSonPlan(sub(x.p, h.centre), h.axe);
    poste.executer(isole ? 'Déplacer 1 trou' : 'Déplacer 1 boulon', (p, n) => reprendreTrous(p, n, isole || !b ? [h] : trousDuBoulon(p, n, b), { pas }));
    return;
  }
}

const dansSonPlan = (d: Vec3, axe: Vec3): Vec3 => sub(d, scale(axe, dot(d, axe)));
