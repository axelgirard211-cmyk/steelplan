import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { valoriser } from '../../bom/valorisation';
import { buildProject } from '../../build/buildProject';
import { effacer } from '../../edition3d/effacer';
import { piecesDe } from '../../edition3d/lexique';
import { changer } from '../../edition3d/proprietes';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { appliquerVariante, figer, mettreDeCote, passerA, SOLUTION_DE_DEPART, variantesDe } from '../../model/etats';
import { buildingLength } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { isValid, validateProject } from '../../model/validate';
import { bilan } from '../bilan';
import { coupDoeil } from '../coupDoeil';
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

  it('donne la hauteur libre du bâtiment construit', () => {
    // La platine du genou descend sous le jarret : c'est elle qui arrête le camion.
    expect(bilan(D).hauteurLibre).toBe(5460);
    expect(bilan(gabarit('ferme-treillis')).hauteurLibre).toBe(4571);
  });

  it('rend aux massifs un moment seulement si les pieds sont encastrés', () => {
    const articule = bilan(D).appuis;
    const encastre = bilan({ ...D, frame: { ...D.frame, baseFixity: 'encastre' } }).appuis;
    expect(articule.moment).toBeCloseTo(0, 6);
    expect(encastre.moment).toBeGreaterThan(50);
    expect(articule.compression).toBeGreaterThan(articule.soulevement);
  });

  it('nomme les profils posés, ceux de la main compris', () => {
    const nomme = (p: ProjectParams): Record<string, string> => Object.fromEntries(bilan(p).profils.map((x) => [x.nom, x.valeur]));
    expect(nomme(D)).toEqual({ Poteaux: 'IPE 400 S235', Traverses: 'IPE 360 S235', Pannes: 'IPE 160 S235', Lisses: 'UPE 160 S235' });
    expect(nomme(gabarit('ferme-treillis'))).toMatchObject({ Membrures: '2 L 120x120x12 / 2 L 100x100x10 S235', Treillis: '2 L 100x100x10 / 2 L 70x70x7 S235' });
    // ⚠ Une variante dont la main avait renforcé un poteau portait les mêmes profils que l'autre.
    const m = buildProject(D);
    const [un, deux] = m.members.filter((b) => b.role === 'poteau').map((b) => b.id) as [string, string];
    expect(nomme({ ...D, ...changer(D, m, [un, deux], { profil: 'HEA 300' }) }).Poteaux).toBe('IPE 400, HEA 300 S235');
    expect(nomme({ ...D, ...changer(D, m, [un], { nuance: 'S355' }) }).Poteaux).toBe('IPE 400 S235, IPE 400 S355');
    expect(nomme({ ...D, ...effacer(D, m, piecesDe(m)) })).toEqual({});
  });

  it('distingue un taux de zéro d’une charpente où rien n’est vérifié', () => {
    // ⚠ Effacée, elle s'annonçait « vérifiée, taux 0,00 ».
    const m = buildProject(D);
    const vide = { ...D, ...effacer(D, m, piecesDe(m)) };
    const libre: ProjectParams = { ...vide, freeMembers: [{ id: 'L1', profile: 'HEA 200', grade: 'S235', start: v3(0, 0, 0), end: v3(0, 0, 4000), rotation: 0, label: '' }] };
    expect(bilan(D).sansTaux).toBe(false);
    expect(coupDoeil(D).sansTaux).toBe(false);
    for (const [p, pieces] of [[vide, 0], [libre, 1]] as const) {
      expect(bilan(p)).toMatchObject({ sansTaux: true, enDefaut: 0, pieces, erreurs: [] });
      expect(coupDoeil(p)).toMatchObject({ sansTaux: true, tauxMax: 0, tombent: 0 });
    }
  });

  it('nomme les profils des pignons quand ils ont les leurs', () => {
    const profils = (p: ProjectParams): string[] => bilan(p).profils.filter((x) => ['Poteaux', 'Traverses'].includes(x.nom)).map((x) => x.valeur);
    const frame = { ...D.frame, columnProfile: 'HEB 300', rafterProfile: 'IPE 360', gableColumnProfile: 'IPE 300', gableRafterProfile: 'IPE 270' };
    expect(profils({ ...D, frame })).toEqual(['HEB 300 S235', 'IPE 360 S235']);
    const distinct = { ...D, frame: { ...frame, distinctGableFrame: true } };
    expect(profils(distinct)).toEqual(['HEB 300, IPE 300 S235', 'IPE 360, IPE 270 S235']);
    // Des poteaux de même profil partout ne se répètent pas.
    expect(profils({ ...distinct, frame: { ...distinct.frame, gableColumnProfile: 'HEB 300' } })).toEqual(['HEB 300 S235', 'IPE 360, IPE 270 S235']);
    expect(profils({ ...distinct, grid: { ...distinct.grid, nBays: 1 } })).toEqual(['HEB 300 S235', 'IPE 360 S235']);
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

  it('part aussi d’un projet constructible quand les pignons ont leurs profils', () => {
    // ⚠ La ferme se posait sur des HEA 200 entre des pignons restés en IPE 400 : « Poteau de pignon
    // de hauteur différente », et la variante ne se proposait plus.
    for (const t of TEMPLATES) {
      const p = t.build();
      const distinct: ProjectParams = {
        ...p,
        frame: { ...p.frame, distinctGableFrame: true, gableColumnProfile: p.frame.columnProfile, gableRafterProfile: p.frame.rafterProfile },
      };
      expect(isValid(validateProject(distinct)), t.id).toBe(true);
      for (const s of scenarios(distinct)) expect(s.empechement, `${t.id} — ${s.nom}`).toBe('');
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
