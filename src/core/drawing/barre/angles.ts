import { EQUERRE } from '../../geometry/coupe';
import { inclinaisonDeCoupe, type Member } from '../../geometry/member';
import { decimal } from '../../math/nombre';
import { rad2deg } from '../../math/tolerance';
import { chevauche, segmentCoupeBoite, textesDeLaScene, traitsDeLaScene, arcEnPoints, Voisinage, type Boite, type Segment } from '../encombrement';
import { largeurTexte } from '../metriques';
import { pt, type Bbox, type DrawScene, type Pt } from '../scene';
import type { Face, Vue } from './vue';

/**
 * ANGLES DE COUPE — à chaque about, l'angle que fait la coupe avec l'axe de la
 * pièce dans la vue qui le montre : 90° d'équerre. C'est le réglage de la scie.
 *
 * ⚠ Toujours l'angle AIGU, et l'arc sur lui. Il s'ouvrait du côté du métal, même
 * là où l'angle est obtus : 95,7° dessinés sous un « 84,3° », et la scie se règle
 * de l'autre côté. Des deux angles aigus, opposés par le sommet, on prend celui
 * où le nombre tombe dans un blanc.
 */

const HAUTEUR = 2.2;
/** Rayons d'arc essayés (mm papier), du plus serré au plus large. */
const RAYONS = [9, 12, 15, 19, 24];
/** Où le nombre s'écrit le long de l'arc : en son milieu, ou plus près d'un côté. */
const LE_LONG_DE_LARC = [0.5, 0.72, 0.28];

/** Inclinaison de la coupe telle que la montre une face (rad) : de combien l'abscisse avance quand on monte sur le papier. */
export function inclinaisonVue(m: Member, bout: 'start' | 'end', face: Face): number {
  const i = inclinaisonDeCoupe(m, bout);
  return face === 'v' ? i.ame : face === 'o' ? i.semelles : -i.semelles;
}

/** La coupe est-elle biaise dans le plan des semelles ? L'élévation la montre alors d'équerre. */
export function biaiseDansLesSemelles(m: Member): boolean {
  return (['start', 'end'] as const).some((b) => Math.abs(inclinaisonDeCoupe(m, b).semelles) > EQUERRE);
}

/**
 * Cote les coupes biaises d'une vue, là où l'axe les rencontre. À appeler une fois
 * la vue et ses cotes tracées : le nombre s'écrit là où il reste de la place.
 */
export function coterBiais(s: DrawScene, m: Member, v: Vue, echelle: number, fenetre: Bbox): void {
  for (const bout of ['start', 'end'] as const) {
    const i = inclinaisonVue(m, bout, v.face);
    if (Math.abs(i) > EQUERRE) coterAngle(s, v.bouts[bout].axe, bout, i, { bas: v.tMin / echelle, haut: v.tMax / echelle }, fenetre);
  }
}

/**
 * « 90° » à chaque about scié d'équerre, au-dessus du bord haut de l'élévation et
 * hors de l'about : les cotes courent dessous et à gauche.
 *
 * ⚠ Pour le débit seulement : à l'assemblage la barre arrive sciée, et ce qui se
 * soude au bout occupe la place.
 */
export function noterEquerres(s: DrawScene, m: Member, v: Vue, echelle: number): void {
  for (const [bout, dehors] of [['start', -1], ['end', 1]] as const) {
    const i = inclinaisonDeCoupe(m, bout);
    if (Math.abs(i.ame) > EQUERRE || Math.abs(i.semelles) > EQUERRE) continue;
    const c = v.bouts[bout].axe;
    s.texte(pt(c.x + dehors * 2, c.y + v.tMax / echelle + 1.2), '90°', { hauteur: HAUTEUR, ancrage: dehors < 0 ? 'droite' : 'gauche' });
  }
}

interface Essai {
  readonly rayon: number;
  /** Arc, dans le sens direct (rad). */
  readonly a0: number;
  readonly a1: number;
  readonly centre: Pt;
  readonly cout: number;
}

function coterAngle(
  s: DrawScene,
  sommet: Pt,
  bout: 'start' | 'end',
  inclinaison: number,
  bords: { readonly bas: number; readonly haut: number },
  fenetre: Bbox,
): void {
  const texte = `${decimal(90 - rad2deg(Math.abs(inclinaison)), 1)}°`;
  const [demiL, demiH] = [largeurTexte(texte, HAUTEUR, false) / 2, HAUTEUR / 2];
  // La trace de la coupe, vers le haut, et les deux angles aigus qu'elle fait avec l'axe.
  const trace = Math.PI / 2 - inclinaison;
  const secteurs: [number, number][] =
    trace < Math.PI / 2
      ? [[0, trace], [Math.PI, Math.PI + trace]]
      : [[trace, Math.PI], [Math.PI + trace, 2 * Math.PI]];
  const metal = bout === 'start' ? 1 : -1;

  const textes = textesDeLaScene(s);
  const traits = new Voisinage(traitsDeLaScene(s));
  const essais: Essai[] = [];
  for (const [a0, a1] of secteurs) {
    for (const [rang, rayon] of RAYONS.entries()) {
      const arc = arcEnPoints(sommet, rayon, a0, a1);
      const traces = [...arc.slice(1).map((q, i) => [arc[i] as Pt, q] as const), ...rappels(sommet, { rayon, a0, a1 }, trace, metal, bords)];
      const surUnTexte = textes.filter((t) => traces.some(([p, q]) => segmentCoupeBoite(p, q, t))).length;
      for (const [ecart, part] of LE_LONG_DE_LARC.entries()) {
        const a = a0 + part * (a1 - a0);
        const [c, si] = [Math.cos(a), Math.sin(a)];
        const d = rayon + 1 + Math.abs(c) * demiL + Math.abs(si) * demiH;
        const centre = pt(sommet.x + d * c, sommet.y + d * si);
        const boite: Boite = { x0: centre.x - demiL, y0: centre.y - demiH, x1: centre.x + demiL, y1: centre.y + demiH };
        const dehors = boite.x0 < fenetre.min.x || boite.x1 > fenetre.max.x || boite.y0 < fenetre.min.y || boite.y1 > fenetre.max.y;
        const large: Boite = { x0: boite.x0 - 0.5, y0: boite.y0 - 0.5, x1: boite.x1 + 0.5, y1: boite.y1 + 0.5 };
        const croises = traits.dans(large).filter(([p, q]) => segmentCoupeBoite(p, q, large)).length;
        essais.push({
          rayon,
          a0,
          a1,
          centre,
          cout:
            (dehors || textes.some((t) => chevauche(boite, t, 0.6)) ? 1000 : 0) +
            14 * croises +
            40 * surUnTexte +
            rang +
            ecart +
            (c * metal > 0 ? 0 : 2),
        });
      }
    }
  }
  const e = essais.reduce((a, b) => (b.cout < a.cout ? b : a));
  s.arc(sommet, e.rayon, e.a0, e.a1, 'cotation');
  s.texte(e.centre, texte, { hauteur: HAUTEUR, ancrage: 'centre', ligneDeBase: 'milieu' });
  for (const [p, q] of rappels(sommet, e, trace, metal, bords)) s.ligne(p, q, 'cotation');
}

/** Les deux côtés de l'angle, prolongés d'un trait fin jusqu'à l'arc là où la pièce s'arrête avant lui. */
function rappels(sommet: Pt, e: Pick<Essai, 'rayon' | 'a0' | 'a1'>, trace: number, metal: 1 | -1, bords: { readonly bas: number; readonly haut: number }): Segment[] {
  const enHaut = Math.sin((e.a0 + e.a1) / 2) > 0;
  const sens = enHaut ? 1 : -1;
  const bord = (enHaut ? bords.haut : -bords.bas) / Math.max(0.1, Math.sin(trace));
  const vers = (l: number): Pt => pt(sommet.x + sens * l * Math.cos(trace), sommet.y + sens * l * Math.sin(trace));
  const coteAxe = Math.cos((e.a0 + e.a1) / 2) > 0 ? 1 : -1;
  return [
    ...(e.rayon > bord ? [[vers(bord + 1), vers(e.rayon + 1)] as const] : []),
    ...(coteAxe !== metal ? [[pt(sommet.x + coteAxe * 1.5, sommet.y), pt(sommet.x + coteAxe * (e.rayon + 1), sommet.y)] as const] : []),
  ];
}
