import { describe, expect, it } from 'vitest';
import { avecRetouches } from '../../build/retouches/__tests__/outils';
import { buildProject } from '../../build/buildProject';
import { gabaritLibre } from '../../build/gabarit';
import { surSesFiles } from '../../edition3d/bloc';
import { effacer } from '../../edition3d/effacer';
import { piecesDe } from '../../edition3d/lexique';
import { translation } from '../../edition3d/mouvement';
import { deplacer } from '../../edition3d/mouvoir';
import { changer } from '../../edition3d/proprietes';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { descriptif } from '../descriptif';

/** La ligne « Ossature » du devis ; `undefined` quand il n'y a rien à décrire. */
function ossature(p: ProjectParams): string | undefined {
  const { modele: charpente } = surSesFiles(p, buildProject(p));
  return descriptif(p, gabaritLibre(charpente), charpente).find(([nom]) => nom === 'Ossature')?.[1];
}

const M = buildProject(D);
const deRole = (role: string): string[] => M.members.filter((m) => m.role === role).map((m) => m.id);
const DU_DEFAUT = '6 portiques, poteaux IPE 400 et traverses IPE 360, tous les 6,00 m, pieds articulés ; pannes IPE 160, lisses UPE 160, potelets de pignon IPE 240 et contreventements';

/**
 * L'OSSATURE DU DEVIS décrit ce qui est chiffré.
 *
 * ⚠ Elle récitait les réglages : un poteau passé en HEA 300 à la main était chiffré en HEA 300 et
 * annoncé en IPE 400, et une charpente effacée se vendait « 6 portiques ».
 */
describe('ossature décrite au devis', () => {
  it('dit les réglages tant que la main n’y a pas touché', () => {
    expect(ossature(D)).toBe(DU_DEFAUT);
    expect(ossature(TEMPLATES.find((t) => t.id === 'ferme-treillis')!.build())).toBe(
      '7 fermes treillis sur poteaux HEA 300, tous les 6,00 m, pieds encastrés ; pannes IPE 160, lisses UPE 160, potelets de pignon IPE 240 et contreventements',
    );
  });

  it('cite les profils posés à la main, et ceux du pignon quand il a les siens', () => {
    const [un] = deRole('poteau');
    expect(ossature({ ...D, ...changer(D, M, [un as string], { profil: 'HEA 300' }) })).toContain('6 portiques, poteaux IPE 400 et HEA 300, traverses IPE 360, tous les 6,00 m');
    expect(ossature({ ...D, ...changer(D, M, deRole('panne'), { profil: 'IPE 200' }) })).toContain('pannes IPE 200, lisses UPE 160');
    expect(ossature({ ...D, frame: { ...D.frame, distinctGableFrame: true, gableColumnProfile: 'IPE 300', gableRafterProfile: 'IPE 270' } })).toContain('poteaux IPE 400 et IPE 300, traverses IPE 360 et IPE 270,');
  });

  it('ne cite plus ce que la main a effacé, et se tait quand il ne reste rien', () => {
    expect(ossature({ ...D, ...effacer(D, M, deRole('lisse')) })).toBe(DU_DEFAUT.replace(' lisses UPE 160,', ''));
    const sansToit = ossature({ ...D, ...effacer(D, M, [...deRole('traverse'), ...deRole('panne'), ...deRole('lierne')]) });
    expect(sansToit).toMatch(/^Poteaux IPE 400, pieds articulés ; lisses/);
    expect(ossature({ ...D, ...effacer(D, M, piecesDe(M)) })).toBeUndefined();
  });

  it('nomme les pièces dessinées de toutes pièces', () => {
    const vide = { ...D, ...effacer(D, M, piecesDe(M)) };
    const libre = (id: string, profile: string): ProjectParams['freeMembers'][number] => ({ id, profile, grade: 'S235', start: v3(0, 0, 0), end: v3(3000, 0, 0), rotation: 0, label: '' });
    expect(ossature({ ...vide, freeMembers: [libre('L1', 'HEA 200'), libre('L2', 'HEA 200'), libre('L3', 'UPE 160')] })).toBe('Pièces HEA 200 et UPE 160');
    expect(ossature({ ...D, freeMembers: [libre('L1', 'HEA 200')] })).toBe(`${DU_DEFAUT.replace(' et contreventements', ', contreventements')} et pièces complémentaires HEA 200`);
  });

  it('dit l’entraxe des portiques là où la main les a menés', () => {
    const du = (i: number): string[] => M.members.filter((m) => ['poteau', 'traverse'].includes(m.role) && Math.abs(m.start.x - i * 6000) < 1).map((m) => m.id);
    expect(ossature({ ...D, ...deplacer(D, M, du(2), translation(v3(1000, 0, 0))) })).toContain('6 portiques, poteaux IPE 400 et traverses IPE 360, espacés de 5,00 à 7,00 m');
    expect(ossature({ ...D, ...deplacer(D, M, piecesDe(M), translation(v3(40000, 25000, 0))) })).toBe(DU_DEFAUT);
    // Un portique seul n'a pas d'entraxe.
    const seul = { ...D, ...effacer(D, M, [1, 2, 3, 4, 5].flatMap(du)) };
    expect(ossature(seul)).toMatch(/^1 portique, poteaux IPE 400 et traverses IPE 360, pieds articulés/);
  });

  it('reste muette sur une retouche qui ne change rien à la charpente', () => {
    expect(ossature(avecRetouches(D, {}))).toBe(DU_DEFAUT);
  });
});
