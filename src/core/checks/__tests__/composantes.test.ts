import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { hauteurDroite, platDeFermeture, raidisseurDuPoteau } from '../../geometry/raidisseur';
import { ftRd } from '../boulons';
import {
  ameComprimee,
  ameTendue,
  elancementDuRaidisseur,
  facteurOmega,
  panneauCisaille,
  semelleComprimee,
} from '../assemblages/composantes';
import {
  longueursDuGroupe,
  momentDesRangees,
  rangeesMobilisees,
  rangeesTendues,
  toleFlechie,
  type ComposantTendu,
} from '../assemblages/rangees';
import { troncon } from '../assemblages/troncon';

/**
 * COMPOSANTS DU GENOU — confrontés à des exemples PUBLIÉS.
 *
 * ⚠ Aucune de ces valeurs ne vient du code. Trois sources indépendantes, chacune
 * couvrant ce que les autres ne couvrent pas :
 *  1. l'exemple de K. Weynand et J.-P. Jaspart (JRC, repris par SCIA) : platine
 *     d'IPE 220 sur HEB 140, tous les composants du poteau à une rangée ;
 *  2. l'étude IDEA StatiCa d'un genou IPE 330 sur HEB raidi, gouverné par le
 *     panneau d'âme encadré de raidisseurs ;
 *  3. l'exemple C.1 du SCI P398, dans le contrôle détaillé qu'en publie SDS2 :
 *     trois rangées, leurs groupes, et la compression qui les limite.
 */

const I = (id: string): IProfile => {
  const p = getProfile(id);
  if (p.shape !== 'I') throw new Error(id);
  return p;
};
const kN = (n: number): number => n / 1000;

describe('exemple de Weynand et Jaspart — IPE 220 sur HEB 140, S235, M16 8.8', () => {
  const poteau = I('HEB 140');
  const m = (80 - poteau.tw - 1.6 * poteau.r) / 2;
  const e = (poteau.b - 80) / 2;
  const boulon = { d: 16, cls: '8.8' } as const;

  it('cisaille le panneau d’âme à 159,7 kN', () => {
    // À 0,3 % près : l'aire du catalogue est arrondie au dixième de cm².
    expect(Math.abs(kN(panneauCisaille(poteau, 'S235')) - 159.7)).toBeLessThan(0.8);
  });

  it('écrase l’âme à 189,1 kN, sur 161,3 mm', () => {
    const c = ameComprimee(poteau, 'S235', { tfb: 9.2, gorge: 5, epPlatine: 12, debord: 13 }, 0);
    expect(c.beff).toBeCloseTo(161.27, 1);
    expect(facteurOmega(c.beff, poteau)).toBeCloseTo(0.713, 2);
    expect(kN(c.rd)).toBeCloseTo(189.1, 0);
    // Rien que l'âme : la valeur rendue et celle de l'âme seule se confondent.
    expect(c.ameSeule).toBe(c.rd);
  });

  it('plie la semelle du poteau à 138,5 kN, en mode mixte', () => {
    expect(m).toBeCloseTo(26.9, 1);
    const l = longueursDuGroupe(m, e, []);
    expect(l.nonCirculaire).toBeCloseTo(145.1, 1);
    const t = troncon(
      { leff: Math.min(l.circulaire, l.nonCirculaire), leff2: l.nonCirculaire, tp: poteau.tf, m, e, nBoulons: 2 },
      boulon,
      'S235',
    );
    expect(kN(t.ftRd)).toBeCloseTo(138.5, 0);
    expect(t.mode).toBe('mixte');
  });

  it('tire l’âme à 178,7 kN', () => {
    expect(kN(ameTendue(poteau, 'S235', 145.1))).toBeCloseTo(178.7, 0);
  });
});

describe('étude IDEA StatiCa — genou d’IPE 330 sur HEB, raidisseurs de 15, S235', () => {
  // Bras de levier entre les milieux des semelles de l'IPE 330.
  const z = 330 - 11.5;

  it.each([
    ['HEB 200', 107],
    ['HEB 220', 121],
  ])('retrouve le moment du panneau encadré : %s, %d kN·m', (id, attendu) => {
    const po = I(id);
    const r = raidisseurDuPoteau(po, 15, 'S235');
    const vwp = panneauCisaille(po, 'S235', { entraxe: z, raidisseurs: [r, r] });
    expect((vwp * z) / 1e6).toBeCloseTo(attendu, -0.5);
    expect(Math.abs((vwp * z) / 1e6 - attendu)).toBeLessThan(1);
    // Un seul niveau raidi ne fait pas un cadre.
    expect(panneauCisaille(po, 'S235', { entraxe: z, raidisseurs: [r] })).toBe(panneauCisaille(po, 'S235'));
  });
});

/**
 * SCI P398, exemple C.1 : deux UKB 533×210×92 de part et d'autre d'un
 * UKC 254×254×107, S275, platine de 25, M24 8.8, files à 100 mm.
 *
 * ⚠ Le poteau est chargé des DEUX côtés, sans effort dans le panneau : β = 0 et
 * ω = 1, quand SteelPlan prend toujours β = 1. L'âme tendue est donc écrite ici à
 * la main. Et fy vaut 265 au-delà de 16 mm d'épaisseur : on passe des épaisseurs
 * équivalentes, de même moment plastique sous les 275 du catalogue.
 */
describe('SCI P398, exemple C.1 — groupes de rangées', () => {
  const boulon = { d: 24, cls: '8.8' } as const;
  const equivalente = (t: number): number => t * Math.sqrt(265 / 275);
  const pas = [100, 90];
  const entre = (a: number, b: number): number[] => pas.slice(a, b);
  const semelle = toleFlechie({
    nom: 'semelle du poteau',
    tp: equivalente(20.5),
    nuance: 'S275',
    boulon,
    m: 33.4,
    e: 79.4,
    eMini: 75,
    longueurs: (a, b) => longueursDuGroupe(33.4, 79.4, entre(a, b)),
  });
  const ame: ComposantTendu = {
    nom: 'âme du poteau',
    groupe: (a, b) => (longueursDuGroupe(33.4, 79.4, entre(a, b)).nonCirculaire * 12.8 * 265),
  };
  const enTravee = toleFlechie({
    nom: 'platine',
    tp: equivalente(25),
    nuance: 'S275',
    boulon,
    m: 38.5,
    e: 75,
    eMini: 75,
    longueurs: (a, b) => longueursDuGroupe(38.5, 75, entre(a, b)),
  });
  // La première rangée est dans le débord de la platine, au-dessus de la poutre :
  // un détail que SteelPlan ne pose pas. Sa résistance publiée est reprise telle quelle.
  const platine: ComposantTendu = {
    nom: 'platine',
    groupe: (a, b) => (a === 0 && b === 0 ? 376_900 : enTravee.groupe(a, b)),
    separe: (i) => i === 0,
  };
  const bras = [565.3, 465.3, 375.3];
  const rangees = rangeesTendues(bras, [semelle, ame, platine], boulon);

  it('donne à chaque groupe sa longueur : 333, 323 et 423 mm', () => {
    expect(longueursDuGroupe(33.4, 79.4, entre(0, 1)).nonCirculaire).toBeCloseTo(333, 0);
    expect(longueursDuGroupe(33.4, 79.4, entre(1, 2)).nonCirculaire).toBeCloseTo(323, 0);
    expect(longueursDuGroupe(33.4, 79.4, entre(0, 2)).nonCirculaire).toBeCloseTo(423, 0);
  });

  it('retrouve les résistances de groupe de la semelle : 698, 690 et 990 kN', () => {
    expect(kN(semelle.groupe(0, 0))).toBeCloseTo(398.0, -0.5);
    expect(Math.abs(kN(semelle.groupe(0, 1)) - 697.7)).toBeLessThan(2);
    expect(Math.abs(kN(semelle.groupe(1, 2)) - 690.3)).toBeLessThan(2);
    expect(Math.abs(kN(semelle.groupe(0, 2)) - 989.9)).toBeLessThan(2);
  });

  it('répartit 376,9 — 320,7 — 292,2 kN entre les trois rangées', () => {
    expect(kN(rangees[0]!.ftRd)).toBeCloseTo(376.9, 1);
    expect(Math.abs(kN(rangees[1]!.ftRd) - 320.7)).toBeLessThan(2);
    expect(Math.abs(kN(rangees[2]!.ftRd) - 292.2)).toBeLessThan(2);
    // Sans les groupes, chacune aurait pris près de 400 kN.
    expect(rangees[2]!.composant).toBe('semelle du poteau');
  });

  it('retrouve 425,9 kN·m quand l’âme comprimée plafonne à 867 kN', () => {
    /*
     * La norme réduit la rangée basse à 169,3 kN pour équilibrer la compression.
     * Lu dans l'autre sens : sous 425,9 kN·m, l'assemblage demande 867 kN à
     * l'âme — exactement ce qu'elle tient.
     */
    const t = rangeesMobilisees(rangees, 425.9e6);
    expect(Math.abs(kN(t.somme) - 867)).toBeLessThan(2);
    expect(Math.abs(kN(t.efforts[2]!) - 169.3)).toBeLessThan(3);
  });

  it('écrase l’âme du UKC 254×254×107 à 867 kN', () => {
    const uc: IProfile = { ...I('HEB 260'), id: 'UKC 254x254x107', h: 266.7, b: 258.8, tw: 12.8, tf: 20.5, r: 12.7, A: 13600 };
    // Cordons de 12 de JAMBE, soit 8,49 de gorge ; ω ramené à 1, fy à 265.
    const c = ameComprimee(uc, 'S275', { tfb: 15.6, gorge: 12 / Math.SQRT2, epPlatine: 25, debord: 60 }, 0);
    expect(Math.abs(kN((c.rd / facteurOmega(c.beff, uc)) * (265 / 275)) - 867)).toBeLessThan(3);
  });
});

describe('ce que les composants doivent respecter', () => {
  const poteau = I('IPE 400');
  const appui = { tfb: 12.7, gorge: 6, epPlatine: 20, debord: 40 };

  it('n’accorde rien d’une rangée voisine : un groupe vaut moins que ses rangées seules', () => {
    const c = toleFlechie({
      nom: 'platine', tp: 20, nuance: 'S235', boulon: { d: 20, cls: '10.9' }, m: 39, e: 80, eMini: 40,
      longueurs: (a, b) => longueursDuGroupe(39, 80, Array.from({ length: b - a }, () => 80)),
    });
    expect(c.groupe(0, 1)).toBeLessThan(2 * c.groupe(0, 0));
    expect(c.groupe(0, 1)).toBeGreaterThan(c.groupe(0, 0));
  });

  it('affaiblit la rangée proche de la tête nue du poteau', () => {
    const libre = longueursDuGroupe(29, 40, [], [45]);
    const bordee = longueursDuGroupe(29, 40, []);
    expect(libre.nonCirculaire).toBeCloseTo(2 * 29 + 0.625 * 40 + 45, 6);
    expect(libre.nonCirculaire).toBeLessThan(bordee.nonCirculaire);
  });

  it('entame l’âme comprimée quand le poteau est déjà comprimé au-delà de 0,7 fy', () => {
    const nue = ameComprimee(poteau, 'S235', appui, 0).rd;
    expect(ameComprimee(poteau, 'S235', appui, 0.7 * 235).rd).toBeCloseTo(nue, 6);
    // kwc = 1,7 − 0,9 = 0,8
    expect(ameComprimee(poteau, 'S235', appui, 0.9 * 235).rd / nue).toBeCloseTo(0.8, 3);
  });

  it('ne diffuse que d’un côté près de la tête du poteau', () => {
    const milieu = ameComprimee(poteau, 'S235', appui, 0).beff;
    expect(ameComprimee(poteau, 'S235', { ...appui, about: 6 }, 0).beff).toBeCloseTo(milieu / 2 + 6, 6);
  });

  it('retrouve à la main l’apport d’un raidisseur de 15 sur un IPE 400', () => {
    /*
     * Largeur (180 − 8,6)/2 − 2 = 83,7 → 80 ; coin 21 + 3 = 24 → 25.
     * Contact net : 2 × (80 − 25) × 15 = 1650 mm², soit 387,75 kN en S235,
     * qui s'ajoutent à la part plastique de l'âme.
     */
    const r = raidisseurDuPoteau(poteau, 15, 'S235');
    expect([r.largeur, r.coin]).toEqual([80, 25]);
    const nue = ameComprimee(poteau, 'S235', appui, 0);
    const raidie = ameComprimee(poteau, 'S235', appui, 0, r);
    const plastique = facteurOmega(nue.beff, poteau) * nue.beff * poteau.tw * 235;
    expect(kN(raidie.rd)).toBeCloseTo(kN(plastique) + 387.75, 1);
    expect(raidie.ameSeule).toBe(nue.rd);
  });

  it('ne compte du plat de fermeture que ce que lui passe son seul cordon', () => {
    /*
     * IPE 400, plat de 15 : 180 − 8,6 − 2 × 21 = 129,4 mm sous la semelle, à a9 (0,7 × 13,5).
     * fvw,d = 360 / (√3 × 0,8 × 1,25) = 207,8 : 129,4 × 9 × 207,8 = 242,1 kN. Sa section en
     * porterait 129,4 × 15 × 235 = 456 : les deux cordons d'un raidisseur, eux, la passent.
     */
    const plat = platDeFermeture(poteau, 15, 'S235');
    expect([plat.cordons, plat.gorge]).toEqual([1, 9]);
    const nue = ameComprimee(poteau, 'S235', appui, 0);
    const plastique = facteurOmega(nue.beff, poteau) * nue.beff * poteau.tw * 235;
    expect(kN(ameComprimee(poteau, 'S235', appui, 0, plat).rd)).toBeCloseTo(kN(plastique) + 242.1, 0);
    expect(kN(ameTendue(poteau, 'S235', 150, plat) - ameTendue(poteau, 'S235', 150))).toBeCloseTo(242.1, 0);
  });

  it('articule les angles du panneau contre une tôle soudée d’une seule face', () => {
    // Quatre rotules de semelle avec deux paires de raidisseurs ; deux, sous le plat qui ne tient aucun moment.
    const paire = raidisseurDuPoteau(poteau, 15, 'S235');
    const plat = platDeFermeture(poteau, 15, 'S235');
    const nu = panneauCisaille(poteau, 'S235');
    const apport = (haut: typeof paire): number => panneauCisaille(poteau, 'S235', { entraxe: 690, raidisseurs: [haut, paire] }) - nu;
    const rotule = 0.25 * poteau.b * poteau.tf ** 2 * 235;
    expect(apport(paire)).toBeCloseTo((4 * rotule) / 690, 3);
    expect(apport(plat)).toBeCloseTo((2 * rotule) / 690, 3);
  });

  it('ne compte que l’âme qu’il y a au-dessous, quand l’about est tout près', () => {
    // La croix qui flambe : 15ε·tw d'âme de chaque côté de la tôle, et rien au-delà de la coupe.
    const r = raidisseurDuPoteau(I('HEB 300'), 12, 'S235');
    const loin = ameComprimee(I('HEB 300'), 'S235', { ...appui, tfb: 60 }, 0, r).rd;
    expect(ameComprimee(I('HEB 300'), 'S235', { ...appui, tfb: 60, about: 6 }, 0, r).rd).toBeLessThan(loin);
  });

  it('refuse d’appeler raidisseur une tôle qui voile', () => {
    const mince = elancementDuRaidisseur(raidisseurDuPoteau(I('HEB 300'), 8, 'S355'));
    expect(mince.ed / mince.rd).toBeGreaterThan(1);
    const bonne = elancementDuRaidisseur(raidisseurDuPoteau(I('IPE 400'), 15, 'S235'));
    expect(bonne.ed / bonne.rd).toBeLessThan(1);
  });

  it('limite l’âme à un cinquième de la semelle comprimée au-delà de 600 mm', () => {
    const t = I('IPE 360');
    const semelle = t.b * t.tf * 235;
    expect(semelleComprimee(t, 'S235', 700, 1)).toBeCloseTo(semelle / 0.8, 3);
    expect(semelleComprimee(t, 'S235', 400, 1)).toBeGreaterThan(semelle);
    // Une semelle inclinée ne reprend que sa projection.
    expect(semelleComprimee(t, 'S235', 700, 0.95)).toBeCloseTo((0.95 * semelle) / 0.8, 3);
  });

  it('plafonne les rangées suivantes quand la première casse par ses boulons', () => {
    // Tôles très épaisses : tout le monde est en mode 3, donc fragile.
    const b = { d: 20, cls: '8.8' } as const;
    const c = toleFlechie({
      nom: 'platine', tp: 60, nuance: 'S355', boulon: b, m: 35, e: 60, eMini: 40,
      longueurs: (x, y) => longueursDuGroupe(35, 60, Array.from({ length: y - x }, () => 150)),
    });
    const r = rangeesTendues([600, 450, 300], [c], b);
    expect(r[0]!.ftRd).toBeCloseTo(2 * ftRd(b), 0);
    expect(r[1]!.ftRd / r[0]!.ftRd).toBeCloseTo(450 / 600, 6);
    expect(r[2]!.ftRd / r[0]!.ftRd).toBeCloseTo(300 / 600, 6);
  });

  it('équilibre le moment demandé, rangées hautes d’abord', () => {
    const r = [
      { bras: 600, ftRd: 200e3, composant: 'a' },
      { bras: 400, ftRd: 150e3, composant: 'a' },
      { bras: 200, ftRd: 150e3, composant: 'a' },
    ];
    expect(momentDesRangees(r)).toBe(210e6);
    const t = rangeesMobilisees(r, 150e6);
    expect(t.efforts[0]).toBe(200e3);
    expect(t.efforts[1]).toBeCloseTo(75e3, 6);
    expect(t.efforts[2]).toBe(0);
    // Au-delà de la résistance, tout s'extrapole : le taux dépasse 1 partout.
    expect(rangeesMobilisees(r, 420e6).somme).toBeCloseTo(2 * 500e3, 3);
    expect(rangeesMobilisees(r, -1).somme).toBe(0);
  });

  it('garde une hauteur droite d’âme entre les congés', () => {
    expect(hauteurDroite(poteau)).toBeCloseTo(331, 0);
  });
});
