import { describe, expect, it } from 'vitest';
import { copier } from '../../../edition3d/copier';
import { effacer } from '../../../edition3d/effacer';
import { translation } from '../../../edition3d/mouvement';
import { distance, v3 } from '../../../math/vec3';
import { DEFAULT_PROJECT } from '../../../model/defaults';
import type { ProjectParams } from '../../../model/project';
import type { RetoucheDeBarre } from '../../../model/retouches3d';
import { buildProject } from '../../buildProject';
import { fermerLesNoeuds } from '../noeuds';
import { ecarts, parId, piece, projetsDEpreuve, retoucher } from './outils';

const D = DEFAULT_PROJECT;

describe('nœuds refermés après une retouche', () => {
  it('ne changent rien au modèle que le générateur vient de poser', () => {
    /*
     * ⚠ La géométrie du nœud est écrite deux fois : sur les paramètres quand le
     * générateur la pose, sur les pièces quand la main y est passée. Si les deux
     * divergeaient d'un millimètre, changer la nuance d'une traverse déplacerait
     * sa platine.
     */
    for (const [nom, p] of projetsDEpreuve()) {
      const m = buildProject(p);
      const o = { members: m.members, haunches: m.haunches };
      const f = fermerLesNoeuds(p, o, () => true, o);
      expect(ecarts(m.members, f.members), nom).toEqual([]);
      expect(ecarts(m.haunches, f.haunches), nom).toEqual([]);
      expect(f.constats, nom).toEqual([]);
    }
  });

  it('donnent aux profils changés à la main la géométrie du réglage « portique de pignon distinct »', () => {
    const [poteau, traverse] = ['IPE 330', 'IPE 300'];
    // À 10 %, la dernière lisse du pignon se cale sous la traverse : le réglage la remonterait, pas la main.
    // Dès 15 %, la panne de rive se pose sur la tête des poteaux ; plus étroits au pignon, ils gardent leurs consoles au réglage.
    const p: ProjectParams = { ...D, grid: { ...D.grid, slope: 14 } };
    const n = p.grid.nBays;
    const voulu = buildProject({ ...p, frame: { ...p.frame, distinctGableFrame: true, gableColumnProfile: poteau, gableRafterProfile: traverse } });
    const barres: Record<string, RetoucheDeBarre> = {};
    for (const m of buildProject(p).members) {
      if (!m.id.startsWith('0-') && !m.id.startsWith(`${n}-`)) continue;
      // Le réglage garde l'axe des poteaux et le dessus des traverses.
      if (m.role === 'poteau') barres[m.id] = { profil: poteau, face: 'axe' };
      if (m.role === 'traverse' || m.role === 'console') barres[m.id] = { profil: traverse };
    }
    const obtenu = retoucher(p, { barres });

    // Les repères dépendent de l'ordre des familles ; la rive des consoles, de la panne que le réglage déplace.
    const comparer = <T extends { readonly id: string }>(l: readonly T[]): Record<string, unknown> =>
      Object.fromEntries(
        Object.entries(parId(l))
          .filter(([id]) => !/^CV|-GC|-C[GD]/.test(id))
          .map(([id, x]) => [id, { ...x, mark: '', assemblage: '' }]),
      );
    expect(ecarts(comparer(voulu.members), comparer(obtenu.members))).toEqual([]);
    expect(ecarts(comparer(voulu.haunches), comparer(obtenu.haunches))).toEqual([]);
    expect(ecarts(comparer(voulu.plates), comparer(obtenu.plates))).toEqual([]);
    expect(ecarts(comparer(voulu.welds), comparer(obtenu.welds))).toEqual([]);
    expect(obtenu.constats).toEqual([]);
  });

  it('ramènent la traverse au nu d’un poteau avancé de 200 mm', () => {
    const avant = buildProject(D);
    const d = { x: 0, y: 200, z: 0 };
    const apres = retoucher(D, { barres: { '2-PG': { debut: d, fin: d } } });
    const [po, tr] = [piece(apres.members, '2-PG'), piece(apres.members, '2-TG')];
    // Le poteau est où la main l'a mis, sa tête remontée sur la pente.
    expect(po.start.y).toBeCloseTo(200, 6);
    expect(po.end.y).toBeCloseTo(200, 6);
    expect(po.end.z).toBeCloseTo(piece(avant.members, '2-PG').end.z + 200 * (D.grid.slope / 100), 6);
    // La traverse part maintenant de lui, sans avoir changé de pente ni de faîtage.
    expect(ecarts(tr.start, po.end)).toEqual([]);
    expect(ecarts(tr.end, piece(avant.members, '2-TG').end)).toEqual([]);
    // La platine de genou a suivi, avec ses boulons dans le poteau.
    const pla = piece(apres.plates, '2-PG-PLA');
    expect(pla.origin.y - piece(avant.plates, '2-PG-PLA').origin.y).toBeCloseTo(200, 3);
    expect(po.holes.filter((h) => h.from === pla.id)).toHaveLength(pla.holes.length);
    expect(apres.constats).toEqual([]);
  });

  it.each(['vierge', 'vierge, éclissé'])('⚠ gardent leurs pièces quand on en recopie une tout à côté : %s', (nom) => {
    // Le poteau recopié à trente centimètres du sien est aussi près du genou que lui : il emmenait sa traverse, sa console et leur diagonale.
    const p = new Map(projetsDEpreuve()).get(nom) as ProjectParams;
    const m = buildProject(p);
    const roles = new Set(['poteau', 'traverse', 'console']);
    for (const { id } of m.members.filter((x) => x.id.startsWith('1-') && roles.has(x.role))) {
      for (const pas of [v3(0, 80, 0), v3(0, -300, 0), v3(0, 0, 200)]) {
        const n = buildProject({ ...p, ...copier(p, m, [id], [translation(pas)]) });
        expect(n.members.length, id).toBeGreaterThan(m.members.length);
        const deplacees = m.members.filter((x) => ['start', 'end'].some((b) => distance(piece(n.members, x.id)[b as 'start'], x[b as 'start']) > 0.01));
        expect(deplacees.map((x) => x.id), `${id} recopié à ${JSON.stringify(pas)}`).toEqual([]);
      }
    }
  });

  it('passent à la pièce recopiée quand l’originale s’en va', () => {
    const m = buildProject(D);
    const p: ProjectParams = { ...D, ...copier(D, m, ['1-PG'], [translation(v3(0, 300, 0))]) };
    const n = buildProject({ ...p, ...effacer(p, buildProject(p), ['1-PG']) });
    const [copie] = p.freeMembers.filter((x) => x.role === 'poteau');
    expect(piece(n.members, '1-TG').start.y).toBeCloseTo(300, 6);
    expect(n.plates.some((pl) => pl.id === `LIBRE-${copie?.id}-PLA`)).toBe(true);
  });

  it('se défont au-delà d’une hauteur de profil, et le disent', () => {
    const loin = { x: 0, y: 1500, z: 0 };
    const m = retoucher(D, { barres: { '2-PG': { debut: loin, fin: loin } } });
    // Le poteau est resté où il est, d'équerre, sans remonter chercher la traverse.
    expect(piece(m.members, '2-PG').end.z).toBeCloseTo(piece(buildProject(D).members, '2-PG').end.z, 6);
    expect(m.plates.some((pl) => pl.id === '2-PG-PLA')).toBe(false);
    expect(m.constats.map((c) => [c.piece, c.nature])).toContainEqual(['2-PG', 'noeud']);
  });

  it('gardent la coupe donnée à la main', () => {
    const coupe = { retrait: -120, normale: { x: 1, y: 0, z: 0 } };
    const m = retoucher(D, { barres: { '2-PG': { coupeFin: coupe } } });
    const po = piece(m.members, '2-PG');
    expect(po.cutEnd.point.z - po.end.z).toBeCloseTo(120, 6);
    expect(po.cutEnd.normal).toEqual({ x: 0, y: 0, z: 1 });
    // Le nœud, lui, n'a pas bougé : la traverse et sa platine non plus.
    expect(ecarts(piece(m.plates, '2-PG-PLA').origin, piece(buildProject(D).plates, '2-PG-PLA').origin)).toEqual([]);
  });

  it('percent les pannes au diamètre de la lierne posée', () => {
    // ⚠ Passée en Ø27, elle devait traverser des trous de 18.
    const passages = (m: ReturnType<typeof buildProject>, id: string): number[] => m.members.flatMap((b) => b.holes.filter((h) => h.from === id).map((h) => h.d));
    const [une, deux] = buildProject(D).members.filter((m) => m.role === 'lierne').map((m) => m.id) as [string, string];
    const m = retoucher(D, { barres: { [une]: { profil: 'Rond Ø27' } } });
    expect(passages(m, une)).toEqual([29, 29]);
    expect(passages(m, deux)).toEqual([18, 18]);
    // Sans liernes au réglage, celle que la main pose traverse encore ses pannes.
    const sans: ProjectParams = { ...D, secondary: { ...D.secondary, purlins: { ...D.secondary.purlins, sagBars: { ...D.secondary.purlins.sagBars, enabled: false } } } };
    const modele = piece(buildProject(D).members, une);
    const libre = { id: 'L1', profile: 'Rond Ø20', grade: 'S235', start: modele.start, end: modele.end, rotation: 0, label: '', role: 'lierne' } as const;
    const seule = buildProject({ ...sans, freeMembers: [libre] });
    const posee = seule.members.find((b) => b.role === 'lierne');
    expect(passages(seule, posee?.id ?? '')).toEqual([22, 22]);
  });

  it('gardent le jeu des potelets sous une traverse de pignon plus haute', () => {
    const avant = buildProject(D);
    const apres = retoucher(D, { barres: { '0-TG': { profil: 'IPE 500' } } });
    const potelets = avant.members.filter((m) => m.role === 'potelet' && m.start.x === 0 && m.start.y < D.grid.span / 2);
    expect(potelets.length).toBeGreaterThan(0);
    const h = (500 - 360) / Math.cos(Math.atan(D.grid.slope / 100));
    for (const pt of potelets) expect(pt.end.z - piece(apres.members, pt.id).end.z, pt.id).toBeCloseTo(h, 0);
  });
});
