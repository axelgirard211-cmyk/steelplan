import { describe, expect, it } from 'vitest';
import { buildEnveloppe, hauteurDuPan, type PanneauEnveloppe } from '../../build/enveloppe';
import { buildProject } from '../../build/buildProject';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { systemeEnveloppe, type SystemeEnveloppeId } from '../../model/enveloppe';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { validateProject } from '../../model/validate';
import { enveloppeToCsv } from '../csv';
import { buildBom } from '../index';
import { calepiner, enveloppeBom, type ElementEnveloppe } from '../enveloppe';
import { GRILLE_PAR_DEFAUT, valoriser } from '../valorisation';

const PORTAIL: Ouverture = { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 };
const PORTE: Ouverture = { id: 'P2', face: 'long-pan-droit', type: 'porte', position: 1500, largeur: 1000, hauteur: 2100, allege: 0 };
const CHASSIS: Ouverture = { id: 'F1', face: 'pignon-ouest', type: 'chassis', position: 6000, largeur: 2000, hauteur: 1500, allege: 2000 };
const PERCE: ProjectParams = {
  ...DEFAULT_PROJECT,
  ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items: [PORTAIL, PORTE, CHASSIS] },
};
const CAS: [string, ProjectParams][] = [...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]), ['percé', PERCE]];

/** L'élément couvre-t-il le point ? Il s'arrête au bord du pan. */
const couvre = (pan: PanneauEnveloppe, e: Pick<ElementEnveloppe, 's0' | 's1' | 'v0' | 'v1'>, s: number, v: number): boolean =>
  s >= e.s0 && s <= e.s1 && v >= e.v0 && v <= Math.min(e.v1, hauteurDuPan(pan, s));

describe('calepinage de l’enveloppe', () => {
  it.each(CAS)('%s : chaque point d’un pan est couvert, et par un seul élément hors recouvrement', (_nom, p) => {
    const e = enveloppeBom(p);
    for (const pan of e.pans) {
      const poses = e.poses.filter((x) => x.pan === pan.id);
      const sys = e.lots.find((l) => l.nature === pan.nature)?.systeme;
      if (!sys) throw new Error('lot absent');
      // Balayage au pas irrationnel : jamais pile sur un bord d'élément.
      for (let s = 37.3; s < pan.largeur; s += 411.7) {
        for (let v = 23.9; v < hauteurDuPan(pan, s) - 1; v += 317.3) {
          if (pan.percements.some((t) => s > t.s0 && s < t.s1 && v > t.v0 && v < t.v1)) continue;
          const n = poses.filter((x) => couvre(pan, x, s, v)).length;
          expect(n, `${pan.id} (${s.toFixed(0)} ; ${v.toFixed(0)})`).toBeGreaterThanOrEqual(1);
          expect(n, `${pan.id} (${s.toFixed(0)} ; ${v.toFixed(0)})`).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it('commande des largeurs entières : 31 bacs par versant sur le hangar par défaut', () => {
    /*
     * À la main : 5 travées de 6 m = 30 000 mm d'axe en axe. De chaque côté, la
     * couverture recouvre le bardage de pignon : demi-poteau, lisse, bac. Le
     * versant dépasse 30 m d'un peu plus d'un demi-mètre : 31 largeurs de 1 m.
     */
    const e = enveloppeBom(DEFAULT_PROJECT);
    const versant = e.pans.find((x) => x.id === 'versant-gauche') as PanneauEnveloppe;
    expect(versant.largeur).toBeGreaterThan(30000);
    expect(versant.largeur).toBeLessThanOrEqual(31000);
    const c = e.elements.filter((l) => l.nature === 'couverture');
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ repere: 'C1', nombre: 62, emplacements: 'Versant gauche, Versant droit' });
    expect(c[0]?.surface).toBeCloseTo((62 * (c[0]?.longueur ?? 0)) / 1000, 6);
    // La longueur commandée couvre le rampant, au centimètre supérieur.
    const rampant = hauteurDuPan(versant, 0);
    expect(c[0]?.longueur).toBeGreaterThanOrEqual(rampant);
    expect((c[0]?.longueur ?? 0) - rampant).toBeLessThan(10);
  });

  it.each(CAS)('%s : la commande couvre la surface posée, sans la dépasser de plus d’un tiers', (_nom, p) => {
    for (const l of enveloppeBom(p).lots) {
      expect(l.surfacePosee).toBeLessThanOrEqual(l.surfaceBrute + 1e-9);
      expect(l.surfaceCommandee).toBeGreaterThanOrEqual(l.surfacePosee);
      expect(l.surfaceCommandee, l.nature).toBeLessThan(l.surfaceBrute * 1.34);
      expect(l.masse).toBeCloseTo(l.surfaceCommandee * l.systeme.masse, 6);
    }
  });

  it('coupe un rampant trop long SUR UNE PANNE, avec son recouvrement', () => {
    const large: ProjectParams = { ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, span: 40000 } };
    const versant = buildEnveloppe(large).find((x) => x.id === 'versant-gauche') as PanneauEnveloppe;
    const sys = systemeEnveloppe('bac-63');
    const colonne = calepiner(versant, sys).filter((x) => x.s0 === 0).sort((a, b) => a.v0 - b.v0);
    expect(colonne.length).toBe(2);
    for (const x of colonne) expect(x.longueur).toBeLessThanOrEqual(sys.longueurMax);
    const [bas, haut] = colonne as [(typeof colonne)[0], (typeof colonne)[0]];
    // L'élément du haut part d'une panne ; celui du bas la dépasse du recouvrement.
    expect(versant.appuis.some((a) => Math.abs(a.v - haut.v0) < 1e-6)).toBe(true);
    expect(bas.v1 - haut.v0).toBeCloseTo(sys.recouvrement, 6);
  });

  it('réduit à l’imposte les éléments pris entiers dans un portail', () => {
    const e = enveloppeBom(PERCE);
    const pan = e.pans.find((x) => x.id === 'long-pan-gauche') as PanneauEnveloppe;
    const t = pan.percements[0]!;
    const dedans = e.poses.filter((x) => x.pan === pan.id && x.s0 >= t.s0 - 1 && x.s1 <= t.s1 + 1);
    expect(dedans.length).toBeGreaterThanOrEqual(2);
    for (const x of dedans) expect(x.v0).toBeCloseTo(t.v1, 6);
  });

  it('compte les façonnés au mètre, et l’angle seulement entre deux façades bardées', () => {
    const e = enveloppeBom(DEFAULT_PROJECT);
    const v = e.pans.find((x) => x.id === 'versant-gauche') as PanneauEnveloppe;
    const f = (d: string) => e.faconnes.find((x) => x.designation === d);
    expect(f('Faîtière double pente')?.metres).toBeCloseTo(v.largeur / 1000, 6);
    // Quatre rives : deux versants, deux pignons.
    expect(f('Rive de pignon')?.metres).toBeCloseTo((4 * hauteurDuPan(v, 0)) / 1000, 6);
    // Pièces de 3 m recouvertes de 100 : n pièces couvrent 2,9·n + 0,1 m.
    const n = f('Faîtière double pente')?.pieces ?? 0;
    expect(2.9 * n + 0.1).toBeGreaterThanOrEqual(v.largeur / 1000);
    expect(2.9 * (n - 1) + 0.1).toBeLessThan(v.largeur / 1000);

    const lp = e.pans.find((x) => x.id === 'long-pan-gauche') as PanneauEnveloppe;
    expect(f('Angle sortant')?.metres).toBeCloseTo((4 * hauteurDuPan(lp, 0)) / 1000, 6);
    const b = DEFAULT_PROJECT.enveloppe.bardage;
    const ouvert = enveloppeBom({ ...DEFAULT_PROJECT, enveloppe: { ...DEFAULT_PROJECT.enveloppe, bardage: { ...b, pignonOuest: false, pignonEst: false } } });
    expect(ouvert.faconnes.some((x) => x.designation === 'Angle sortant')).toBe(false);
  });

  it('interrompt la bavette au droit des portes, pas sous un châssis', () => {
    const plein = enveloppeBom(DEFAULT_PROJECT).faconnes.find((x) => x.designation === 'Bavette de soubassement')?.metres ?? 0;
    const perce = enveloppeBom(PERCE).faconnes.find((x) => x.designation === 'Bavette de soubassement')?.metres ?? 0;
    expect(plein - perce).toBeCloseTo(4 + 1, 6);
  });

  it('pose trois vis par bac et par panne, et une descente tous les 20 m de gouttière', () => {
    const e = enveloppeBom(DEFAULT_PROJECT);
    const v = e.pans.find((x) => x.id === 'versant-gauche') as PanneauEnveloppe;
    const vis = e.fixations.find((x) => x.nature === 'couverture' && x.designation.startsWith('Vis autoperceuse'));
    expect(vis?.nombre).toBe(62 * v.appuis.length * 3);
    expect(e.gouttieres).toBeCloseTo((2 * v.largeur) / 1000, 6);
    // 30,5 m par égout : deux descentes chacun.
    expect(e.descentes).toBe(4);
  });

  it('visse le bardage sur chaque lisse qui passe derrière, et en tête', () => {
    const vis = (p: ProjectParams) => enveloppeBom(p).fixations.find((x) => x.nature === 'bardage' && x.designation.startsWith('Vis autoperceuse'))?.nombre;
    const b = DEFAULT_PROJECT.enveloppe.bardage;
    const facades = (patch: Partial<typeof b>, p = DEFAULT_PROJECT): ProjectParams => ({ ...p, enveloppe: { ...p.enveloppe, bardage: { ...b, longPanGauche: false, longPanDroit: false, pignonOuest: false, pignonEst: false, ...patch } } });
    // Long pan de 30 560 : 31 largeurs, quatre lisses et la tête. Le pied tient à la première, 100 mm plus haut.
    expect(vis(facades({ longPanGauche: true }))).toBe(31 * 5 * 3);
    // Pignon de 20 720 : 21 largeurs, quatre lisses et la tête ; une cinquième lisse derrière neuf d'entre
    // elles, et derrière une partie de deux autres, 640 et 360 mm sur 1 000.
    expect(vis(facades({ pignonOuest: true }))).toBe(21 * 5 * 3 + 9 * 3 + 2 + 2);
    /*
     * Portail de 7 à 11 m, soit de 7 280 à 11 280 sur le pan : trois largeurs y sont prises en entier. Elles
     * partent du linteau : vissées dessus, sur la lisse de tête et en rive, au lieu de cinq rangs. Les deux
     * entamées gardent les trois lisses coupées, derrière 200 et 640 mm de leur largeur : une vis et deux.
     */
    const portail: ProjectParams = { ...DEFAULT_PROJECT, ouvertures: { ...PERCE.ouvertures, items: [PORTAIL] } };
    expect(vis(facades({ longPanGauche: true }, portail))).toBe(26 * 5 * 3 + 3 * 3 * 3 + 2 * 2 * 3 + 3 * (1 + 2));
  });

  it('coupe un bardage trop haut sur une lisse qui le porte sur toute sa largeur', () => {
    // Pignon de 17 m : la lisse la plus haute sous 12 m ne court pas partout, coupée par un châssis à cheval.
    const haut: ProjectParams = {
      ...DEFAULT_PROJECT,
      grid: { ...DEFAULT_PROJECT.grid, eaveHeight: 15_000 },
      ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items: [{ ...CHASSIS, position: 6300, allege: 10_500, hauteur: 1000 }] },
    };
    const e = enveloppeBom(haut);
    const x = e.pans.find((y) => y.id === 'pignon-ouest')!;
    const coupes = e.poses.filter((q) => q.pan === x.id && q.v0 > 1 && !x.percements.some((t) => Math.abs(t.v1 - q.v0) < 1));
    expect(coupes.length).toBeGreaterThan(10);
    for (const q of coupes) {
      const porte = x.appuis.some((a) => Math.abs(a.v - q.v0) < 1 && a.s0 < q.s0 + 1 && a.s1 > q.s1 - 1);
      expect(porte, `coupe à ${q.v0.toFixed(0)}, de ${q.s0} à ${q.s1}`).toBe(true);
    }
  });

  it('donne la plus grande portée de chaque lot, à comparer à celle du fabricant', () => {
    const portee = (p: ProjectParams, n: 'couverture' | 'bardage') => enveloppeBom(p).lots.find((l) => l.nature === n)?.portee;
    // Pannes à 1 675 d'équerre au rampant, sauf la faîtière, posée d'aplomb : 35 mm de plus sous elle.
    expect(portee(DEFAULT_PROJECT, 'couverture')).toBeCloseTo(1710.4, 1);
    // Au long pan, de la dernière lisse à 5 020 jusqu'à la rive à 6 406 ; au pignon, le mur monte jusqu'au
    // premier potelet, où la tête du poteau d'angle ne laisse pas de place à une lisse de plus.
    const b = DEFAULT_PROJECT.enveloppe.bardage;
    const longsPans: ProjectParams = { ...DEFAULT_PROJECT, enveloppe: { ...DEFAULT_PROJECT.enveloppe, bardage: { ...b, pignonOuest: false, pignonEst: false } } };
    expect(portee(longsPans, 'bardage')).toBeCloseTo(6406 - 5020, 0);
    expect(portee(DEFAULT_PROJECT, 'bardage')).toBeCloseTo(6406 + 500 - 5020, 0);
    // Sous une ferme, rien ne porte de lisse au-dessus de l'entrait : la tôle du pignon fait le reste d'un trait.
    const ferme = TEMPLATES.find((t) => t.id === 'ferme-treillis')!.build();
    expect(portee(ferme, 'bardage')).toBeGreaterThan(3000);
  });

  it('regroupe les fermetures identiques', () => {
    const e = enveloppeBom({ ...PERCE, ouvertures: { ...PERCE.ouvertures, items: [PORTAIL, { ...PORTAIL, id: 'P9', position: 13000 }, PORTE] } });
    expect(e.fermetures).toEqual([
      { type: 'portail', designation: 'Portail', dimensions: '4 000 × 4 500', nombre: 2, surface: 36 },
      { type: 'porte', designation: 'Porte', dimensions: '1 000 × 2 100', nombre: 1, surface: 2.1 },
    ]);
  });
});

describe('chiffrage de l’enveloppe', () => {
  const M = buildProject(DEFAULT_PROJECT);
  const bom = buildBom(DEFAULT_PROJECT, M);
  const V = valoriser(bom, DEFAULT_PROJECT.finition);

  it('paie la fourniture sur la surface commandée et la pose sur la surface posée', () => {
    const lot = bom.enveloppe.lots.find((l) => l.nature === 'couverture')!;
    const ligne = (poste: string) => V.lignes.find((l) => l.poste === poste);
    expect(ligne('Bac 63/100 — fourniture')?.quantite).toBeCloseTo(lot.surfaceCommandee, 6);
    expect(ligne('Couverture — pose et fixations')?.montant).toBeCloseTo(lot.surfacePosee * GRILLE_PAR_DEFAUT.poseEnveloppe['bac-63'], 6);
    expect(V.parLot.couverture).toBeCloseTo(
      lot.surfaceCommandee * GRILLE_PAR_DEFAUT.enveloppe['bac-63'] + lot.surfacePosee * GRILLE_PAR_DEFAUT.poseEnveloppe['bac-63'] + lot.metresFaconnes * GRILLE_PAR_DEFAUT.faconnes,
      6,
    );
  });

  it('somme les lots au déboursé, et le déboursé au total', () => {
    expect(Object.values(V.parLot).reduce((s, m) => s + m, 0)).toBeCloseTo(V.deboursSec, 6);
    expect(V.coefficient).toBe(1);
    const g = { ...GRILLE_PAR_DEFAUT, fraisGeneraux: 10, marge: 8 };
    expect(valoriser(bom, DEFAULT_PROJECT.finition, g).coefficient).toBeCloseTo(1.1 * 1.08, 9);
  });

  it('garde le prix au kilo à la seule charpente : un meilleur isolant ne le change pas', () => {
    const avec = (systeme: SystemeEnveloppeId): ReturnType<typeof valoriser> => {
      const p = { ...DEFAULT_PROJECT, enveloppe: { ...DEFAULT_PROJECT.enveloppe, couverture: { ...DEFAULT_PROJECT.enveloppe.couverture, systeme } } };
      return valoriser(buildBom(p, M), p.finition);
    };
    expect(avec('sandwich-100').parKg).toBeCloseTo(V.parKg, 9);
    expect(avec('sandwich-100').total).toBeGreaterThan(V.total);
  });

  it('nomme ce que la grille ne chiffre pas, ouvertures comprises', () => {
    const v = valoriser(buildBom(PERCE, buildProject(PERCE)), PERCE.finition);
    for (const n of ['gouttières et descentes', 'portails', 'portes', 'châssis']) expect(v.nonChiffres).toContain(n);
    const nu = { ...DEFAULT_PROJECT, enveloppe: { ...DEFAULT_PROJECT.enveloppe, couverture: { ...DEFAULT_PROJECT.enveloppe.couverture, enabled: false } } };
    expect(valoriser(buildBom(nu, M), nu.finition).nonChiffres).toContain('couverture');
  });

  it('exporte tout ce qui se commande dans un seul tableau, à la française', () => {
    const e = enveloppeBom(PERCE);
    const lignes = enveloppeToCsv(e).replace(/^\ufeff/, '').trimEnd().split('\r\n').map((l) => l.split(';'));
    expect(lignes[0]).toEqual(['Lot', 'Repère', 'Désignation', 'Dimensions (mm)', 'Nombre', 'Quantité', 'Unité', 'Masse (kg)', 'Emplacement']);
    expect(lignes).toHaveLength(1 + e.elements.length + e.faconnes.length + e.fixations.length + 2 + e.fermetures.length);
    for (const l of lignes) expect(l).toHaveLength(9);
    expect(lignes[1]?.slice(0, 3)).toEqual(['Couverture', 'C1', 'Bac 63/100, RAL 7016']);
  });
});

describe('contrôles de l’enveloppe', () => {
  const avec = (patch: { couverture?: object; bardage?: object }, autre: Partial<ProjectParams> = {}): ProjectParams => ({
    ...DEFAULT_PROJECT,
    ...autre,
    enveloppe: {
      couverture: { ...DEFAULT_PROJECT.enveloppe.couverture, ...patch.couverture },
      bardage: { ...DEFAULT_PROJECT.enveloppe.bardage, ...patch.bardage },
    },
  });
  const messages = (p: ProjectParams): string[] => validateProject(p).filter((i) => i.path.startsWith('enveloppe')).map((i) => `${i.level} : ${i.message}`);

  it('laisse les gabarits sans remarque', () => {
    for (const t of TEMPLATES) expect(messages(t.build()), t.id).toEqual([]);
  });

  it('signale une couverture plus lourde que la charge permanente vérifiée', () => {
    const m = messages(avec({ couverture: { systeme: 'etancheite' } }));
    expect(m).toHaveLength(1);
    // 31 kg/m² × 9,81 = 0,30 kN/m², pour 0,25 saisis.
    expect(m[0]).toMatch(/^avertissement .*0,30 kN\/m².*0,25 kN\/m²/);
  });

  it('signale une pente trop faible pour le système, et un bardage sans lisses', () => {
    expect(messages(avec({}, { grid: { ...DEFAULT_PROJECT.grid, slope: 4 } }))[0]).toMatch(/4,0 % .* à partir de 7 %/);
    const s = DEFAULT_PROJECT.secondary;
    expect(messages(avec({}, { secondary: { ...s, rails: { ...s.rails, enabled: false } } }))[0]).toMatch(/Bardage sans lisses/);
    expect(messages(avec({}, { secondary: { ...s, rails: { ...s.rails, onGables: false } } }))[0]).toMatch(/Pignons sans lisses/);
  });

  it('bloque une saillie aberrante, que le calepinage découperait en milliers d’éléments', () => {
    expect(messages(avec({ couverture: { saillieEgout: 1e9 } }))[0]).toMatch(/^erreur/);
  });
});
