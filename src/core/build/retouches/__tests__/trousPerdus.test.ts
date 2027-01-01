import { describe, expect, it } from 'vitest';
import type { Member } from '../../../geometry/member';
import { memberFrame, sectionPointAt } from '../../../geometry/member';
import { scale, v3 } from '../../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../../model/defaults';
import type { FreeMember, ProjectParams } from '../../../model/project';
import { A_LA_MAIN, type Retouches3d, type TrouDeBarre, type TrouDeTole } from '../../../model/retouches3d';
import { nettoyer } from '../../../edition3d/inventaire';
import { buildProject } from '../../buildProject';
import { mordSurLaBarre, mordSurLaTole, perceLaBarre, perceLaTole } from '../../connections/matiere';
import type { Constat, StructuralModel } from '../../types';
import { avecRetouches, piece, projetsDEpreuve, retoucher } from './outils';

/**
 * ON NE PERCE QUE DU MÉTAL : quand la main déplace, amincit ou raccourcit une pièce, les trous
 * qui n'y tombent plus s'en vont, et ceux qu'elle avait percés elle-même se signalent.
 */

/** Une barre posée à part, sans rien qui la touche : un IPE 200 de quatre mètres. */
const seule = (extra: Partial<FreeMember> = {}): FreeMember => ({ id: 'L1', profile: 'IPE 200', grade: 'S275', start: v3(0, -8000, 0), end: v3(4000, -8000, 0), rotation: 0, label: 'essai', ...extra });
const percee = (ajoutes: readonly TrouDeBarre[], extra: Partial<FreeMember> = {}, r: Partial<Retouches3d> = {}): ProjectParams =>
  avecRetouches({ ...D, freeMembers: [seule(extra)] }, { ...r, trousDeBarre: { 'LIBRE-L1': { rebouches: [], ajoutes } } });
const enSemelle = (s: number, y: number, z: number, d = 18): TrouDeBarre => ({ s, at: { y, z }, d, through: 'z' });
const enAme = (s: number, z: number, d = 18): TrouDeBarre => ({ s, at: { y: 0, z }, d, through: 'y' });
const barre = (p: ProjectParams): Member => piece(buildProject(p).members, 'LIBRE-L1');
const dit = (m: StructuralModel, ...natures: Constat['nature'][]): string[] => m.constats.filter((c) => natures.includes(c.nature)).map((c) => `${c.piece} : ${c.message}`);

/** Trous du modèle qui ne percent rien. */
const perdus = (m: StructuralModel): string[] => [
  ...m.members.flatMap((b) => b.holes.filter((h) => !perceLaBarre(b, h)).map((h) => `${b.id} ${h.from}`)),
  ...m.plates.flatMap((pl) => pl.holes.filter((h) => !perceLaTole(pl.outline, h)).map(() => pl.id)),
];

describe('un trou trouve du métal', () => {
  const b = barre(percee([]));

  it('dans une semelle ou dans l’âme, entre les deux bouts de la barre', () => {
    for (const h of [enSemelle(2000, 28, 95.75), enSemelle(2000, 28, 100), enAme(2000, 0), enAme(30, 60)]) expect([perceLaBarre(b, h), mordSurLaBarre(b, h)]).toEqual([true, false]);
  });

  it('et n’en trouve pas à côté, au-delà d’un bout, ni dans la hauteur de l’âme', () => {
    for (const h of [enSemelle(2000, 52, 95.75), enSemelle(-3, 28, 95.75), enSemelle(4003, 28, 95.75), enAme(2000, 104), enSemelle(2000, 0, 95.75)]) expect(perceLaBarre(b, h), JSON.stringify(h)).toBe(false);
  });

  it('entame une rive, un about ou le congé quand il en est trop près', () => {
    for (const h of [enSemelle(2000, 43, 95.75), enSemelle(6, 28, 95.75), enAme(3995, 0), enAme(2000, 78), enSemelle(2000, 12, 95.75), enSemelle(2000, 28, 95.75, 50)]) expect([perceLaBarre(b, h), mordSurLaBarre(b, h)], JSON.stringify(h)).toEqual([true, true]);
  });

  it('suit la coupe de biais, fibre par fibre', () => {
    const biais = barre(percee([], { coupeDebut: { retrait: 0, normale: v3(-Math.SQRT1_2, 0, Math.SQRT1_2) } }));
    // Sciée à quarante-cinq degrés : cent millimètres de plus d'un côté que de l'autre.
    const [haut, bas] = [enSemelle(50, 28, 95.75), enSemelle(50, 28, -95.75)].map((h) => perceLaBarre(biais, h));
    expect([haut, bas].sort()).toEqual([false, true]);
  });

  it('n’en trouve plus dans une semelle grugée', () => {
    const p = percee([], {}, { barres: { 'LIBRE-L1': { entailles: [{ s0: 0, s1: 120, depth: 30, side: 'sup' }] } } });
    const g = barre(p);
    expect(g.notches).toHaveLength(1);
    expect([enSemelle(60, 28, 95.75), enSemelle(60, 28, -95.75), enSemelle(160, 28, 95.75), enAme(60, 80), enAme(60, 40)].map((h) => perceLaBarre(g, h))).toEqual([false, true, true, false, true]);
    expect(mordSurLaBarre(g, enSemelle(125, 28, 95.75))).toBe(true);
  });

  it('dans une tôle, à l’intérieur de son contour, encoches comprises', () => {
    const equerre = [{ y: 0, z: 0 }, { y: 100, z: 0 }, { y: 100, z: 40 }, { y: 40, z: 40 }, { y: 40, z: 100 }, { y: 0, z: 100 }];
    const h = (y: number, z: number, d = 18): TrouDeTole => ({ at: { y, z }, d });
    expect([h(20, 20), h(70, 70), h(80, 20)].map((x) => perceLaTole(equerre, x))).toEqual([true, false, true]);
    expect([h(20, 20), h(92, 20), h(20, 20, 44), { ...h(50, 20), oblong: { longueur: 60, sens: 'y' as const } }, { ...h(50, 20), oblong: { longueur: 60, sens: 'z' as const } }].map((x) => mordSurLaTole(equerre, x))).toEqual([false, true, true, false, true]);
  });
});

describe('les trous percés à la main', () => {
  it('s’en vont avec le bout que l’on scie, se signalent, et reviennent avec lui', () => {
    const p = percee([enSemelle(500, 28, 95.75), enSemelle(3500, 28, 95.75)]);
    expect(barre(p).holes).toHaveLength(2);
    const court = { ...p, freeMembers: [seule({ end: v3(3000, -8000, 0) })] };
    const m = buildProject(court);
    expect(piece(m.members, 'LIBRE-L1').holes.map((h) => h.s)).toEqual([500]);
    expect(dit(m, 'hors-du-metal')).toEqual(['LIBRE-L1 : Un trou percé à la main tombe hors du métal (essai) : il n’est pas percé.']);
    expect(barre({ ...court, freeMembers: p.freeMembers }).holes).toHaveLength(2);
  });

  it('restent dans leur semelle quand la barre change de profil', () => {
    const l = [enSemelle(500, 28, 95.75), enSemelle(500, 28, -95.75), enAme(900, 0)];
    const gros = barre(percee(l, { profile: 'IPE 300' }));
    expect(gros.holes.map((h) => h.at.z)).toEqual([150 - 10.7 / 2, -150 + 10.7 / 2, 0]);
    expect(gros.holes.every((h) => perceLaBarre(gros, h))).toBe(true);
    // Trop étroite pour eux, elle ne garde que celui de l'âme.
    const m = buildProject(percee(l, { profile: 'IPE 80' }));
    expect(piece(m.members, 'LIBRE-L1').holes.map((h) => h.through)).toEqual(['y']);
    expect(dit(m, 'hors-du-metal')).toEqual(['LIBRE-L1 : 2 trous percés à la main tombent hors du métal (essai) : ils ne sont pas percés.']);
  });

  it('se disent quand ils entament un bord, et restent percés', () => {
    const m = buildProject(percee([enSemelle(500, 43, 95.75), enSemelle(900, 28, 95.75)]));
    expect(piece(m.members, 'LIBRE-L1').holes).toHaveLength(2);
    expect(dit(m, 'hors-du-metal', 'au-bord')).toEqual(['LIBRE-L1 : Un trou entame un bord de la pièce (essai) : écartez-le, ou réduisez-le.']);
  });

  it('se retirent du projet quand ils n’ont plus d’objet, et eux seuls', () => {
    const p = percee([enSemelle(500, 28, 144.65), enSemelle(5000, 28, 95.75), enSemelle(700, 28, 95.75)]);
    const m = buildProject(p);
    expect(m.constats.map((c) => c.nature)).toEqual(['hors-du-metal']);
    const net = { ...p, ...nettoyer(p, m) };
    expect(net.retouches3d.trousDeBarre['LIBRE-L1']?.ajoutes.map((t) => t.s)).toEqual([500, 700]);
    expect(buildProject(net).constats).toEqual([]);
    const tole: ProjectParams = avecRetouches(D, { trousDeTole: { '2-PG-PLP': { rebouches: [], ajoutes: [{ at: { y: 0, z: 900 }, d: 18 }, { at: { y: 0, z: 30 }, d: 18 }] } } });
    const n = buildProject(tole);
    expect(dit(n, 'hors-du-metal')).toHaveLength(1);
    expect(nettoyer(tole, n).retouches3d.trousDeTole['2-PG-PLP']?.ajoutes).toEqual([{ at: { y: 0, z: 30 }, d: 18 }]);
  });
});

describe('les trous du générateur', () => {
  it('ne percent jamais le vide, et n’entament aucun bord', () => {
    for (const [nom, p] of projetsDEpreuve()) {
      const m = buildProject(p);
      expect(perdus(m), nom).toEqual([]);
      // Une nuance changée sur chaque pièce : tout est surveillé, rien n'est à redire.
      const nuance = (l: readonly { readonly id: string }[]): Record<string, { nuance: 'S355' }> => Object.fromEntries(l.map((x) => [x.id, { nuance: 'S355' as const }]));
      const n = retoucher(p, { barres: nuance(m.members), toles: nuance(m.plates) });
      expect(dit(n, 'hors-du-metal', 'au-bord'), nom).toEqual([]);
      expect(n.members.reduce((t, b) => t + b.holes.length, 0), nom).toBe(m.members.reduce((t, b) => t + b.holes.length, 0));
    }
  });

  it('ne restent pas dans le vide quand la main déplace, raccourcit ou amincit une pièce', () => {
    const M = buildProject(D);
    const f = memberFrame(piece(M.members, 'PA-g3-1'));
    const essais: Record<string, Partial<Retouches3d>> = {
      'une panne raccourcie de deux mètres': { barres: { 'PA-g3-1': { fin: scale(f.ax, -2000) } } },
      'une panne poussée de quatre mètres': { barres: { 'PA-g3-1': { debut: scale(f.ax, 4000), fin: scale(f.ax, 4000) } } },
      'un poteau en IPE 200': { barres: { '2-PG': { profil: 'IPE 200' } } },
      'une traverse en IPE 160': { barres: { '3-TG': { profil: 'IPE 160' } } },
      'une platine de genou glissée de côté': { toles: { '2-PG-PLA': { deplacement: v3(120, 0, 0) } } },
      'une platine recoupée': { toles: { '2-PG-PLA': { contour: [{ y: -90, z: -100 }, { y: 90, z: -100 }, { y: 90, z: 100 }, { y: -90, z: 100 }] } } },
    };
    for (const [quoi, r] of Object.entries(essais)) {
      const m = retoucher(D, r);
      expect(perdus(m), quoi).toEqual([]);
      expect(dit(m, 'hors-du-metal'), quoi).toEqual([]);
      expect(m.members.some((b) => b.holes.some((h) => h.from === A_LA_MAIN)), quoi).toBe(false);
    }
  });

  it('se signalent par leur vis-à-vis', () => {
    // Glissée de toute sa demi-largeur, la platine n'a plus la semelle du poteau derrière la moitié de ses trous.
    const m = retoucher(D, { toles: { '2-PG-PLA': { deplacement: v3(70, 0, 0) } } });
    expect(dit(m, 'sans-vis-a-vis')[0]).toMatch(/^2-PG-PLA : \d+ trous n’ont plus rien en face d’eux/);
    const po = piece(m.members, '2-PG');
    expect(po.holes.every((h) => Math.abs(sectionPointAt(memberFrame(po), po.start, h.s, h.at).x - po.start.x) < 90)).toBe(true);
  });
});
