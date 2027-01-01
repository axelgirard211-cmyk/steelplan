import { describe, expect, it } from 'vitest';
import { enveloppeBom, type EnveloppeBom } from '../../../bom/enveloppe';
import { copier } from '../../../edition3d/copier';
import type { Retouche } from '../../../edition3d/carnet';
import { effacer } from '../../../edition3d/effacer';
import { translation } from '../../../edition3d/mouvement';
import { deplacer } from '../../../edition3d/mouvoir';
import { changer } from '../../../edition3d/proprietes';
import { v3 } from '../../../math/vec3';
import { DEFAULT_PROJECT } from '../../../model/defaults';
import type { ProjectParams } from '../../../model/project';
import { buildProject } from '../../buildProject';
import { buildEnveloppe } from '../../enveloppe';
import { avecRetouches, projetsDEpreuve } from './outils';

/** CE QUI PORTE LES TÔLES une fois la main passée : la commande de vis et la portée en sortent. */

const D = DEFAULT_PROJECT;
const M = buildProject(D);
const PERCE: ProjectParams = {
  ...D,
  ouvertures: {
    enabled: true,
    profile: 'UPE 160',
    grade: 'S235',
    items: [
      { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 },
      { id: 'C1', face: 'pignon-ouest', type: 'chassis', position: 6000, largeur: 2000, hauteur: 1200, allege: 2500 },
    ],
  },
};
const commande = (r: Retouche | string | null): EnveloppeBom => {
  if (r === null || typeof r === 'string') throw new Error(`refus : ${r}`);
  const p = { ...D, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
  return enveloppeBom(p, buildProject(p));
};
const O = enveloppeBom(D, M);
const portee = (e: EnveloppeBom, nature: 'couverture' | 'bardage'): number => Math.round(e.lots.find((l) => l.nature === nature)?.portee ?? NaN);
const vis = (e: EnveloppeBom): number => e.fixations.reduce((t, f) => t + f.nombre, 0);
const rang = (prefixe: string): string[] => M.members.filter((m) => m.id.startsWith(prefixe)).map((m) => m.id);

describe('pannes et lisses qui portent les tôles', () => {
  it.each([...projetsDEpreuve(), ['ouvertures', PERCE] as const])('%s : lues sur le modèle, celles du générateur', (_, p) => {
    const neutre = avecRetouches(p, { barres: { 'PA-inconnue': { efface: true } } });
    const lus = (pans: ReturnType<typeof buildEnveloppe>) => pans.map((x) => ({ pan: x.id, appuis: x.appuis }));
    const [voulus, obtenus] = [lus(buildEnveloppe(p)), lus(buildEnveloppe(neutre, buildProject(neutre)))];
    expect(obtenus.map((x) => [x.pan, x.appuis.length])).toEqual(voulus.map((x) => [x.pan, x.appuis.length]));
    // Le perçage tombe au millimètre : l'axe d'une lisse s'en écarte d'un demi au plus.
    for (const [i, x] of voulus.entries()) {
      for (const [k, a] of x.appuis.entries()) {
        const b = obtenus[i]?.appuis[k];
        expect(Math.max(Math.abs(a.v - (b?.v ?? NaN)), Math.abs(a.s0 - (b?.s0 ?? NaN)), Math.abs(a.s1 - (b?.s1 ?? NaN))), `${x.pan}, rang ${k}`).toBeLessThan(1);
      }
    }
  });

  it('un rang de pannes effacé : la portée s’allonge et ses vis ne se commandent plus', () => {
    const e = commande(effacer(D, M, rang('PA-g4-')));
    expect(portee(O, 'couverture')).toBe(1710);
    expect(portee(e, 'couverture')).toBe(3350);
    const bacs = O.poses.filter((x) => x.pan === 'versant-gauche').length;
    const parBac = (vis(O) - vis(e)) / bacs;
    expect(parBac).toBeGreaterThanOrEqual(2);
    expect(parBac).toBe(Math.round(parBac));
  });

  it('effacée sur une seule travée, elle ne porte plus que les autres', () => {
    const e = commande(effacer(D, M, ['PA-g4-1']));
    const v = e.pans.find((x) => x.id === 'versant-gauche');
    const entier = O.pans.find((x) => x.id === 'versant-gauche');
    expect(v?.appuis).toHaveLength((entier?.appuis.length ?? 0) + 1);
    expect(portee(e, 'couverture')).toBe(3350);
    expect(vis(e)).toBeLessThan(vis(O));
    expect(vis(e)).toBeGreaterThan(vis(commande(effacer(D, M, rang('PA-g4-')))));
  });

  it('une panne ajoutée se visse aussi', () => {
    const [a, b] = ['PA-g3-1', 'PA-g4-1'].map((id) => M.members.find((m) => m.id === id)?.start);
    const mi = v3(0, ((b?.y ?? 0) - (a?.y ?? 0)) / 2, ((b?.z ?? 0) - (a?.z ?? 0)) / 2);
    expect(vis(commande(copier(D, M, ['PA-g3-1'], [translation(mi)])))).toBeGreaterThan(vis(O));
  });

  it('une lisse descendue descend ses vis avec elle', () => {
    const e = commande(deplacer(D, M, rang('LI-02-'), translation(v3(0, 0, -300))));
    // 5 020 − 3 380 au lieu de 1 340.
    const pan = e.pans.find((x) => x.id === 'long-pan-gauche');
    expect(pan?.appuis.map((x) => Math.round(x.v))).toEqual([100, 1440, 2480, 4120]);
    expect(vis(e)).toBe(vis(O));
  });

  it('écartée du bardage, une lisse ne le porte plus ; changée de profil, si', () => {
    const rangs = (e: EnveloppeBom): number => e.pans.find((x) => x.id === 'long-pan-gauche')?.appuis.length ?? 0;
    expect(rangs(commande(deplacer(D, M, rang('LI-02-'), translation(v3(0, 400, 0)))))).toBe(3);
    expect(rangs(commande(changer(D, M, rang('LI-02-'), { profil: 'UPE 200' })))).toBe(4);
    expect(rangs(commande(changer(D, M, rang('LI-02-'), { profil: 'UPE 100' })))).toBe(4);
  });

  it('menée au-delà du bardage — sous le sol, passé l’angle, au-dessus de l’égout —, une lisse ne le porte pas', () => {
    const appuis = (d: ReturnType<typeof v3>): number[] =>
      commande(deplacer(D, M, rang('LI-02-'), translation(d))).pans.find((x) => x.id === 'long-pan-gauche')?.appuis.map((x) => Math.round(x.v)) ?? [];
    expect(appuis(v3(0, 0, 0))).toEqual([100, 1440, 2780, 4120]);
    for (const d of [v3(0, 0, -4000), v3(0, 0, 9000), v3(45_000, 0, 0), v3(-45_000, 0, 0)]) expect(appuis(d), JSON.stringify(d)).toEqual([100, 1440, 4120]);
  });

  it('plus aucune panne : le bac porte sur toute sa longueur', () => {
    const e = commande(effacer(D, M, M.members.filter((m) => m.role === 'panne').map((m) => m.id)));
    expect(portee(e, 'couverture')).toBeGreaterThan(9000);
  });
});
