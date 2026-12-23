import { describe, expect, it } from 'vitest';
import { getProfile } from '../../../catalog/index';
import { boutVisible } from '../../../edition3d/barres';
import { lireCoupe } from '../../../geometry/coupeDAbout';
import { memberFrame } from '../../../geometry/member';
import type { Pt2 } from '../../../geometry/section';
import { add, cross, dot, scale, sub, v3 } from '../../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../../model/defaults';
import type { RetoucheDeTole, Retouches3d, ToleLibre } from '../../../model/retouches3d';
import { buildProject } from '../../buildProject';
import { enLAir } from '../../connections/enLAir';
import { rectangle } from '../../connections/geom';
import type { StructuralModel } from '../../types';
import { piece, projetsDEpreuve, retoucher } from './outils';

/**
 * CE QUI TIENT ENCORE une tôle que la main a retaillée ou déplacée : ses cordons se lisent
 * là où elle touche, et le modèle prévient quand elle ne touche plus rien.
 */

const M = buildProject(D);
const cordons = (m: StructuralModel, tole: string): Record<string, number> =>
  Object.fromEntries(m.welds.filter((w) => w.between[1] === tole).map((w) => [w.id.slice(tole.length + 1), Math.round(w.length * 10) / 10]));
const signalees = (m: StructuralModel): string[] => m.constats.filter((c) => c.nature === 'volante').map((c) => c.piece);

describe('un raidisseur recoupé à la main', () => {
  const RAIDISSEUR = '1-PG-RDHb';
  const entier = piece(M.plates, RAIDISSEUR).outline;
  const recoupe = (contour: readonly Pt2[]): StructuralModel => retoucher(D, { toles: { [RAIDISSEUR]: { contour } } });
  const aMiHauteur = entier.map((q) => ({ y: q.y, z: Math.min(q.z, 0) }));

  it('reste soudé par ce qui touche encore', () => {
    expect(cordons(M, RAIDISSEUR)).toEqual({ SS: 110, SA: 323 });
    expect(cordons(recoupe(aMiHauteur), RAIDISSEUR)).toEqual({ SS: 55, SA: 161.5 });
    expect(cordons(recoupe(entier.map((q) => ({ y: Math.min(q.y, 0), z: q.z }))), RAIDISSEUR)).toEqual({ SS: 30, SA: 323 });
    const note = (m: StructuralModel): string => piece(m.welds, `${RAIDISSEUR}-SS`).note;
    expect(note(M)).toContain('les deux semelles');
    expect(note(recoupe(aMiHauteur))).toContain('une semelle');
    expect(signalees(recoupe(aMiHauteur))).toEqual([]);
  });

  it('le dit quand il n’en reste rien contre le poteau', () => {
    const m = recoupe(rectangle(30, 30));
    expect(Object.keys(cordons(m, RAIDISSEUR))).toEqual(['SO']);
    expect(signalees(m)).toEqual([RAIDISSEUR]);
  });
});

describe('la platine d’une console', () => {
  // ⚠ Cent dix millimètres de console, deux cent vingt depuis l'axe du poteau : sa platine est plus près du bout libre que du nœud.
  const [console, platine] = [piece(M.members, '1-CG'), piece(M.plates, '1-CG-PLC')];
  const surLaPlatine = (m: StructuralModel): number[] =>
    m.welds.filter((w) => w.between[1] === platine.id).map((w) => Math.abs(dot(sub(w.at, piece(m.plates, platine.id).origin), cross(platine.u, platine.v))));

  it('porte ses soudures, et non le bout libre', () => {
    expect(surLaPlatine(M)).toHaveLength(3);
    for (const d of surLaPlatine(M)) expect(d).toBeCloseTo(platine.thickness / 2, 1);
  });

  it('reste contre le poteau quand on recoupe le bout libre', () => {
    const { normale } = lireCoupe(console, 'end');
    const m = retoucher(D, { barres: { '1-CG': { coupeFin: { retrait: -400, normale } } } });
    expect(boutVisible(piece(m.members, '1-CG'), 'end').y).toBeLessThan(boutVisible(console, 'end').y - 300);
    expect(piece(m.plates, platine.id).origin).toEqual(platine.origin);
    for (const d of surLaPlatine(m)) expect(d).toBeCloseTo(platine.thickness / 2, 1);
  });
});

describe('une tôle qui ne touche plus sa barre', () => {
  const oreille: ToleLibre = {
    id: 'A',
    nature: 'libre',
    nuance: 'S235',
    epaisseur: 10,
    contour: [{ y: -50, z: 0 }, { y: 50, z: 0 }, { y: 50, z: 120 }, { y: -50, z: 120 }],
    trous: [],
    porteur: '3-TG',
    // Pendue sous la semelle basse de l'IPE 360.
    origine: v3(3000, 0, -180),
    u: v3(1, 0, 0),
    v: v3(0, 0, -1),
    libelle: 'oreille',
  };
  const avecOreille = (extra: Partial<ToleLibre>, r: Partial<Retouches3d> = {}): string[] => signalees(retoucher(D, { ...r, tolesLibres: [{ ...oreille, ...extra }] }));
  const deplacee = (id: string, r: RetoucheDeTole): string[] => signalees(retoucher(D, { toles: { [id]: r } }));

  it('est signalée, posée à côté ou laissée derrière une traverse amincie', () => {
    expect(avecOreille({})).toEqual([]);
    expect(avecOreille({ origine: v3(3000, 0, -200) })).toEqual(['TOLE-A']);
    expect(avecOreille({}, { barres: { '3-TG': { profil: 'IPE 240' } } })).toEqual(['TOLE-A']);
  });

  it('ne l’est pas tant qu’il reste du métal à souder', () => {
    // Au jeu d'un cordon près ; enfoncée dans la semelle ; en travers, percée par la barre.
    expect(avecOreille({ origine: v3(3000, 0, -182) })).toEqual([]);
    expect(avecOreille({ origine: v3(3000, 0, -120) })).toEqual([]);
    expect(avecOreille({ u: v3(0, 1, 0), v: v3(0, 0, 1), origine: v3(3000, 0, 0), contour: rectangle(400, 700) })).toEqual([]);
    // Une platine glissée dans son plan, et une autre épaissie.
    expect(deplacee('2-PG-PLP', { deplacement: v3(0, 40, 0) })).toEqual([]);
    expect(deplacee('2-PG-PLA', { epaisseur: 40 })).toEqual([]);
    expect(deplacee('2-PG-PLP', { deplacement: v3(0, 0, -50) })).toEqual(['2-PG-PLP']);
  });

  it('se lit aussi sur un tube, tout rond', () => {
    const tube = { id: 'B', profile: 'CHS 219.1x6.3', grade: 'S275', start: v3(0, -4000, 1000), end: v3(4000, -4000, 1000), rotation: 0, label: '' } as const;
    const m = buildProject({ ...D, freeMembers: [tube] });
    const barre = piece(m.members, 'LIBRE-B');
    const { ay, az } = memberFrame(barre);
    const [rayon, base] = [getProfile(barre.profileId).h / 2, piece(M.plates, '2-PG-PLA')];
    // Debout sur le tube, tournée autour de lui : elle le touche par le milieu de son pied.
    for (const angle of [0, 7, 11.25, 30, 90].map((a) => (a * Math.PI) / 180)) {
      const dehors = add(scale(ay, Math.sin(angle)), scale(az, Math.cos(angle)));
      const debout = (jeu: number) => ({ ...base, thickness: 8, outline: oreille.contour, u: v3(1, 0, 0), v: dehors, origin: add(v3(2000, -4000, 1000), scale(dehors, rayon + jeu)) });
      expect([enLAir(debout(0), barre), enLAir(debout(8), barre)], `${angle}`).toEqual([false, true]);
    }
  });

  it('n’accuse aucune tôle du générateur, dont on n’a changé que la nuance', () => {
    for (const [nom, p] of projetsDEpreuve()) {
      const toles = Object.fromEntries(buildProject(p).plates.map((pl) => [pl.id, { nuance: 'S355' } as const]));
      expect(signalees(retoucher(p, { toles })), nom).toEqual([]);
    }
  });
});
