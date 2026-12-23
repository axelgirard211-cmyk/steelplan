import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { valoriser } from '../../bom/valorisation';
import { buildProject } from '../../build/buildProject';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { appliquerVariante, figer, mettreDeCote, passerA, SOLUTION_DE_DEPART, variantesDe } from '../../model/etats';
import { buildingLength } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { isValid, validateProject } from '../../model/validate';
import { bilan, hauteurLibre } from '../bilan';
import { proposer, scenarios, type IdScenario } from '../scenarios';

const D = DEFAULT_PROJECT;
const gabarit = (id: string): ProjectParams => TEMPLATES.find((t) => t.id === id)!.build();

describe('bilan d’un état', () => {
  it('dit les mêmes chiffres que la nomenclature et le chiffrage', () => {
    const b = bilan(D);
    const model = buildProject(D);
    const bom = buildBom(D, model);
    expect(b.erreurs).toEqual([]);
    expect(b.masseKg).toBe(bom.totals.massSteel);
    expect(b.pieces).toBe(bom.totals.pieceCount);
    expect(b.prix).toBe(valoriser(bom, D.finition, D.prix).total);
    expect(b.ossature).toBe('Portique à âme pleine, pieds articulés');
    expect(b.trame).toBe('5 travées de 6,00 m');
  });

  it('mesure la hauteur libre sous le jarret, sous la traverse ou sous l’entrait', () => {
    // Égout à 6 m, 700 mm au genou en suivant la pente : le jarret pend à 5,50 m.
    const avec = hauteurLibre(buildProject(D));
    expect(avec).toBeGreaterThan(5450);
    expect(avec).toBeLessThan(5550);
    // Sans jarret, c'est la semelle basse de l'IPE 360 au poteau : 180 mm sous l'axe.
    const sans = hauteurLibre(buildProject({ ...D, frame: { ...D.frame, haunch: { ...D.frame.haunch, enabled: false } } }));
    expect(sans).toBeGreaterThan(avec);
    expect(sans).toBeLessThan(6000);
    // Sous une ferme, l'entrait : égout moins hauteur à l'appui, moins l'aile de la cornière.
    const f = gabarit('ferme-treillis');
    const entrait = f.grid.eaveHeight - f.truss.heightAtSupport;
    const libre = hauteurLibre(buildProject(f));
    expect(libre).toBeLessThan(entrait);
    expect(libre).toBeGreaterThan(entrait - 100);
  });

  it('rend aux massifs un moment seulement si les pieds sont encastrés', () => {
    const articule = bilan(D).appuis;
    const encastre = bilan({ ...D, frame: { ...D.frame, baseFixity: 'encastre' } }).appuis;
    expect(articule.moment).toBeCloseTo(0, 6);
    expect(encastre.moment).toBeGreaterThan(50);
    expect(articule.compression).toBeGreaterThan(articule.soulevement);
  });

  it('dit pourquoi un état ne se construit pas, au lieu d’échouer', () => {
    const b = bilan({ ...D, grid: { ...D.grid, span: 0 } });
    expect(b.erreurs.length).toBeGreaterThan(0);
    expect(b.prix).toBe(0);
  });
});

describe('variantes proposées', () => {
  it('propose l’autre solution : ferme sur un portique, portique sur une ferme', () => {
    const noms = (p: ProjectParams): string[] => scenarios(p).map((s) => s.nom);
    expect(noms(D)).toEqual([
      'Au plus juste',
      'Ossature en S355',
      'Ferme treillis',
      'Pieds encastrés',
      'Pannes Z',
      '4 travées de 7,50 m',
      '6 travées de 5,00 m',
    ]);
    // Une ferme sur rotules ne tient pas : les pieds ne s'y comparent pas.
    expect(noms(gabarit('ferme-treillis'))).not.toContain('Pieds articulés');
    expect(noms(gabarit('ferme-treillis'))).toContain('Portique à âme pleine');
  });

  it('part toujours d’un projet constructible, sur tous les gabarits', () => {
    for (const t of TEMPLATES) {
      for (const s of scenarios(t.build())) {
        expect(s.empechement, `${t.id} — ${s.nom}`).toBe('');
        expect(isValid(validateProject(s.depart)), `${t.id} — ${s.nom}`).toBe(true);
      }
    }
  });

  it('garde la longueur du bâtiment quand la trame change', () => {
    for (const id of ['travees-plus', 'travees-moins'] as const) {
      const s = scenarios(D).find((x) => x.id === id)!;
      expect(buildingLength(s.depart.grid)).toBeCloseTo(buildingLength(D.grid), -1);
    }
    // Une travée contreventée à la main suit son rang ; la dernière reste la dernière.
    const p: ProjectParams = { ...D, bracing: { ...D.bracing, wall: { ...D.bracing.wall, bays: [0, 4] } } };
    const plus = scenarios(p).find((x) => x.id === 'travees-plus')!;
    expect(plus.depart.bracing.wall.bays).toEqual([0, 5]);
  });

  it('dit pourquoi une variante ne se propose pas', () => {
    // Un portail calé entre deux poteaux se retrouve devant l'un d'eux quand la trame bouge.
    const p: ProjectParams = {
      ...D,
      ouvertures: {
        ...D.ouvertures,
        enabled: true,
        items: [{ id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 12500, largeur: 5000, hauteur: 4000, allege: 0 }],
      },
    };
    const s = scenarios(p).find((x) => x.id === 'travees-moins')!;
    expect(s.empechement).toMatch(/^Portail P1 : rencontre le poteau de la file 3/);
    expect(() => proposer(p, 'travees-moins')).toThrow(s.empechement);
    // Les autres variantes gardent leurs poteaux : le portail y passe toujours.
    expect(scenarios(p).find((x) => x.id === 'nuance')!.empechement).toBe('');
  });

  it('rend des variantes qui tiennent, comparables entre elles', () => {
    /*
     * ⚠ Une variante non dimensionnée compare un ouvrage à une ébauche. Chacune
     * doit sortir vérifiée, assemblages compris, et changer ce qu'elle annonce.
     */
    const tenir = (id: IdScenario): ProjectParams => {
      const v = proposer(D, id);
      const b = bilan(v.projet);
      expect(v.reserves, id).toEqual([]);
      expect(b.enDefaut, id).toBe(0);
      expect(b.horsDomaine, id).toBe(false);
      return v.projet;
    };
    const juste = bilan(tenir('juste'));
    expect(juste.masseKg).toBeLessThan(bilan(D).masseKg);

    const ferme = tenir('ossature');
    expect(ferme.truss.enabled).toBe(true);
    const f = bilan(ferme);
    // Ce que tout charpentier sait d'une ferme de 20 m : moins d'acier, moins de hauteur.
    expect(f.masseKg).toBeLessThan(juste.masseKg);
    expect(f.hauteurLibre).toBeLessThan(juste.hauteurLibre);
    expect(f.pieces).toBeGreaterThan(juste.pieces);

    const z = tenir('pannes');
    expect(z.secondary.purlins.profile).toMatch(/^Z /);
    expect(bilan(z).prix).toBeLessThan(juste.prix);
  });
});

describe('variante appliquée à l’affaire en cours', () => {
  it('reprend l’ouvrage de la variante, et garde le client, le site, la neige et les prix du jour', () => {
    const ferme: ProjectParams = {
      ...D,
      variante: 'Ferme',
      frame: { ...D.frame, enabled: false, baseFixity: 'encastre' },
      truss: { ...D.truss, enabled: true },
      prix: { ...D.prix, boulon: 9 },
      meta: { ...D.meta, client: 'Ancien client' },
      site: { ...D.site, altitude: 900 },
      loads: { ...D.loads, loads: { ...D.loads.loads, neige: 3, permanent: 0.35 } },
    };
    const etat = figer(ferme, 'variante', 'Ferme', '2026-12-22');
    const courant: ProjectParams = { ...D, meta: { ...D.meta, client: 'Client du jour' }, etats: [etat] };
    const p = appliquerVariante(courant, etat);
    expect(p.truss.enabled).toBe(true);
    expect(p.variante).toBe('Ferme');
    expect(p.prix).toBe(courant.prix);
    expect(p.meta).toBe(courant.meta);
    expect(p.site).toBe(courant.site);
    expect(p.etats).toBe(courant.etats);
    // La neige est celle du site ; le poids de la couverture, celui de la variante.
    expect(p.loads.loads.neige).toBe(D.loads.loads.neige);
    expect(p.loads.loads.permanent).toBe(0.35);
  });

  it('échange les places : celle que l’on quitte est gardée, sous son nom', () => {
    const z: ProjectParams = { ...D, secondary: { ...D.secondary, purlins: { ...D.secondary.purlins, profile: 'Z 200x2.0' } } };
    const p = mettreDeCote(D, 'Pannes Z', '2026-12-22', z);
    const id = p.etats[0]!.id;
    const enZ = passerA(p, id, '2026-12-23');
    expect(enZ.variante).toBe('Pannes Z');
    expect(enZ.secondary.purlins.profile).toBe('Z 200x2.0');
    expect(variantesDe(enZ).map((e) => e.nom)).toEqual([SOLUTION_DE_DEPART]);
    // Et retour : on retrouve l'ouvrage de départ, et la variante à sa place.
    const retour = passerA(enZ, id, '2026-12-24');
    expect(retour.secondary).toEqual(D.secondary);
    expect(variantesDe(retour).map((e) => e.nom)).toEqual(['Pannes Z']);
  });

  it('ne donne jamais deux fois le même nom', () => {
    let p = mettreDeCote(D, 'Essai', '2026-12-22');
    p = mettreDeCote(p, 'Essai', '2026-12-22');
    expect(variantesDe(p).map((e) => e.nom)).toEqual(['Essai', 'Essai (2)']);
    expect(new Set(p.etats.map((e) => e.id)).size).toBe(2);
    // Une copie ne contient pas les autres copies.
    for (const e of p.etats) expect(e.projet).not.toHaveProperty('etats');
  });
});
