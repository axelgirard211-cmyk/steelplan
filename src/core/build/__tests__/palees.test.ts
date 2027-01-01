import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { intensities } from '../../analysis/loadCases';
import { poidsMort } from '../../analysis/poidsMort';
import { reactionsDePalees } from '../../checks/palees';
import type { Member } from '../../geometry/member';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { buildingLength } from '../../model/grid';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import type { RetoucheDeBarre } from '../../model/retouches3d';
import { rubriqueDe } from '../../model/validate';
import { buildProject } from '../buildProject';
import { controler } from '../controle';
import { traveesDePalee } from '../palees';
import { ouverturesValides } from '../secondaire/ouvertures';

/**
 * PALÉES ET PASSAGES — une croix de stabilité ne ferme pas un portail.
 *
 * ⚠ Les palées se posent d'office dans la première et la dernière travée, là où l'on
 * perce volontiers un portail : le modèle, les plans et la commande portaient une croix
 * en travers du passage, et rien ne le disait.
 */

type Retouche = (p: any) => void;
const avec = (items: Ouverture[], r: Retouche = () => undefined): ProjectParams => {
  const p = structuredClone(DEFAULT_PROJECT) as any;
  p.ouvertures = { ...p.ouvertures, enabled: true, items };
  r(p);
  return p as ProjectParams;
};
const portail = (travee: number, o: Partial<Ouverture> = {}): Ouverture => ({
  id: `OU${travee + 1}`,
  face: 'long-pan-gauche',
  type: 'portail',
  position: travee * 6000 + 1000,
  largeur: 4000,
  hauteur: 4500,
  allege: 0,
  ...o,
});

/** Diagonales construites qui passent devant le vide d'une ouverture posée, relevées sur le modèle. */
function devant(p: ProjectParams): string[] {
  const L = buildingLength(p.grid);
  const plan = { 'long-pan-gauche': 0, 'long-pan-droit': p.grid.span, 'pignon-ouest': 0, 'pignon-est': L };
  const diagonales = buildProject(p).members.filter((m) => m.role === 'contreventement');
  return ouverturesValides(p).flatMap((o) => {
    const [long, travers] = o.face.startsWith('long-pan') ? (['x', 'y'] as const) : (['y', 'x'] as const);
    const dansLePlan = (m: Member): boolean => [m.start, m.end].every((q) => Math.abs(q[travers] - plan[o.face]) < 300);
    return diagonales.filter(dansLePlan).flatMap((m) => {
      const r = getProfile(m.profileId).h / 2;
      for (let i = 0; i <= 400; i += 1) {
        const t = i / 400;
        const u = m.start[long] + t * (m.end[long] - m.start[long]);
        const z = m.start.z + t * (m.end.z - m.start.z);
        if (u > o.position - r && u < o.position + o.largeur + r && z > o.allege - r && z < o.allege + o.hauteur + r) return [`${m.id} devant ${o.id}`];
      }
      return [];
    });
  });
}
const signalees = (p: ProjectParams): string[] => controler(p).filter((i) => rubriqueDe(i.path) === 'Ouvertures').map((i) => i.message);

describe('palées au placement automatique', () => {
  it('restent aux deux bouts du bâtiment quand rien ne les gêne', () => {
    expect(traveesDePalee(DEFAULT_PROJECT)).toEqual([0, 4]);
  });

  it('laissent la travée d’un portail et prennent la plus proche', () => {
    const p = avec([portail(0)]);
    expect(traveesDePalee(p)).toEqual([1, 4]);
    expect(devant(p)).toEqual([]);
    expect(signalees(p)).toEqual([]);
  });

  it('laissent libre un portail où qu’il soit, sur l’un ou l’autre long pan', () => {
    for (const face of ['long-pan-gauche', 'long-pan-droit'] as const) {
      for (let t = 0; t < 5; t += 1) {
        const p = avec([portail(t, { face })]);
        expect(devant(p), `${face}, travée ${t + 1}`).toEqual([]);
        expect(traveesDePalee(p), `${face}, travée ${t + 1}`).toHaveLength(2);
      }
    }
  });

  it('ne bougent pas pour une porte qui passe sous la croix', () => {
    const p = avec([portail(0, { type: 'porte', position: 2400, largeur: 1200, hauteur: 2100 })]);
    expect(traveesDePalee(p)).toEqual([0, 4]);
    expect(devant(p)).toEqual([]);
  });

  it('évitent aussi les châssis tant qu’une travée est libre, sans céder un passage pour eux', () => {
    const chassis = (t: number): Ouverture => portail(t, { type: 'chassis', hauteur: 2000, allege: 1500 });
    expect(traveesDePalee(avec([chassis(0)]))).toEqual([1, 4]);
    // Un châssis dans chaque travée, un portail dans la première : la croix passe derrière une vitre, pas dans le passage.
    expect(traveesDePalee(avec([portail(0), chassis(1), chassis(2), chassis(3), chassis(4)]))).toEqual([1, 4]);
  });

  it('tiennent les pieds là où elles sont', () => {
    const p = avec([portail(0)]);
    const q = intensities(p.loads, poidsMort(p, buildProject(p)));
    expect(reactionsDePalees(p, q).map((r) => r.pieds.join('-'))).toEqual(['A2-A3', 'B2-B3', 'A5-A6', 'B5-B6']);
  });
});

describe('palée en travers d’un passage', () => {
  it('se signale quand la main l’a posée là, avec une travée libre', () => {
    const p = avec([portail(0)], (q) => (q.bracing.wall.bays = [0, 4]));
    expect(traveesDePalee(p)).toEqual([0, 4]);
    expect(devant(p).length).toBeGreaterThan(0);
    expect(signalees(p)).toHaveLength(1);
    expect(signalees(p)[0]).toMatch(/^Ouverture OU1 : la palée de stabilité de la travée 1 passe devant\. .*travée 2/);
  });

  it('ne se signale plus une fois effacée ou écartée à la main', () => {
    const barre = avec([portail(0)], (q) => (q.bracing.wall.bays = [0, 4]));
    const ids = devant(barre).map((x) => x.split(' ')[0] as string);
    const avecFiche = (fiche: RetoucheDeBarre): ProjectParams => ({
      ...barre,
      retouches3d: { ...barre.retouches3d, barres: Object.fromEntries(ids.map((id) => [id, fiche])) },
    });
    expect(signalees(avecFiche({ efface: true }))).toEqual([]);
    const ecart = { x: 0, y: -1000, z: 0 };
    expect(signalees(avecFiche({ debut: ecart, fin: ecart }))).toEqual([]);
    expect(signalees(avecFiche({ nuance: 'S355' }))).toHaveLength(1);
  });

  it('se signale quand aucune travée n’est libre', () => {
    const p = avec([0, 1, 2, 3, 4].map((t) => portail(t)));
    expect(traveesDePalee(p)).toEqual([0, 4]);
    expect(signalees(p)).toHaveLength(2);
    for (const m of signalees(p)) expect(m).toContain('aucune travée n’est libre des deux côtés');
  });

  it('se signale en pignon, où la croix tient les mailles de rive', () => {
    const enPignon = (position: number): Ouverture => portail(0, { face: 'pignon-ouest', position, hauteur: 4000 });
    const p = avec([enPignon(500)]);
    expect(devant(p).length).toBeGreaterThan(0);
    expect(signalees(p)).toHaveLength(1);
    expect(signalees(p)[0]).toMatch(/^Ouverture OU1 : le contreventement de pignon passe devant\./);
    // Entre les potelets du milieu, rien ne passe.
    expect(signalees(avec([enPignon(5500)]))).toEqual([]);
  });
});
