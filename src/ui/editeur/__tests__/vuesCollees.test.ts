import { describe, expect, it } from 'vitest';
import { buildBom } from '../../../core/bom/index';
import { buildProject } from '../../../core/build/buildProject';
import { runChecks } from '../../../core/checks/index';
import { LONGUEUR_DE_LA_BARRE as L, plancheAVues } from '../../../core/drawing/__tests__/plancheAVues';
import { buildSheets } from '../../../core/drawing/buildSheets';
import { longueurDe } from '../../../core/drawing/mesures2d';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { pt, type DrawEntity } from '../../../core/drawing/scene';
import { deserializeProject, serializeProject } from '../../../core/io/serialize';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { coteLue as cote, essai, feuille, type Essai } from './essai';

/**
 * UNE BARRE DESSINÉE INTERROMPUE, COPIÉE AILLEURS. ⚠ Ses deux bouts sont à seize centimètres
 * l'un de l'autre sur le papier, et à six mètres en vrai : la cote que l'on y pose part à la
 * scie. Copiés, ses traits ne disent plus ce qui manque entre eux ; la vue vient donc avec eux.
 *
 * Sur la planche d'essai, la barre va de (0 ; 120) à (160 ; 130), et saute 3 000 mm entre 70 et 76.
 */
const BARRE = [3, 4] as const;

const vues = (e: Essai) => e.planche().retouches?.vues ?? [];

/** La barre copiée d'une planche au 1:20, collée au même endroit sur une feuille blanche. */
function collee(echelle = 20, ...rangs: readonly number[]): Essai {
  const e = essai(plancheAVues());
  e.choisir(...(rangs.length > 0 ? rangs : BARRE));
  e.s.copierAuPressePapiers();
  e.s.ouvrir(feuille([], echelle, 'ailleurs'));
  e.tape('COLLER', 'M');
  return e;
}

describe('collée sur une autre planche', () => {
  it('elle fait toujours sa longueur, entre deux points quelconques', () => {
    const e = collee();
    expect(cote(e, 0, 120, 160, 120)).toBe(L);
    expect(cote(e, 0, 120, 50, 120)).toBe(1000);
    expect(cote(e, 76, 120, 160, 120)).toBe(1680);
    e.tape('DI', '#0,120', '#160,130');
    expect(e.journal()).toMatch(/ΔX 6\s080, ΔY 200/);
    // À côté d'elle, on trace à l'échelle de la feuille ; sur elle, une longueur traverse ce qu'elle saute.
    e.tape('L', '#0,120', `@${L},0`, '');
    expect(e.dernier()).toMatchObject({ a: { x: 0, y: 120 }, b: { x: 160, y: 120 } });
  });

  it('le reste de la feuille n’est pas à elle : on y trace à l’échelle de la feuille', () => {
    const e = collee(50);
    // Au-dessus de ce qu'elle saute, mais loin d'elle.
    e.tape('L', '#0,250', '@3000,0', '');
    expect(e.dernier()).toMatchObject({ a: { x: 0, y: 250 }, b: { x: 60, y: 250 } });
    expect(cote(e, 20, 250, 60, 250)).toBe(2000);
    // Ni celui d'une planche du dossier : la vue la plus proche y compte toujours.
    const f = essai(plancheAVues());
    f.choisir(...BARRE);
    f.tape('CO', '#0,120', '#200,260', '');
    expect(cote(f, 110, 50, 170, 50)).toBe(600);
  });

  it('ses propres cotes, dessinées autour d’elle, se mesurent comme sur sa planche', () => {
    const s = plancheAVues();
    // Une ligne d'attache à chaque bout, et la ligne de cote entre les deux, dix millimètres au-dessus.
    for (const [a, b] of [[pt(0, 131), pt(0, 142)], [pt(160, 131), pt(160, 142)], [pt(0, 140), pt(160, 140)]] as const) s.scene.ligne(a, b, 'cotation');
    const e = essai(s);
    e.choisir(...BARRE, 5, 6, 7);
    e.s.copierAuPressePapiers();
    e.s.ouvrir(feuille([], 20, 'ailleurs'));
    e.tape('COLLER', '#50,50');
    // Prise au bout des lignes d'attache, hors de la barre ; mais entre elle et sa ligne de cote, le papier est à la feuille.
    expect(cote(e, 50, 72, 210, 72)).toBe(L);
    expect(cote(e, 60, 66, 200, 66)).toBe(2800);
    expect(cote(e, 50, 150, 210, 150)).toBe(3200);
  });

  it('à une autre échelle aussi, et quand la feuille en change', () => {
    const e = collee(50);
    // Tenue par son coin bas gauche, (0 ; 120) : au 1:50, elle finit à 64 mm.
    expect(cote(e, 0, 120, 64, 120)).toBe(L);
    const seule = e.planche().objets.map((x) => x.source);
    expect(seule.every((x) => !('echelle' in x) || x.echelle === undefined)).toBe(true);

    // À la même taille sur le papier, elle garde son 1:20, sur une feuille au 1:50.
    e.tape('COLLER', 'P', '#0,200');
    expect(cote(e, 0, 200, 160, 200)).toBe(L);
    expect(cote(e, 0, 120, 64, 120)).toBe(L);
  });

  it('menée, tournée, retournée, agrandie, elle se mesure encore', () => {
    const e = collee();
    const toute = (): void => e.choisir(0, 1);
    toute();
    e.tape('D', '#0,0', '#30,-60');
    expect(cote(e, 30, 60, 190, 60)).toBe(L);
    toute();
    e.tape('RO', '#30,60', '90');
    expect(cote(e, 30, 60, 30, 220)).toBe(L);
    toute();
    e.tape('EC', '#30,60', '0.5');
    expect(cote(e, 30, 60, 30, 140)).toBe(L);
    toute();
    e.tape('MI', '#100,0', '#100,50', 'O');
    expect(cote(e, 170, 60, 170, 140)).toBe(L);
  });

  it('copiée de nouveau, d’ici vers une autre, elle l’emporte encore', () => {
    const e = collee(50);
    e.choisir(0, 1);
    e.tape('RO', '#0,120', '30');
    e.choisir(0, 1);
    e.s.copierAuPressePapiers();
    e.s.ouvrir(feuille([], 10, 'encore'));
    e.tape('COLLER', '#50,50');
    const contour = e.dessin().find((x) => x.kind === 'polyligne') as Extract<DrawEntity, { kind: 'polyligne' }>;
    const [a, b] = contour.points as [{ x: number; y: number }, { x: number; y: number }];
    expect(cote(e, a.x, a.y, b.x, b.y)).toBe(L);
  });
});

describe('copiée sur sa planche', () => {
  const [bas, haut] = [260, 270];

  it('d’un point à un autre, en miroir, en réseau', () => {
    const e = essai(plancheAVues());
    e.choisir(...BARRE);
    e.tape('CO', '#0,120', `#200,${bas}`, '#200,20', '');
    expect(cote(e, 200, bas, 360, bas)).toBe(L);
    expect(cote(e, 200, 20, 360, 20)).toBe(L);
    // L'originale n'a pas bougé.
    expect(cote(e, 0, 120, 160, 120)).toBe(L);
    expect(vues(e)).toHaveLength(2);

    e.choisir(...BARRE);
    e.tape('MI', '#0,190', '#10,190', 'N');
    expect(cote(e, 0, bas, 160, bas)).toBe(L);
    expect(cote(e, 0, bas, 50, haut)).toBeCloseTo(Math.hypot(1000, 200), 0);

    e.choisir(...BARRE);
    e.tape('RE', 'L', '@0,1000', '3');
    expect(cote(e, 0, 170, 160, 170)).toBe(L);
    expect(cote(e, 0, 220, 160, 220)).toBe(L);
    expect(vues(e)).toHaveLength(5);
  });
});

describe('ce qui en reste', () => {
  it('rien, si l’on n’a pris qu’un bout ; et rien d’une vue qui ne saute rien', () => {
    expect(vues(collee(20, 0))).toEqual([]);
    expect(vues(collee(20, 1, 2))).toEqual([]);
    expect(vues(collee(20, 4))).toEqual([]);
  });

  it('s’en va avec le dernier de ses traits, et revient avec Ctrl+Z', () => {
    const e = collee();
    expect(vues(e)).toHaveLength(1);
    expect(e.dessin().map((x) => 'vue' in x && x.vue)).toEqual([vues(e)[0]?.id, vues(e)[0]?.id]);
    e.choisir(1);
    e.tape('E');
    expect(cote(e, 0, 120, 160, 120)).toBe(L);
    e.choisir(0);
    e.tape('E');
    expect(e.planche().retouches?.vues).toBeUndefined();
    e.s.annuler();
    expect(cote(e, 0, 120, 160, 120)).toBe(L);
    e.s.repartirDeZero();
    expect(e.planche().retouches?.vues).toBeUndefined();
  });

  it('se retrouve dans le fichier', () => {
    const e = collee(50);
    const r = e.planche().retouches;
    const relu = deserializeProject(serializeProject({ ...DEFAULT_PROJECT, retouches: r ? [r] : [] })).project.retouches;
    expect(relu).toEqual([r]);
  });
});

describe('sur les vrais plans d’une traverse', () => {
  const p = DEFAULT_PROJECT;
  const model = buildProject(p);
  const dossier = buildSheets(model, p, buildBom(p, model), runChecks(p, model));
  const interrompues = dossier.filter((s) => s.scene.vues.some((v) => v.sauts));

  it('tout ce que l’on copie garde sa longueur en vrai, cotes et axes compris', () => {
    expect(interrompues.length).toBeGreaterThan(20);
    for (const s of interrompues.filter((_, i) => i % 5 === 0)) {
      const e = essai(s);
      const { regle, objets } = e.planche();
      for (const echelle of [s.echelle, 100]) {
        // ⚠ À une autre échelle, les détails qui ont la leur gardent leur taille : la barre, plus petite, passerait dessous.
        const copies = objets.filter((x) => x.source.layer !== 'cadre' && x.source.layer !== 'cartouche' && (echelle === s.echelle || regle.de(x.source) === s.echelle));
        const sources = copies.map((x) => x.source);
        e.s.ouvrir(s);
        e.s.choisir(copies.map((x) => x.cle));
        e.s.copierAuPressePapiers();
        e.s.ouvrir(feuille([], echelle, `blanche-${echelle}`));
        e.tape('COLLER', 'M');
        const la = e.planche().regle;
        const poses = e.dessin();
        expect(poses, s.id).toHaveLength(sources.length);
        const faux = sources.flatMap((x, i) => {
          const [avant, apres] = [longueurDe(regle.enVrai(x as DrawEntity)), longueurDe(la.enVrai(poses[i] as EntiteDessin as DrawEntity))];
          return avant !== null && Math.abs((apres as number) - avant) > 0.01 + 1e-6 * avant ? [`${x.kind} ${x.layer} : ${avant} → ${apres}`] : [];
        });
        expect(faux, `${s.id} au 1:${echelle}`).toEqual([]);
      }
    }
  }, 30_000);
});

