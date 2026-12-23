import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { contourJarret } from '../../geometry/jarret';
import { memberFrame } from '../../geometry/member';
import { TEMPLATES } from '../../model/templates';
import { dansLaBarre } from '../barre/vue';
import { distanceAuSegment } from '../geometrie2d';
import { DrawScene, pt, type DrawEntity, type Pt } from '../scene';
import { dessinerCoupe, planDeVues, type Coupe } from '../sheets/coupes';
import { elementsAFabriquer, type ElementFabrication } from '../sheets/element';

/**
 * VUES DE BOUT — ce que le soudeur dépose autour d'une platine d'about.
 *
 * ⚠ Au genou, la vue montrait la traverse derrière sa platine, mais pas le jarret, et
 * donnait à l'âme de la traverse la longueur du cordon de l'âme du jarret. Ses flèches
 * visaient le coin de la platine, où rien ne se soude.
 */

interface Bout {
  readonly nom: string;
  readonly e: ElementFabrication;
  readonly c: Coupe;
  readonly entites: readonly DrawEntity[];
  readonly echelle: number;
}

const BOUTS: Bout[] = TEMPLATES.flatMap((t) =>
  elementsAFabriquer(buildProject(t.build())).flatMap((e) => {
    const plan = planDeVues(e);
    return [plan.gauche, plan.droite].flatMap((c) => {
      if (c?.objet.kind !== 'tole' || c.objet.pl.kind !== 'platine-about') return [];
      const s = new DrawScene();
      const echelle = dessinerCoupe(s, e, c, { min: pt(0, 0), max: pt(88, 66) });
      return [{ nom: `${t.id}, ${e.repere}, vue ${c.lettre}`, e, c, entites: s.entities, echelle }];
    });
  }),
);

/** Les cordons déposés autour de la platine : sur la barre, et sur le jarret quand il y en a un. */
const cordons = (b: Bout): ElementFabrication['soudures'] => b.e.soudures.filter((w) => b.c.objet.kind === 'tole' && w.between[1] === b.c.objet.pl.id);

/** Les lignes de repère, de la pointe de la flèche au coude : elles arrivent à une ligne de référence (26 mm, horizontale). */
function fleches(b: Bout): [Pt, Pt][] {
  const lignes = b.entites.flatMap((e) => (e.kind === 'ligne' && e.layer === 'cotation' ? [e] : []));
  const references = lignes.filter((e) => Math.abs(e.a.y - e.b.y) < 1e-9 && Math.abs(Math.abs(e.a.x - e.b.x) - 26) < 1e-9);
  return references.flatMap((r) => lignes.filter((e) => e !== r && Math.hypot(e.b.x - r.a.x, e.b.y - r.a.y) < 1e-9).map((e): [Pt, Pt] => [e.a, e.b]));
}

const caches = (b: Bout): Pt[][] => b.entites.flatMap((e) => (e.kind === 'polyligne' && e.layer === 'cachee' ? [e.fermee ? [...e.points, e.points[0] as Pt] : [...e.points]] : []));

describe('vues de bout', () => {
  it('couvrent des genoux et des faîtages', () => {
    expect(BOUTS.length).toBeGreaterThan(20);
    expect(BOUTS.filter((b) => b.e.jarrets.length > 0).length).toBeGreaterThan(5);
  });

  it('montrent derrière la platine le jarret soudé contre elle, jusqu’à sa semelle', () => {
    for (const b of BOUTS) {
      const jarret = b.e.jarrets.find((h) => cordons(b).some((w) => w.between[0] === h.id));
      if (!jarret) continue;
      const f = memberFrame(b.e.membre);
      const bas = dansLaBarre(f, b.e.membre.start, contourJarret(jarret).bas).z;
      const haut = Math.max(...caches(b).flat().map((q) => q.y));
      const plusBas = Math.min(...caches(b).flat().map((q) => q.y));
      const profil = Math.max(...caches(b).map((l) => Math.max(...l.map((q) => q.y)) - Math.min(...l.map((q) => q.y))));
      expect(haut - plusBas, b.nom).toBeGreaterThan(profil + 1);
      // Du dessus de la traverse au dessous du jarret, à l'échelle.
      const h = Math.max(...caches(b).slice(0, 1).flat().map((q) => q.y)) - Math.min(...caches(b).slice(0, 1).flat().map((q) => q.y));
      expect((haut - plusBas) * b.echelle, b.nom).toBeCloseTo((h * b.echelle) / 2 - bas, 0);
    }
  });

  it('donnent chaque cordon à sa longueur, et le visent là où il se dépose', () => {
    for (const b of BOUTS) {
      const textes = b.entites.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));
      const attendus = new Map(cordons(b).map((w) => [`${w.between[0]} a${w.throat} ${Math.round(w.length)}`, w]));
      if ([...attendus.values()].some((w) => w.pourtour)) continue;
      for (const w of attendus.values()) {
        const n = [...attendus.values()].filter((x) => x.throat === w.throat && Math.round(x.length) === Math.round(w.length)).length;
        expect(textes.filter((t) => t === `2 × ${Math.round(w.length)}`).length, `${b.nom} : a${w.throat} ${w.note}`).toBe(n);
      }
      expect(fleches(b).length, b.nom).toBe(attendus.size);
      for (const [q] of fleches(b)) {
        const d = Math.min(...caches(b).flatMap((l) => l.slice(1).map((r, i) => distanceAuSegment(q, l[i] as Pt, r))));
        expect(d, `${b.nom} : flèche loin de tout cordon`).toBeLessThan(0.5);
      }
    }
  });

  it('passent leurs flèches à côté des trous, de l’axe et de la bulle, sans qu’elles se croisent', () => {
    for (const b of BOUTS) {
      const axe = b.entites.flatMap((e) => (e.kind === 'ligne' && e.layer === 'axe' && Math.abs(e.a.y - e.b.y) < 1e-9 ? [e] : []))[0] as { a: Pt; b: Pt };
      const boutDeLAxe = axe.a.x > axe.b.x ? axe.a : axe.b;
      const cercles = b.entites.flatMap((e) => (e.kind === 'cercle' && e.layer !== 'cotation' ? [e] : []));
      expect(cercles.filter((c) => c.layer === 'reperage').length, b.nom).toBe(1);
      const traits = fleches(b);
      for (const [i, [p, q]] of traits.entries()) {
        for (const c of cercles) expect(distanceAuSegment(c.c, p, q), `${b.nom} : flèche ${i + 1} sur ${c.layer === 'reperage' ? 'la bulle' : 'un trou'}`).toBeGreaterThan(c.r);
        // Sous le trait d'axe, ni la pointe ni la ligne de repère ne se liraient.
        const ecart = Math.min(distanceAuSegment(p, axe.a, axe.b), distanceAuSegment(boutDeLAxe, p, q));
        expect(ecart, `${b.nom} : flèche ${i + 1} sur l’axe`).toBeGreaterThan(0.5);
        // Rangées de haut en bas à chaque bout : deux droites ainsi ordonnées ne se croisent pas.
        const [p2, q2] = traits[i + 1] ?? [];
        if (p2 && q2) expect([p.y > p2.y, q.y > q2.y], b.nom).toEqual([true, true]);
      }
    }
  });
});
