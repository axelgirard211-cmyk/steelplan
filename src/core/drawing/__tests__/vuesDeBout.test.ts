import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { contourJarret } from '../../geometry/jarret';
import { memberFrame } from '../../geometry/member';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { dansLaBarre } from '../barre/vue';
import { seCroisent } from '../encombrement';
import { dansLePolygone, distanceAuSegment, emprise } from '../geometrie2d';
import { DrawScene, pt, type DrawEntity, type Pt } from '../scene';
import { caseDeCoupe, dessinerCoupe, planDeVues, type Coupe } from '../sheets/coupes';
import { elementsAFabriquer, type ElementFabrication } from '../sheets/element';
import { sheetFabrication } from '../sheets/fabrication';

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
function fleches(b: Pick<Bout, 'entites'>): [Pt, Pt][] {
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

  /*
   * ⚠ La flèche d'une équerre posée à plat visait son coin opposé au symbole, celle d'un
   * raidisseur sa semelle du bas : le trait barrait toute la pièce, sa cote et son axe,
   * et croisait celui de la bulle.
   */
  it('n’ont pas de flèche qui traverse la pièce qu’elle désigne, ni le trait de sa bulle', () => {
    let flechesLues = 0;
    for (const t of TEMPLATES) {
      for (const e of elementsAFabriquer(buildProject(t.build()))) {
        for (const c of planDeVues(e).coupes) {
          const s = new DrawScene();
          dessinerCoupe(s, e, c, { min: pt(0, 0), max: pt(84, 80) });
          const contours = s.entities.flatMap((x) => (x.kind === 'polyligne' && x.layer === 'contour' && x.fermee ? [x.points] : []));
          const piece = contours.at(-1) as readonly Pt[];
          const ames = e.soudures.filter((w) => w.lieu === 'ame').map((w) => `a${w.throat}`);
          const bulle = s.entities.flatMap((x) => (x.kind === 'ligne' && x.layer === 'reperage' ? [x] : []))[0] as { a: Pt; b: Pt };
          for (const [i, [p, q]] of fleches({ entites: s.entities }).entries()) {
            const gorge = s.entities.flatMap((x) => (x.kind === 'texte' && Math.abs(x.at.y - q.y - 0.6) < 1e-9 && x.at.x > q.x ? [x.texte] : []))[0] as string;
            expect(seCroisent(p, q, bulle.a, bulle.b), `${t.id} ${e.repere}, ${c.repere}, flèche ${i + 1} (${gorge}) et bulle`).toBe(false);
            if (ames.includes(gorge)) continue;
            flechesLues += 1;
            const milieu = [0.3, 0.5, 0.7].map((k) => pt(p.x + k * (q.x - p.x), p.y + k * (q.y - p.y)));
            expect(milieu.some((x) => dansLePolygone(x, piece)), `${t.id} ${e.repere}, ${c.repere}, flèche ${i + 1} (${gorge})`).toBe(false);
          }
        }
      }
    }
    expect(flechesLues).toBeGreaterThan(50);
  });

  it('mènent la flèche d’un cordon de pourtour jusqu’au profil sans passer sur un trou ni sur la bulle', () => {
    let pourtours = 0;
    for (const t of TEMPLATES) {
      for (const e of elementsAFabriquer(buildProject(t.build()))) {
        const plan = planDeVues(e);
        for (const c of [plan.gauche, plan.droite]) {
          if (c?.objet.kind !== 'tole' || !e.soudures.some((w) => w.pourtour && c.objet.kind === 'tole' && w.between[1] === c.objet.pl.id)) continue;
          pourtours += 1;
          for (const hauteur of [66, 90]) {
            const s = new DrawScene();
            dessinerCoupe(s, e, c, { min: pt(0, 0), max: pt(84, hauteur) });
            const [p, q] = fleches({ entites: s.entities })[0] as [Pt, Pt];
            const cercles = s.entities.flatMap((x) => (x.kind === 'cercle' && x.layer !== 'cotation' ? [x] : []));
            for (const k of cercles) expect(distanceAuSegment(k.c, p, q) - k.r, `${t.id} ${e.repere}, ${c.repere}, case de ${hauteur}`).toBeGreaterThan(k.layer === 'reperage' ? 1 : 0.2);
            // Le texte de la gorge et son triangle, au-dessus de la bulle.
            const bulle = cercles.find((k) => k.layer === 'reperage') as { c: Pt; r: number };
            expect(q.y - bulle.c.y - bulle.r, `${t.id} ${e.repere}, ${c.repere} : symbole sur la bulle`).toBeGreaterThan(1);
          }
        }
      }
    }
    expect(pourtours).toBeGreaterThan(20);
  });

  /*
   * ⚠ Le bas de planche avait une hauteur fixe : une platine d'un mètre sortait au 1:50,
   * deux centimètres de papier pour quatorze boulons, sous cinq centimètres de blanc.
   */
  const sousPoteaux = (columnProfile: string): ProjectParams => ({ ...DEFAULT_PROJECT, frame: { ...DEFAULT_PROJECT.frame, columnProfile } });
  const PROJETS: [string, ProjectParams][] = [...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]), ...['HEA 300', 'HEB 300', 'HEA 340'].map((x): [string, ProjectParams] => [x, sousPoteaux(x)])];
  const PLANCHES = PROJETS.flatMap(([id, p]) =>
    elementsAFabriquer(buildProject(p)).map((e) => {
      const { scene } = sheetFabrication(e, { page: 1, total: 1, meta: p.meta, finition: p.finition });
      return { nom: `${id} ${e.repere}`, entites: scene.entities };
    }),
  );
  const echelles = (nom: string): string[] =>
    (PLANCHES.find((x) => x.nom === nom)?.entites ?? []).flatMap((e) => (e.kind === 'texte' ? [/^(?:VUE|COUPE) [A-Z](?:-[A-Z])? — .* — (1:\d+)$/.exec(e.texte)?.[1] ?? []].flat() : []));

  it('se dessinent au 1:10 dès que la feuille en laisse la place', () => {
    expect(echelles('batiment-industriel TR1A')).toEqual(['1:20', '1:10']);
    // Sa traverse symétrique montre les mêmes platines aux mêmes échelles.
    expect(echelles('batiment-industriel TR1B')).toEqual(['1:10', '1:20']);
    expect(echelles('hangar-agricole TR1A')).toEqual(['1:10', '1:10']);
    // La case prend la hauteur qu'il faut au 1:10, pas davantage.
    expect(echelles('vierge PO1A')).toEqual(['1:10', '1:10', '1:10']);
    // Quatre cases de front : la platine de pied, plus large, prend sur ses voisines au lieu de tomber au 1:50.
    expect(echelles('batiment-industriel PO1C')).toEqual(['1:20', '1:20', '1:20', '1:20']);
    // La vue de tête nomme deux pièces, le plat et l'échantignolle : son titre prend la place d'une coupe au 1:10.
    expect(echelles('vierge PO1C')).toEqual(['1:20', '1:20', '1:20', '1:10']);
  });

  /*
   * ⚠ Entre les larges semelles d'un HEA, le gousset de palée ne se voit plus d'en haut : une
   * coupe de plus. Leurs cinq titres ne tenaient pas de front, et réduire les dessins n'y
   * changeait rien : tout tombait au 1:100, platine de pied comprise.
   */
  it('ne se dessinent jamais sous le 1:20 : cinq vues prennent toute la largeur de la feuille', () => {
    for (const { nom } of PLANCHES) for (const x of echelles(nom)) expect(Number(x.slice(2)), `${nom} : ${x}`).toBeLessThanOrEqual(20);
    expect(echelles('HEA 300 PO1C')).toHaveLength(5);
  });

  it('laissent sa place à la vue 3D de l’élément', () => {
    const vues3D = (nom: string): DrawEntity[] => (PLANCHES.find((x) => x.nom === nom)?.entites ?? []).filter((e) => e.kind === 'texte' && e.texte.startsWith('VUE 3D'));
    for (const nom of ['vierge PO1C', 'HEA 300 PO1C', 'HEB 300 PO1C', 'HEA 340 PO1C']) expect(vues3D(nom), nom).toHaveLength(1);
  });

  /*
   * ⚠ Ce qui est posé sur la tête d'un poteau est au-delà de sa coupe : la « coupe » de
   * l'échantignolle montrait, tranché et hachuré, un poteau qui n'y est plus, et son trait
   * tombait sur la flèche de la vue de bout. Elle se voit d'en haut, posée sur son plat.
   */
  it('montrent sur le plat de tête l’échantignolle qui y est soudée, sans la couper', () => {
    let tetes = 0;
    for (const [id, p] of PROJETS) {
      for (const e of elementsAFabriquer(buildProject(p))) {
        const plat = e.toles.find((pl) => pl.kind === 'plat-tete');
        const attaches = e.pieces.filter((x) => x.role === 'attache');
        if (!plat || attaches.length === 0) continue;
        tetes += 1;
        const nom = `${id} ${e.repere}`;
        const plan = planDeVues(e);
        expect(plan.coupes.map((c) => c.repere), nom).not.toContain(attaches[0]!.mark);
        const vue = plan.droite!;
        expect([vue.repere, vue.posees.map((x) => x.id)], nom).toEqual([plat.mark, attaches.map((x) => x.id)]);

        const s = new DrawScene();
        const { largeur, hauteur } = caseDeCoupe(e, vue, 10);
        const echelle = dessinerCoupe(s, e, vue, { min: pt(0, 0), max: pt(largeur, hauteur) });
        expect(echelle, nom).toBe(10);
        const textes = s.entities.flatMap((x) => (x.kind === 'texte' ? [x.texte] : []));
        expect(textes.some((t) => t.includes(`${plat.mark}, ${attaches[0]!.mark} — 1:10`)), nom).toBe(true);
        // Le plat, puis ce qui est dessus.
        const contours = s.entities.flatMap((x) => (x.kind === 'polyligne' && x.layer === 'contour' && x.fermee ? [x.points] : []));
        expect(contours.length, nom).toBe(1 + attaches.length);
        const [duPlat, ...poses] = contours.map((c) => emprise([{ kind: 'polyligne', points: c, fermee: true, layer: 'contour' }]));
        for (const c of poses) {
          expect((c.max.x - c.min.x) * echelle, nom).toBeCloseTo(p.connections.purlinCleat.length, 3);
          expect(Math.min(c.min.x - duPlat!.min.x, duPlat!.max.x - c.max.x), `${nom} : déborde du plat`).toBeGreaterThan(-0.01);
        }
        // Sa cote en travers et son cordon, désigné au bout de sa ligne.
        expect(textes, nom).toContain(String(p.connections.purlinCleat.length / 2));
        expect(textes, nom).toContain(`2 × ${p.connections.purlinCleat.length}`);
        const traits = fleches({ entites: s.entities });
        expect(traits.some(([q]) => poses.some((c) => Math.abs(q.x - c.max.x) < 0.01 && q.y > c.min.y - 0.01 && q.y < c.max.y + 0.01)), `${nom} : flèche`).toBe(true);
        // Une bulle par repère : à côté du dessin, l'une sous l'autre, et leurs traits sans croiser une flèche.
        const bulles = s.entities.flatMap((x) => (x.kind === 'cercle' && x.layer === 'reperage' ? [x] : []));
        expect(bulles.length, nom).toBe(1 + new Set(attaches.map((x) => x.mark)).size);
        for (const [i, b] of bulles.entries()) {
          expect(b.c.x - b.r, `${nom} : bulle sur le plat`).toBeGreaterThan(duPlat!.max.x + 0.5);
          expect(b.c.y - b.r, `${nom} : bulle hors de la case`).toBeGreaterThan(0);
          for (const c of bulles.slice(0, i)) expect(Math.hypot(b.c.x - c.c.x, b.c.y - c.c.y), nom).toBeGreaterThan(b.r + c.r + 0.5);
        }
        const reperages = s.entities.flatMap((x) => (x.kind === 'ligne' && x.layer === 'reperage' ? [x] : []));
        for (const [i, r] of reperages.entries()) {
          for (const [q, c] of traits) expect(seCroisent(q, c, r.a, r.b), `${nom} : trait de bulle sur une flèche`).toBe(false);
          for (const autre of reperages.slice(0, i)) expect(seCroisent(autre.a, autre.b, r.a, r.b), `${nom} : traits de bulles croisés`).toBe(false);
          for (const b of bulles.filter((x) => Math.min(Math.hypot(r.a.x - x.c.x, r.a.y - x.c.y), Math.hypot(r.b.x - x.c.x, r.b.y - x.c.y)) > x.r + 0.01)) {
            expect(distanceAuSegment(b.c, r.a, r.b), `${nom} : trait sur une autre bulle`).toBeGreaterThan(b.r);
          }
        }
      }
    }
    expect(tetes).toBeGreaterThan(20);
  });

  it('gardent leur titre dans leur case, même quand une coupe vaut pour plusieurs repères', () => {
    const bout = BOUTS[0] as Bout;
    const c: Coupe = { ...bout.c, mode: 'coupe', idem: ['GC7', 'GC10', 'GC12', 'GC14', 'GC16'] };
    const { largeur, hauteur } = caseDeCoupe(bout.e, c, 20);
    const s = new DrawScene();
    expect(dessinerCoupe(s, bout.e, c, { min: pt(0, 0), max: pt(largeur, hauteur) })).toBe(20);
    const b = emprise(s.entities.filter((e) => e.kind === 'texte' && e.texte.startsWith('COUPE')));
    expect([b.min.x >= 0, b.max.x <= largeur]).toEqual([true, true]);
  });

  it('s’arrêtent sous les vues de l’élément', () => {
    let vues = 0;
    for (const { nom, entites } of PLANCHES) {
      const titre = entites.find((e) => e.kind === 'texte' && e.texte.startsWith('VUES DE BOUT ET COUPES'));
      if (titre?.kind !== 'texte') continue;
      vues += 1;
      const filets = entites.flatMap((e) => (e.kind === 'ligne' && e.layer === 'cotation' && e.a.y === e.b.y && e.a.x === titre.at.x && e.a.y > titre.at.y ? [e] : []));
      const filet = filets.sort((a, b) => a.a.y - b.a.y)[0];
      if (!filet) throw new Error(`${nom} : pas de filet au-dessus des vues de bout`);
      for (const e of entites) {
        const b = emprise([e]);
        if (e === filet || b.min.x < filet.a.x - 1 || b.max.x > filet.b.x + 1) continue;
        expect(b.min.y > filet.a.y || b.max.y < filet.a.y, `${nom} : ${e.kind} à cheval sur le filet`).toBe(true);
      }
    }
    expect(vues).toBeGreaterThan(40);
  });
});
