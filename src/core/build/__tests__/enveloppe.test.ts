import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { memberFrame } from '../../geometry/member';
import { add, cross, dot, length, scale, sub, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { buildingLength } from '../../model/grid';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { buildProject } from '../buildProject';
import { buildEnveloppe, facadesBardees, hauteurDuPan, type PanneauEnveloppe } from '../enveloppe';

const PORTAIL: Ouverture = { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 };
const CHASSIS: Ouverture = { id: 'F1', face: 'pignon-ouest', type: 'chassis', position: 6000, largeur: 2000, hauteur: 1500, allege: 2000 };

function avec(patch: Partial<ProjectParams>): ProjectParams {
  return { ...DEFAULT_PROJECT, ...patch };
}
const PERCE = avec({ ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items: [PORTAIL, CHASSIS] } });
const DISSYMETRIQUE = avec({ grid: { ...DEFAULT_PROJECT.grid, asymmetric: true, slope: 8, slopeRight: 20 } });
/** Tous les gabarits, plus les cas qui font mal : percé, dissymétrique. */
const CAS: [string, ProjectParams][] = [
  ...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]),
  ['percé', PERCE],
  ['dissymétrique', DISSYMETRIQUE],
];

const pan = (p: ProjectParams, id: PanneauEnveloppe['id']): PanneauEnveloppe => {
  const x = buildEnveloppe(p).find((y) => y.id === id);
  if (!x) throw new Error(`pan absent : ${id}`);
  return x;
};

/** Vecteur aire d'un contour 3D (Newell) : sa norme est l'aire, son sens la normale. */
function vecteurAire(c: readonly Vec3[]): Vec3 {
  let s: Vec3 = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < c.length; i++) s = add(s, cross(c[i] as Vec3, c[(i + 1) % c.length] as Vec3));
  return scale(s, 0.5);
}

describe('géométrie de l’enveloppe', () => {
  it.each(CAS)('%s : contours plans, tournant dans le sens direct vu de l’extérieur', (_nom, p) => {
    const pans = buildEnveloppe(p);
    expect(pans.length).toBeGreaterThan(0);
    for (const x of pans) {
      expect(length(x.normale)).toBeCloseTo(1, 9);
      expect(Math.abs(dot(x.ondes, x.normale))).toBeLessThan(1e-9);
      expect(Math.abs(dot(x.pose, x.ondes))).toBeLessThan(1e-9);
      for (const q of [...x.contour, ...x.trous.flat()]) {
        expect(Math.abs(dot(sub(q, x.origine), x.normale)), `${x.id} : point hors du plan`).toBeLessThan(1e-6);
      }
      // L'aire du contour, trous retirés, EST la surface nette ; le sens donne la normale.
      const a = vecteurAire(x.contour);
      expect(dot(a, x.normale)).toBeGreaterThan(0);
      const trous = x.trous.reduce((s, t) => s + length(vecteurAire(t)), 0);
      expect((length(a) - trous) / 1e6).toBeCloseTo(x.surfaceNette, 6);
    }
  });

  it.each(CAS)('%s : la normale sort du bâtiment', (_nom, p) => {
    const centre: Vec3 = { x: buildingLength(p.grid) / 2, y: p.grid.span / 2, z: p.grid.eaveHeight / 2 };
    for (const x of buildEnveloppe(p)) expect(dot(sub(x.origine, centre), x.normale), x.id).toBeGreaterThan(0);
  });

  it.each(CAS)('%s : la couverture repose exactement sur le dessus des pannes', (_nom, p) => {
    /*
     * ⚠ Le contrôle qui compte : il compare le plan de couverture aux pannes
     * CONSTRUITES, non aux paramètres. Le demi-profil est pris suivant la
     * normale : c'est la semelle supérieure qui touche le bac.
     */
    const pannes = buildProject(p).members.filter((m) => m.role === 'panne');
    if (pannes.length === 0) return;
    for (const v of buildEnveloppe(p).filter((x) => x.nature === 'couverture')) {
      const siennes = pannes.filter((m) => (p.grid.roofType === 'monopente' ? true : v.id === 'versant-gauche' ? m.start.y < p.grid.span / 2 : m.start.y > p.grid.span / 2));
      // Le faîtage dissymétrique n'est pas à mi-portée : on ne garde que les pannes parallèles au versant.
      const paralleles = siennes.filter((m) => Math.abs(Math.abs(dot(memberFrame(m).az, v.normale)) - 1) < 1e-6);
      expect(paralleles.length).toBeGreaterThan(0);
      for (const m of paralleles) {
        const h = getProfile(m.profileId).h;
        expect(dot(sub(m.start, v.origine), v.normale) + h / 2, `${m.mark}`).toBeCloseTo(0, 3);
      }
    }
  });

  it.each(CAS)('%s : le bardage s’appuie exactement sur le dos des lisses', (_nom, p) => {
    const lisses = buildProject(p).members.filter((m) => m.role === 'lisse');
    for (const f of buildEnveloppe(p).filter((x) => x.nature === 'bardage')) {
      const siennes = lisses.filter((m) => {
        const axe = memberFrame(m).ax;
        return Math.abs(Math.abs(dot(axe, f.pose)) - 1) < 1e-6 && Math.abs(dot(sub(m.start, f.origine), f.normale)) < 1000;
      });
      expect(siennes.length, f.id).toBeGreaterThan(0);
      for (const m of siennes) {
        expect(dot(sub(m.start, f.origine), f.normale) + getProfile(m.profileId).h / 2, `${f.id} ${m.mark}`).toBeCloseTo(0, 3);
      }
    }
  });

  it.each(CAS)('%s : le pignon monte jusqu’à la sous-face de la couverture', (_nom, p) => {
    const pans = buildEnveloppe(p);
    const versants = pans.filter((x) => x.nature === 'couverture');
    for (const f of pans.filter((x) => x.nature === 'bardage')) {
      for (const [s, v] of f.haut) {
        const q = add(f.origine, add(scale(f.pose, s), scale(f.ondes, v)));
        // Le point haut est dans le plan d'au moins un versant.
        const ecart = Math.min(...versants.map((x) => Math.abs(dot(sub(q, x.origine), x.normale))));
        expect(ecart, `${f.id} en s = ${s.toFixed(0)}`).toBeLessThan(1e-6);
      }
    }
  });

  it.each(CAS)('%s : la couverture se projette au sol sur l’emprise, débords compris', (_nom, p) => {
    const versants = buildEnveloppe(p).filter((x) => x.nature === 'couverture');
    const projetee = versants.reduce((s, x) => s + x.surfaceBrute * x.normale.z, 0);
    const ys = versants.flatMap((x) => x.contour.map((q) => q.y));
    const largeur = (versants[0] as PanneauEnveloppe).largeur;
    expect(projetee).toBeCloseTo((largeur * (Math.max(...ys) - Math.min(...ys))) / 1e6, 6);
  });

  it('porte les pannes à leur cote réelle depuis l’égout, dans l’ordre du rampant', () => {
    const v = pan(DEFAULT_PROJECT, 'versant-gauche');
    const rampant = hauteurDuPan(v, 0);
    expect(v.appuis.length).toBeGreaterThan(3);
    for (const a of v.appuis) {
      expect(a).toBeGreaterThan(0);
      expect(a).toBeLessThan(rampant);
    }
    const M = buildProject(DEFAULT_PROJECT);
    const attendus = [...new Set(M.members.filter((m) => m.role === 'panne' && m.start.y < DEFAULT_PROJECT.grid.span / 2).map((m) => dot(sub(m.start, v.origine), v.ondes).toFixed(1)))];
    const obtenus = v.appuis.map((a) => a.toFixed(1));
    for (const a of attendus) expect(obtenus).toContain(a);
  });

  it('encoche le contour au droit d’un portail et perce un trou pour un châssis', () => {
    const plein = pan(DEFAULT_PROJECT, 'long-pan-gauche');
    const perce = pan(PERCE, 'long-pan-gauche');
    expect(perce.contour).toHaveLength(plein.contour.length + 4);
    expect(perce.trous).toHaveLength(0);
    // 4,00 m × 4,50 m, moins les 900 mm sous le bardage : il part à 1 000 − 100 mm du sol.
    expect(plein.surfaceNette - perce.surfaceNette).toBeCloseTo(4 * (4.5 - 0.9), 6);

    const pignon = pan(PERCE, 'pignon-ouest');
    expect(pignon.trous).toHaveLength(1);
    expect(pignon.surfaceBrute - pignon.surfaceNette).toBeCloseTo(2 * 1.5, 6);
  });

  it('ne barde que les façades cochées et pourvues de lisses', () => {
    const b = DEFAULT_PROJECT.enveloppe.bardage;
    const sans = (patch: Partial<typeof b>): ProjectParams => avec({ enveloppe: { ...DEFAULT_PROJECT.enveloppe, bardage: { ...b, ...patch } } });
    expect(facadesBardees(DEFAULT_PROJECT)).toHaveLength(4);
    expect(facadesBardees(sans({ longPanDroit: false }))).toEqual(['long-pan-gauche', 'pignon-ouest', 'pignon-est']);
    expect(facadesBardees(sans({ enabled: false }))).toEqual([]);
    const s = DEFAULT_PROJECT.secondary;
    expect(facadesBardees(avec({ secondary: { ...s, rails: { ...s.rails, enabled: false } } }))).toEqual([]);
    expect(facadesBardees(avec({ secondary: { ...s, rails: { ...s.rails, onGables: false } } }))).toEqual(['long-pan-gauche', 'long-pan-droit']);
  });
});
