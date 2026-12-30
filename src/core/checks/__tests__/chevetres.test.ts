import { describe, expect, it } from 'vitest';
import { buildProject, plateMassKg } from '../../build/buildProject';
import { ouverturesValides } from '../../build/secondaire/ouvertures';
import { getProfile } from '../../catalog/index';
import { effacer as effacerLesBarres } from '../../edition3d/effacer';
import { effacerTout } from '../../edition3d/ensemble';
import { memberMassKg } from '../../geometry/member';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { systemeEnveloppe } from '../../model/enveloppe';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { dimensionner } from '../dimensionner';
import { runChecks } from '../index';
import { resultatDe } from '../types';

/**
 * CHEVÊTRES D'OUVERTURE SOUS LE VENT, recalculés à la main.
 *
 * ⚠ Montants, linteaux et traverses basses sortaient du rapport avec « sollicitations non
 * déterminables » : un portail de 4 m n'était tenu que par des barres que personne n'avait
 * calculées, et la lisse où s'accrochent ses montants l'était comme si rien n'y pendait.
 */

const P = DEFAULT_PROJECT;
/** Travée 2 (de 6 à 12 m), loin des angles. Dos des montants à 7 000 et 11 000 : axes à 22,7 mm de là. */
const PORTAIL: Ouverture = { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 };
/** Entre les potelets à 5 et 10 m. */
const CHASSIS: Ouverture = { id: 'F1', face: 'pignon-ouest', type: 'chassis', position: 6500, largeur: 2000, hauteur: 1200, allege: 1500 };

const avec = (items: readonly Ouverture[], ouvertures: Partial<ProjectParams['ouvertures']> = {}): ProjectParams => ({
  ...P,
  ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items, ...ouvertures },
});

/** Pour les calculs à la main : sans pannes, la tôle s'arrête à l'égout, et les lisses tombent à 1 000, 2 250, 3 500 et 4 750. */
const aLaMain = (items: readonly Ouverture[]): ProjectParams => ({
  ...avec(items),
  secondary: { ...P.secondary, purlins: { ...P.secondary.purlins, enabled: false } },
});

function verifier(p: ProjectParams) {
  const model = buildProject(p);
  const r = runChecks(p, model);
  const barre = (id: string) => model.members.find((m) => m.id === id)!;
  const ligne = (id: string) => r.lines.find((l) => l.mark === barre(id).mark)!;
  return { model, r, barre, ligne };
}

const { ventPression, ventDepression } = P.loads.loads;
const VENT = 1.5 * ventPression;
const BARDAGE = (systemeEnveloppe(P.enveloppe.bardage.systeme).masse * 9.81) / 1000;
const U = getProfile('UPE 160');
const POIDS_U = (U.G * 9.81) / 1000;

describe('chevêtres d’ouverture', () => {
  const cas = verifier(aLaMain([PORTAIL, CHASSIS]));

  it('sont tous au rapport, aucun n’est « non déterminable »', () => {
    expect(cas.r.nonVerifiables.filter((x) => x.role === 'chevetre')).toEqual([]);
    for (const m of cas.model.members.filter((x) => x.role === 'chevetre')) {
      expect(cas.r.lines.some((l) => l.mark === m.mark), m.position).toBe(true);
    }
  });

  it('montant : du sol à la lisse de tête, les lisses coupées, le linteau et la moitié du vantail', () => {
    /*
     * Axes à 6 977,3 et 11 022,7. Côté poteau, 977,3 / 2 = 489 mm de lisse, prise de mi-hauteur
     * à mi-hauteur : 0,330 kN à 1 000 (sur 1 125), 0,366 à 2 250 et à 3 500 (sur 1 250). Côté
     * vide, 2 023 mm : le vantail, 1,214 kN/m sur 4 500, et le linteau, 0,152 kN à 4 523 (sur 125).
     * Moments autour du pied : 15,411 / 4,75 = 3,244 kN en tête, 3,431 au sol. L'effort tranchant
     * s'annule à 2 254 : M = 4,236 kN·m.
     */
    const l = cas.ligne('P1-MG');
    expect(l.myEd).toBeCloseTo(1.5 * 4.236, 2);
    expect(l.vEd).toBeCloseTo(1.5 * 3.431, 2);
    /*
     * Au pignon, sous la lisse à 3 500 : 0,499 kN à 1 000 et 0,554 à 2 250 côté potelet ; côté
     * vide, 0,460 à 1 000 et 0,153 à 1 477 (traverse basse) sous l'allège, le châssis de 1 500 à
     * 2 700 à 0,614 kN/m, 0,245 à 2 723 (linteau). M = 1,533 kN·m à 1 839 mm.
     */
    expect(cas.ligne('F1-MG').myEd).toBeCloseTo(1.5 * 1.533, 2);
  });

  it('linteau : la moitié de la hauteur entre le sol, ou la traverse basse, et la lisse de tête', () => {
    // Le vantail peut porter en hauteur : la moitié du portail va au linteau.
    const l = cas.ligne('P1-LT');
    expect(l.myEd).toBeCloseTo((VENT * 2.375 * 3.99 ** 2) / 8, 2);
    // Sur l'axe faible, son poids et la moitié du bardage qui le surmonte, haut de 250 mm.
    expect(l.mzEd).toBeCloseTo((1.35 * (POIDS_U + BARDAGE * 0.125) * 3.99 ** 2) / 8, 3);
    // Porte de 2 700 au pignon, lisse de tête à 3 500.
    const porte = verifier(aLaMain([{ ...CHASSIS, type: 'porte', hauteur: 2700, allege: 0 }]));
    expect(porte.ligne('F1-LT').myEd).toBeCloseTo((VENT * 1.75 * 1.99 ** 2) / 8, 2);
  });

  it('traverse basse : le châssis pose dessus', () => {
    // De la lisse à 1 000 à la tête du châssis à 2 700 : 850 mm. Menuiserie à 0,35 kN/m².
    const l = cas.ligne('F1-TB');
    expect(l.myEd).toBeCloseTo((VENT * 0.85 * 1.99 ** 2) / 8, 2);
    expect(l.mzEd).toBeCloseTo((1.35 * (POIDS_U + BARDAGE * 0.25 + 0.35 * 1.2) * 1.99 ** 2) / 8, 3);
    // Le linteau du châssis est la même pièce, retournée : son repère garde la pire des deux.
    expect(cas.barre('F1-LT').mark).toBe(cas.barre('F1-TB').mark);
  });

  it('la lisse qui tient les montants reçoit leur réaction en plus de sa bande', () => {
    const lisse = cas.model.members.find((m) => m.role === 'lisse' && m.holes.some((h) => h.from === 'P1-MG-ALT'))!;
    const l = cas.r.lines.find((x) => x.mark === lisse.mark)!;
    // C'est la dernière, à 4 750 sous un mur de 6 145 : 625 mm de bardage au-dessous d'elle, 697 au-dessus,
    // sous le vent des lisses. Et la tête des montants, à 965 mm de chaque poteau.
    const reaction = 1.5 * 3.244;
    const q = 1.5 * Math.max(ventPression, ventDepression) * 1.322;
    expect(l.myEd).toBeCloseTo((q * 36) / 8 + reaction * 0.965, 1);
    expect(l.vEd).toBeCloseTo((q * 6) / 2 + reaction, 1);
    // Service : 10,5 mm sous la charge répartie et 7,1 mm sous les deux montants, pour L/200.
    expect(l.fleche?.valeur).toBeCloseTo(10.49 + 7.11, 1);
    expect(l.fleche?.limite).toBeCloseTo(30, 6);
    // Les autres lisses de la travée n'ont rien de plus.
    const courante = cas.r.lines.find((x) => x.mark === cas.model.members.find((m) => m.id === 'LI-03-2')!.mark)!;
    expect(courante.myEd).toBeCloseTo((q * 36) / 8, 1);
  });

  it('prend près d’un angle la succion locale, comme les lisses', () => {
    // 2,80 m : e/5, e = min(20 m ; 2 × 7 m). La travée de rive commence sous cette limite.
    const rive = verifier(aLaMain([{ ...PORTAIL, position: 1000 }]));
    expect(rive.ligne('P1-MG').vEd / cas.ligne('P1-MG').vEd).toBeCloseTo(ventDepression / ventPression, 6);
  });

  it('garde la pire des ouvertures quand leurs montants sont la même pièce', () => {
    // Même hauteur, donc même montant ; le plus étroit est donné en premier.
    const etroit: Ouverture = { ...PORTAIL, id: 'P0', position: 13_800, largeur: 2400 };
    const deux = verifier(aLaMain([etroit, PORTAIL]));
    expect(deux.barre('P0-MG').mark).toBe(deux.barre('P1-MG').mark);
    expect(deux.ligne('P0-MG').myEd).toBeCloseTo(cas.ligne('P1-MG').myEd, 6);
  });

  it('une porte voisine envoie sa part au montant du portail, par la lisse qui la coiffe', () => {
    /*
     * Porte de 1 500 × 2 200 à gauche d'une autre de 1 500 × 4 500. La lisse de tête de la première,
     * à 3 500, va du poteau au montant de la seconde : elle lui apporte la moitié de son bardage
     * (1,229 kN) et, des montants qu'elle tient (0,842 et 0,767 kN), 0,856 kN.
     * Ce montant reçoit 0,255 kN à 1 000, 0,283 à 2 250, 2,085 à 3 500, son vantail à 0,464 kN/m
     * et 0,058 kN de linteau : M = 3,196 kN·m à 3 153 mm. Seul, il en aurait 4,069.
     */
    const basse: Ouverture = { ...PORTAIL, largeur: 1500, hauteur: 2200 };
    const haute: Ouverture = { ...PORTAIL, id: 'P2', position: 9300, largeur: 1500 };
    expect(verifier(aLaMain([haute, basse])).ligne('P2-MG').myEd).toBeCloseTo(1.5 * 3.196, 2);
    expect(verifier(aLaMain([haute])).ligne('P2-MG').myEd).toBeCloseTo(1.5 * 4.069, 2);
  });

  it('une porte de service près d’un angle ne condamne pas la lisse au-dessus d’elle', () => {
    // ⚠ Compter tout le vent du sol à la lisse sur les montants donnait 1,02 : la moitié en va au sol.
    const c = verifier(avec([{ id: 'P1', face: 'long-pan-droit', type: 'porte', position: 2000, largeur: 1000, hauteur: 2100, allege: 0 }]));
    const lisse = c.model.members.find((m) => m.holes.some((h) => h.from === 'P1-MG-ALT'))!;
    expect(c.r.byMark.get(lisse.mark)).toBeLessThan(0.9);
  });

  it('en C, un linteau déverse : aucun bac ne le tient, contrairement à une lisse', () => {
    const c = verifier({ ...avec([PORTAIL], { profile: 'C 200x2.0' }), secondary: { ...P.secondary, rails: { ...P.secondary.rails, profile: 'C 200x2.0' } } });
    const l = c.ligne('P1-LT');
    expect(l.ratios.stabilite).toBeGreaterThan(1.5 * l.ratios.section);
    expect(l.lcrZ).toBeCloseTo(3990, 0);
  });

  it('tiennent sur tous les exemples, percés d’un portail', () => {
    for (const t of TEMPLATES) {
      const p = t.build();
      const travee = p.grid.baySpacing;
      const portail: Ouverture = { ...PORTAIL, position: travee + 1000, largeur: travee - 2000, hauteur: 3000 };
      const q: ProjectParams = { ...p, ouvertures: { enabled: true, profile: p.secondary.rails.profile, grade: 'S235', items: [portail] } };
      const { model, r } = verifier(q);
      for (const m of model.members.filter((x) => x.role === 'chevetre')) {
        const l = r.lines.find((x) => x.mark === m.mark);
        expect(l, `${t.id} ${m.id}`).toBeDefined();
        expect(l!.ratio, `${t.id} ${m.id}, ${l!.gouverne}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('le disent dans les hypothèses, et seulement quand il y en a', () => {
    const dit = (p: ProjectParams) => verifier(p).r.hypotheses.filter((h) => h.startsWith('Ouvertures'));
    expect(dit(P)).toEqual([]);
    const [h] = dit(avec([PORTAIL]));
    expect(h).toMatch(/articulés/);
    expect(h).toMatch(/0,60 kN\/m²/);
    expect(h).toMatch(/0,90 .* à moins de 2,80 m d’un angle/);
    expect(h).toMatch(/portail suspendu/);
  });
});

describe('pieds des montants d’ouverture', () => {
  const { model, r } = verifier(aLaMain([PORTAIL]));
  const montant = model.members.find((m) => m.id === 'P1-MG')!;
  const pied = r.piedsDeFacade.find((x) => x.mark === montant.mark)!;

  it('rendent au sol ce que la lisse de tête ne prend pas', () => {
    expect(pied.role).toBe('chevetre');
    expect(pied.v).toBeCloseTo(1.5 * 3.431, 2);
    expect(pied.ventSeul).toBeCloseTo(3.431, 2);
    expect(pied.combinaison).toContain('1,50 W');
    // Sous un châssis en hauteur, c'est la tête qui reçoit le plus : le pied, lui, garde sa part.
    const haut = verifier(aLaMain([{ ...CHASSIS, allege: 2000, hauteur: 1000 }]));
    const [l, a] = [haut.ligne('F1-MG'), haut.r.piedsDeFacade.find((x) => x.mark === haut.barre('F1-MG').mark)!];
    expect(a.v).toBeLessThan(l.vEd);
  });

  it('portent leur poids, leurs tôles et la moitié du linteau', () => {
    const kg =
      memberMassKg(montant) +
      model.plates.filter((x) => x.porteur === montant.id).reduce((t, x) => t + plateMassKg(x), 0) +
      memberMassKg(model.members.find((m) => m.id === 'P1-LT')!) / 2;
    expect(pied.poids).toBeCloseTo((kg * 9.81) / 1000, 3);
    expect(pied.n / pied.poids).toBeCloseTo(1.35, 6);
  });
});

describe('dimensionnement automatique des chevêtres', () => {
  it('ne les laisse pas sous-dimensionnés en allégeant les lisses', () => {
    const { projet, tauxMax, insuffisants } = dimensionner(avec([PORTAIL]));
    expect(insuffisants).toEqual([]);
    expect(tauxMax).toBeLessThanOrEqual(1);
    const { model, r } = verifier(projet);
    for (const m of model.members.filter((x) => x.role === 'chevetre')) expect(r.byMark.get(m.mark)).toBeLessThanOrEqual(1);
  });

  it('les renforce seuls, à la hauteur des lisses, quand le portail est exposé', () => {
    // Vent fort : la lisse de tête cède avant les lisses courantes.
    const p = avec([PORTAIL]);
    const fort: ProjectParams = { ...p, loads: { ...p.loads, loads: { ...p.loads.loads, ventPression: 1, ventDepression: 1 } } };
    const avant = verifier(fort);
    const lisse = avant.model.members.find((m) => m.holes.some((h) => h.from === 'P1-MG-ALT'))!;
    expect(avant.r.byMark.get(lisse.mark)).toBeGreaterThan(1);
    const { projet, changements, tauxMax } = dimensionner(fort);
    expect(tauxMax).toBeLessThanOrEqual(1);
    const c = changements.find((x) => x.poste === 'Chevêtres d’ouverture')!;
    expect(c.apres).toBe(projet.ouvertures.profile);
    expect(projet.ouvertures.profile).not.toBe(projet.secondary.rails.profile);
    expect(getProfile(projet.ouvertures.profile).h).toBe(getProfile(projet.secondary.rails.profile).h);
  });

  it('gardent leur famille quand les lisses changent de hauteur', () => {
    const p = avec([PORTAIL], { profile: 'HEB 200' });
    const { projet } = dimensionner({ ...p, secondary: { ...p.secondary, rails: { ...p.secondary.rails, profile: 'UPE 200' } } });
    const [lisse, chevetre] = [getProfile(projet.secondary.rails.profile), getProfile(projet.ouvertures.profile)];
    expect(lisse.h).toBeLessThan(200);
    expect(chevetre.h).toBe(lisse.h);
    expect(chevetre.family).toBe('HEB');
  });

  it('ne se renforcent pas au point de chasser l’ouverture', () => {
    // ⚠ Une ouverture refusée ne laisse aucune pièce à vérifier : le poste était tenu à 0,00.
    // À 320 mm du poteau il reste la place d'un U, pas celle d'un HEB 160.
    const p = avec([{ ...PORTAIL, position: 6330, largeur: 5340, hauteur: 5000 }]);
    const fort: ProjectParams = { ...p, loads: { ...p.loads, loads: { ...p.loads.loads, ventPression: 1.2, ventDepression: 1.2 } } };
    expect(ouverturesValides(fort)).toHaveLength(1);
    expect(ouverturesValides({ ...fort, ouvertures: { ...fort.ouvertures, profile: 'HEB 160' } })).toHaveLength(0);
    const { projet, insuffisants } = dimensionner(fort);
    expect(ouverturesValides(projet)).toHaveLength(1);
    // Le U plus haut a la place : ce sont les lisses qui montent, et le poste est bien lu.
    expect(insuffisants).toEqual([]);
    const { ratio } = verifier(projet).ligne('P1-MG');
    expect(ratio).toBeGreaterThan(0.1);
    expect(ratio).toBeLessThanOrEqual(1);
  });
});

describe('une ouverture défaite à la main', () => {
  const p = avec([PORTAIL]);
  const base = buildProject(p);
  const effacer = (ids: readonly string[]) => {
    const r = effacerTout(p, base, ids);
    const x = verifier({ ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d });
    return { ...x, de: (id: string) => resultatDe(x.r, x.barre(id)) };
  };
  const intact = verifier(p);
  const taux = (id: string): number => intact.ligne(id).ratio;
  /** La lisse qui tient la tête des montants. */
  const tete = base.members.find((m) => m.role === 'lisse' && m.holes.some((h) => h.from === 'P1-MG-ALT'))!.id;

  it('sans son linteau, montants et lisse de tête gardent leur taux : le vent n’a pas changé', () => {
    const x = effacer(['P1-LT']);
    expect(x.r.sansAppui).toEqual([]);
    for (const id of ['P1-MG', 'P1-MD', tete]) expect(x.de(id).ligne?.ratio, id).toBeCloseTo(taux(id), 2);
  });

  it('sans un de ses montants, ni l’autre ni la lisse de tête ne passent pour vérifiés', () => {
    // ⚠ La lisse de tête, déchargée du portail, sortait au taux d'une lisse courante.
    const x = effacer(['P1-MG']);
    expect(x.r.sansAppui.map((b) => b.id)).toContain('P1-LT');
    expect(x.de('P1-MD')).toEqual({ ligne: null, raison: expect.stringMatching(/^un montant de son ouverture manque/) });
    expect(x.de(tete)).toEqual({ ligne: null, raison: expect.stringMatching(/^un montant de l’ouverture qu’elle tient manque/) });
    // Et le rapport le dit, sous leurs repères.
    const dits = x.r.nonVerifiables.filter((n) => n.retouche).map((n) => n.mark);
    for (const id of ['P1-MD', tete]) expect(dits, id).toContain(x.barre(id).mark);
    expect(new Set(dits).size).toBe(dits.length);
  });

  it('sans la lisse qui tenait leurs têtes, les deux montants tombent', () => {
    const x = effacer([tete]);
    expect(x.r.sansAppui.map((b) => b.id).sort()).toEqual(['P1-MD', 'P1-MG']);
    expect(x.de('P1-LT').raison).toMatch(/ne tient plus/);
  });

  const cadre = base.members.filter((m) => m.id.startsWith('P1-')).map((m) => m.id);

  it('effacée tout entière, elle quitte le projet : plus rien n’y est interrompu', () => {
    const q = { ...p, ...effacerTout(p, base, cadre) };
    const [x, jamais] = [verifier(q), verifier(avec([]))];
    expect(x.r.sansAppui).toEqual([]);
    expect(x.r.lines.map((l) => [l.mark, l.ratio])).toEqual(jamais.r.lines.map((l) => [l.mark, l.ratio]));
  });

  it('ses seules barres effacées, elle laisse sa lisse de tête redevenir une lisse', () => {
    const x = verifier({ ...p, ...effacerLesBarres(p, base, cadre) });
    expect(resultatDe(x.r, x.barre(tete)).ligne).not.toBeNull();
    // Les lisses qu'elle interrompait finissent dans le vide.
    expect(x.r.sansAppui.length).toBeGreaterThan(3);
    expect(x.r.sansAppui.every((b) => x.barre(b.id).role === 'lisse')).toBe(true);
  });
});
