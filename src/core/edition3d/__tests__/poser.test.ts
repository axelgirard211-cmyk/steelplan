import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { longueurAxe, plateFrame } from '../../build/connections/geom';
import { piece } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import { getProfile } from '../../catalog/index';
import { memberFrame } from '../../geometry/member';
import { polygonArea } from '../../geometry/section';
import { add, distance, dot, scale, sub, v3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { boutVisible } from '../barres';
import type { Retouche } from '../carnet';
import { copier } from '../copier';
import { effacer } from '../effacer';
import { translation } from '../mouvement';
import { deplacer } from '../mouvoir';
import { coiffer, platineUsuelle, raidir } from '../poser';
import { cordonProbable, souder } from '../souder';
import { tracerBarre, tracerTole } from '../tracer';

const M = buildProject(D);
const avec = (p: ProjectParams, r: Retouche): ProjectParams => ({ ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d });

/** Une barre seule dans le vide, et son projet. */
function barreSeule(profil = 'IPE 300'): { readonly p: ProjectParams; readonly id: string } {
  const r = tracerBarre(D, { profil, nuance: 'S275', start: v3(0, -4000, 1000), end: v3(4000, -4000, 1000) });
  if (!r) throw new Error('barre refusée');
  return { p: avec(D, r), id: r.crees[0] as string };
}

describe('raidir', () => {
  it('pose deux plats entre les semelles, un de chaque côté de l’âme, soudés', () => {
    const { p, id } = barreSeule();
    const b = piece(buildProject(p).members, id);
    const r = raidir(p, b, 1500, 10, 'S275');
    if (!r) throw new Error('refusé');
    const n = buildProject(avec(p, r));
    const toles = r.crees.map((x) => piece(n.plates, x));
    expect(toles).toHaveLength(2);
    const f = memberFrame(b);
    const pr = getProfile('IPE 300');
    if (pr.shape !== 'I') throw new Error('profil');
    for (const t of toles) {
      expect(dot(sub(t.origin, b.start), f.ax)).toBeCloseTo(1500, 3);
      expect(Math.abs(dot(plateFrame(t).n, f.ax))).toBeCloseTo(1, 6);
      // Il tient entre les semelles, et ne déborde pas de leur largeur.
      const z = t.outline.map((q) => q.z);
      expect(Math.max(...z) - Math.min(...z)).toBeLessThanOrEqual(pr.h - 2 * pr.tf);
      expect(polygonArea(t.outline)).toBeGreaterThan(0);
      // Sur les deux semelles, et sur l'âme.
      expect(n.welds.filter((w) => w.between[1] === t.id).map((w) => w.id).sort()).toEqual([`${t.id}-SA`, `${t.id}-SS`]);
    }
    const cotes = toles.map((t) => Math.sign(dot(sub(t.origin, b.start), f.ay)));
    expect(cotes.sort()).toEqual([-1, 1]);
    // Les deux sont la même pièce : un seul repère, deux exemplaires.
    expect(new Set(toles.map((t) => t.mark)).size).toBe(1);
  });

  it('refuse un tube, et un raidisseur hors de la barre', () => {
    const tube = barreSeule('CHS 60.3x3.2');
    expect(raidir(tube.p, piece(buildProject(tube.p).members, tube.id), 1000, 10, 'S275')).toBeNull();
    const { p, id } = barreSeule();
    const b = piece(buildProject(p).members, id);
    expect(raidir(p, b, 2, 10, 'S275')).toBeNull();
    expect(raidir(p, b, longueurAxe(b) + 5, 10, 'S275')).toBeNull();
  });
});

describe('coiffer', () => {
  it('garde la longueur hors tout : la barre perd l’épaisseur de la platine', () => {
    const { p, id } = barreSeule();
    const m = buildProject(p);
    const b = piece(m.members, id);
    const t = { epaisseur: 20, nuance: 'S275', ...platineUsuelle(b) } as const;
    expect(t.largeur).toBeGreaterThanOrEqual(150);
    const r = coiffer(p, m, id, 'end', t);
    if (!r) throw new Error('refusée');
    const n = buildProject(avec(p, r));
    const pl = piece(n.plates, r.crees[0] as string);
    const c = piece(n.members, id);
    expect(distance(boutVisible(c, 'end'), add(boutVisible(b, 'end'), v3(-20, 0, 0)))).toBeLessThan(0.01);
    // La face libre de la platine est là où finissait la barre.
    expect(pl.origin.x + pl.thickness / 2).toBeCloseTo(boutVisible(b, 'end').x, 2);
    // Soudée sur tout le tour du profil.
    const w = piece(n.welds, `${pl.id}-SO`);
    expect(w.length).toBeCloseTo(getProfile('IPE 300').perimeter, 0);
    expect(c.assemblage).not.toBe('');
  });

  it('suit la barre quand on la déplace, et s’en va avec elle', () => {
    const { p, id } = barreSeule();
    const m = buildProject(p);
    const r = coiffer(p, m, id, 'start', { epaisseur: 15, nuance: 'S275', largeur: 200, hauteur: 340 });
    if (!r) throw new Error('refusée');
    const q = avec(p, r);
    const n = buildProject(q);
    const t = translation(v3(0, -1000, 0));
    const x = buildProject(avec(q, deplacer(q, n, [id], t)));
    expect(distance(piece(x.plates, r.crees[0] as string).origin, add(piece(n.plates, r.crees[0] as string).origin, v3(0, -1000, 0)))).toBeLessThan(0.01);
    const y = buildProject(avec(q, effacer(q, n, [id])));
    expect(y.plates.some((pl) => pl.id === r.crees[0])).toBe(false);
    expect(y.constats).toEqual([]);
  });

  it('refuse un bout qui a déjà sa platine : deux tôles s’y tiendraient dans le même métal', () => {
    const t = { epaisseur: 20, nuance: 'S275', largeur: 300, hauteur: 500 } as const;
    // Pied de poteau, tête fermée, genou et faîtage de traverse, racine de console.
    for (const [id, bout] of [['2-PG', 'start'], ['2-PG', 'end'], ['2-TG', 'start'], ['2-TG', 'end'], ['2-CG', 'start']] as const) expect(coiffer(D, M, id, bout, t), `${id} ${bout}`).toBeNull();
    // La rive de la console, le bout d'une panne sont libres.
    for (const [id, bout] of [['2-CG', 'end'], ['PA-g3-0', 'start']] as const) expect(coiffer(D, M, id, bout, t), `${id} ${bout}`).not.toBeNull();
    const { p, id } = barreSeule();
    const une = coiffer(p, buildProject(p), id, 'end', t);
    if (!une) throw new Error('refusée');
    const q = avec(p, une);
    expect(coiffer(q, buildProject(q), id, 'end', t)).toBeNull();
    expect(coiffer(q, buildProject(q), id, 'start', t)).not.toBeNull();
  });
});

describe('souder', () => {
  const oreille = (p: ProjectParams, m: StructuralModel): string => {
    // Un plat posé contre l'âme de la barre, tracé sans elle : il part en vrac.
    const r = tracerTole(p, m, {
      sommets: [v3(1000, -4100, 900), v3(1200, -4100, 900), v3(1200, -4100, 1100), v3(1000, -4100, 1100)],
      vers: v3(0, -1, 0),
      epaisseur: 10,
      nuance: 'S275',
      porteur: null,
    });
    if (typeof r === 'string') throw new Error(r);
    derniere = avec(p, r);
    return r.crees[0] as string;
  };
  let derniere: ProjectParams = D;

  it('rattache une tôle libre à sa barre : elle en suit les déplacements, avec UN cordon', () => {
    const { p, id } = barreSeule();
    const tole = oreille(p, buildProject(p));
    const q = derniere;
    const m = buildProject(q);
    expect(m.welds.some((w) => w.between.includes(tole))).toBe(false);
    const propose = cordonProbable(m, id, tole);
    if (!propose) throw new Error('pas de cordon');
    expect(propose.gorge).toBeGreaterThanOrEqual(3);
    const r = souder(q, m, { ...propose, entre: [id, tole], continu: true });
    if (!r) throw new Error('refusé');
    const q2 = avec(q, r.retouche);
    const n = buildProject(q2);
    expect(n.welds.filter((w) => w.between.includes(tole)).map((w) => w.id)).toEqual([r.cordon]);
    expect(piece(n.plates, tole).porteur).toBe(id);
    // Elle n'a pas bougé d'un dixième, et part désormais avec la barre.
    expect(distance(piece(n.plates, tole).origin, piece(m.plates, tole).origin)).toBeLessThan(0.01);
    const x = buildProject(avec(q2, deplacer(q2, n, [id], translation(v3(0, 0, 700)))));
    expect(piece(x.plates, tole).origin.z - piece(n.plates, tole).origin.z).toBeCloseTo(700, 2);
  });

  it('se moque de l’ordre des deux clics : c’est la tôle qu’on soude sur la barre', () => {
    const { p, id } = barreSeule();
    const tole = oreille(p, buildProject(p));
    const q = derniere;
    const m = buildProject(q);
    const propose = cordonProbable(m, id, tole);
    expect(cordonProbable(m, tole, id)).toEqual(propose);
    if (!propose) throw new Error('pas de cordon');
    // Debout contre l'âme, un cordon de chaque côté : et non le tour de la barre.
    expect(propose).toMatchObject({ type: 'angle-double', longueur: 200 });
    const r = souder(q, m, { ...propose, entre: [tole, id], continu: true });
    if (!r) throw new Error('refusé');
    const n = buildProject(avec(q, r.retouche));
    expect(piece(n.plates, tole).porteur).toBe(id);
    expect(piece(n.welds, r.cordon).between).toEqual([id, tole]);
  });

  it('ne soude pas sur le tour de la barre une platine recopiée en son milieu', () => {
    const { ax } = memberFrame(piece(M.members, '2-TG'));
    const n = buildProject(avec(D, copier(D, M, ['2-PG-PLA'], [translation(scale(ax, 3000))])));
    const [copie, ...autres] = n.plates.filter((x) => x.id.startsWith('TOLE-'));
    if (!copie || autres.length > 0) throw new Error('une copie, et une seule');
    const siens = n.welds.filter((w) => w.between[1] === copie.id);
    expect(siens.map((w) => w.id)).toEqual([`${copie.id}-SO`]);
    expect(distance(siens[0]?.at ?? v3(0, 0, 0), copie.origin)).toBeLessThan(600);
    // Au bout de la barre, elle garde les trois cordons d'une platine : deux semelles et l'âme.
    expect(M.welds.filter((w) => w.between[1] === '2-PG-PLA' && w.between[0] === '2-TG')).toHaveLength(3);
  });

  it('dépose un cordon de plus entre deux pièces du générateur', () => {
    const propose = cordonProbable(M, '2-PG', '2-TG');
    if (!propose) throw new Error('pas de cordon');
    expect(propose.longueur).toBeCloseTo(getProfile(piece(M.members, '2-TG').profileId).perimeter, 0);
    const r = souder(D, M, { ...propose, gorge: 6, entre: ['2-PG', '2-TG'], continu: true });
    if (!r) throw new Error('refusé');
    const n = buildProject(avec(D, r.retouche));
    expect(n.welds).toHaveLength(M.welds.length + 1);
    expect(piece(n.welds, r.cordon).throat).toBe(6);
  });

  it('ne soude pas une pièce sur elle-même, ni sur rien', () => {
    expect(cordonProbable(M, '2-PG', '2-PG')).toBeNull();
    expect(cordonProbable(M, '2-PG', 'NULLE-PART')).toBeNull();
  });
});

describe('ce que le générateur pose sur une barre ajoutée', () => {
  /** Une file de plus, recopiée à mi-travée : ses platines viennent du générateur, sur des barres ajoutées. */
  const poser = (): { readonly p: ProjectParams; readonly platine: string } => {
    const r = tracerBarre(D, { profil: 'IPE 240', nuance: 'S275', start: v3(3000, -3000, 0), end: v3(3000, -3000, 4000), role: 'poteau' });
    if (!r) throw new Error('barre refusée');
    const p = avec(D, r);
    const pl = buildProject(p).plates.find((x) => x.porteur === r.crees[0]);
    if (!pl) throw new Error('pied sans platine');
    return { p, platine: pl.id };
  };

  it('s’efface, comme une platine d’origine', () => {
    const { p, platine } = poser();
    const m = buildProject(p);
    const n = buildProject(avec(p, effacer(p, m, [platine])));
    expect(n.plates.some((x) => x.id === platine)).toBe(false);
    expect(n.constats).toEqual([]);
  });

  it('se déplace une seule fois quand sa barre bouge', () => {
    const { p, platine } = poser();
    const m = buildProject(p);
    const [avant] = [piece(m.plates, platine)];
    const pas = v3(0, -500, 0);
    const n = buildProject(avec(p, deplacer(p, m, [avant.porteur as string, platine], translation(pas))));
    expect(distance(piece(n.plates, platine).origin, add(avant.origin, scale(pas, 1)))).toBeLessThan(0.1);
  });
});
