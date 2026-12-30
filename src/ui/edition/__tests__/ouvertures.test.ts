import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../core/build/buildProject';
import type { StructuralModel } from '../../../core/build/types';
import type { Member } from '../../../core/geometry/member';
import { boulonsDe } from '../../../core/edition3d/ensemble';
import { rotation, translation } from '../../../core/edition3d/mouvement';
import { add, distance, dot, EZ, sub, v3, type Vec3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import type { Ouverture } from '../../../core/model/ouvertures';
import type { ProjectParams } from '../../../core/model/project';
import { poigneesDe } from '../commandes/poignees';
import { essai, visee, type Essai } from './essai';

/**
 * UNE PORTE SE DÉPLACE PAR SON CADRE. ⚠ Menés comme quatre barres, ses montants laissaient le vide
 * où il était : des lisses coupées en l'air, et d'autres en travers de la porte.
 */
const PORTE: Ouverture = { id: 'OU1', face: 'long-pan-gauche', type: 'porte', position: 1900, largeur: 1200, hauteur: 2100, allege: 0 };
const CHASSIS: Ouverture = { ...PORTE, id: 'OU2', type: 'chassis', position: 8000, hauteur: 900, allege: 1200 };
const avec = (...items: Ouverture[]): ProjectParams => ({ ...DEFAULT_PROJECT, ouvertures: { ...DEFAULT_PROJECT.ouvertures, enabled: true, items } });

const CADRE = ['OU1-MG', 'OU1-MD', 'OU1-LT'];
const DU_CHASSIS = ['OU2-MG', 'OU2-MD', 'OU2-LT', 'OU2-TB'];
const items = (e: Essai): readonly Ouverture[] => e.depot.projet().ouvertures.items;
const barre = (e: Essai, id: string): Member => e.m().members.find((b) => b.id === id) as Member;
const mener = (e: Essai, ids: readonly string[], ...tape: string[]): Essai => {
  e.s.choisir(ids);
  e.tape(...tape);
  return e;
};
/** Rien n'est écrit pièce par pièce : c'est le projet qui a changé. */
const sansRetouche = (e: Essai): void => {
  const { freeMembers, retouches3d } = e.depot.projet();
  expect([freeMembers, retouches3d]).toEqual([DEFAULT_PROJECT.freeMembers, DEFAULT_PROJECT.retouches3d]);
};

describe('déplacer le cadre', () => {
  it('emmène l’ouverture, avec ses lisses et son bardage', () => {
    const e = mener(essai(avec(PORTE, CHASSIS)), CADRE, 'D', '@700,0,0');
    expect(items(e)).toEqual([{ ...PORTE, position: 2600 }, CHASSIS]);
    sansRetouche(e);
    // La même charpente que si on l'avait tapé dans les paramètres.
    expect(e.m().members).toEqual(buildProject(avec({ ...PORTE, position: 2600 }, CHASSIS)).members);
    expect(e.journal()).toMatch(/✓ Déplacer 3 objets\nOuverture OU1 : position 2\s600 mm\. La façade a suivi\./);
    expect(e.s.selection()).toEqual(CADRE);
    e.tape('U');
    expect(items(e)).toEqual([PORTE, CHASSIS]);
  });

  it('entouré d’une fenêtre, avec ses platines, ses équerres et leurs boulons, aussi', () => {
    const e = essai(avec(PORTE));
    const [m, cadre] = [e.m(), new Set(CADRE)];
    const dessus = [...m.members, ...m.plates].filter((x) => x.porteur !== null && cadre.has(x.porteur)).map((x) => x.id);
    const boulons = [...boulonsDe(m)].filter(([, b]) => b.pieces.some((x) => dessus.includes(x))).map(([id]) => id);
    const cordons = m.welds.filter((w) => w.between.some((x) => cadre.has(x))).map((w) => w.id);
    expect([dessus.length, boulons.length, cordons.length].every((n) => n > 0)).toBe(true);
    mener(e, [...CADRE, ...dessus, ...boulons, ...cordons], 'D', '@6700,0,0');
    expect(items(e)).toEqual([{ ...PORTE, position: 8600 }]);
    sansRetouche(e);
    // Dans l'autre travée, ce sont d'autres lisses que l'on n'a pas prises : le geste d'après ne mène encore que la porte.
    expect(e.s.selection()).toEqual(expect.arrayContaining(CADRE));
    e.tape('D', '@-6000,0,0');
    expect(items(e)).toEqual([{ ...PORTE, position: 2600 }]);
    sansRetouche(e);
  });

  it('un montant l’élargit de son côté, un linteau l’élève, une traverse basse change l’allège', () => {
    const e = essai(avec(PORTE, CHASSIS));
    mener(e, ['OU1-MD'], 'D', '@300,0,0');
    mener(e, ['OU1-MG'], 'D', '@-100,0,0');
    mener(e, ['OU1-LT'], 'D', '@0,0,150');
    expect(items(e)[0]).toEqual({ ...PORTE, position: 1800, largeur: 1600, hauteur: 2250 });
    mener(e, ['OU2-TB'], 'D', '@0,0,-200');
    mener(e, DU_CHASSIS, 'D', '@-500,0,250');
    expect(items(e)[1]).toEqual({ ...CHASSIS, position: 7500, hauteur: 1100, allege: 1250 });
    sansRetouche(e);
  });

  it('elle reste dans sa façade, et une porte au sol, même si la main s’en écarte un peu', () => {
    const e = mener(essai(avec(PORTE)), CADRE, 'D', '@400,120,-60');
    expect(items(e)).toEqual([{ ...PORTE, position: 2300 }]);
  });

  it('refusée là où elle ne tient pas : elle aurait disparu du bâtiment', () => {
    const e = mener(essai(avec(PORTE)), CADRE, 'D', '@3500,0,0');
    expect(items(e)).toEqual([PORTE]);
    expect(e.journal()).toMatch(/Déplacer 3 objets : refusé\. Ouverture OU1 : rencontre le poteau de la file 2 à 6,00 m : il y a la place à la position 4480 mm\.$/);
    mener(e, ['OU1-LT'], 'D', '@0,0,5000');
    expect(items(e)).toEqual([PORTE]);
    expect(e.journal()).toMatch(/refusé\. Ouverture OU1 : dépasse l’égout/);
  });

  it('étirée d’une fenêtre, avec les bouts des lisses qui s’y arrêtent', () => {
    const e = essai(avec(PORTE));
    const lisse = e.m().members.find((b) => b.role === 'lisse' && b.start.y < 0 && Math.abs(b.start.x - 3180) < 1) as Member;
    const tirer = (bouts: readonly { piece: string; bout: 'start' | 'end' }[]): void => {
      e.tape('ET');
      e.s.fenetre({ pieces: ['OU1-MD'], bouts }, 'ajouter');
      e.tape('', '@250,0,0');
    };
    tirer([{ piece: 'OU1-LT', bout: 'end' }, { piece: lisse.id, bout: 'start' }]);
    expect(items(e)).toEqual([{ ...PORTE, largeur: 1450 }]);
    sansRetouche(e);
    // Montré au pointeur, il se voit avant d'être fait.
    e.tape('U', 'ET');
    e.s.fenetre({ pieces: ['OU1-MD'], bouts: [{ piece: 'OU1-LT', bout: 'end' }, { piece: lisse.id, bout: 'start' }] }, 'ajouter');
    e.tape('');
    e.clic(v3(3100, -280, 0));
    expect(e.s.lire().demande?.invite).toBe('Étirer, l’ouverture suit — point de destination, ou distance');
    const vu = e.s.lire().demande?.apercu?.(visee(v3(3353, -300, 12), undefined, undefined, 'libre'));
    expect([vu?.texte?.replace(/\s/g, ' '), vu?.mouvements?.[0]?.pas]).toEqual(['OU1 : largeur 1 450 mm', v3(250, 0, 0)]);
    e.clic(v3(3353, -300, 12));
    expect(items(e)).toEqual([{ ...PORTE, largeur: 1450 }]);
    // L'autre bout de la lisse est sur un poteau : on tire alors des barres, et non l'ouverture.
    e.tape('U');
    tirer([{ piece: lisse.id, bout: 'end' }]);
    expect(items(e)).toEqual([PORTE]);
    expect(Object.keys(e.depot.projet().retouches3d.barres).sort()).toEqual([lisse.id, 'OU1-MD'].sort());
  });

  it('le linteau étiré vers le haut, avec les têtes des montants, l’élève', () => {
    const e = essai(avec(PORTE));
    e.tape('ET');
    e.s.fenetre({ pieces: ['OU1-LT'], bouts: [{ piece: 'OU1-MG', bout: 'end' }, { piece: 'OU1-MD', bout: 'end' }] }, 'ajouter');
    e.tape('', '@0,0,200');
    expect(items(e)).toEqual([{ ...PORTE, hauteur: 2300 }]);
  });

  it('tournée d’un demi-tour autour du bâtiment, elle passe sur l’autre long pan ; de biais, elle n’est plus une ouverture', () => {
    const e = mener(essai(avec(PORTE)), CADRE, 'RO', '15000,10000', '180');
    expect(items(e)).toEqual([{ ...PORTE, face: 'long-pan-droit', position: 30000 - 1900 - 1200 }]);
    e.tape('U');
    // En plan, puis penchée dans sa façade.
    for (const tape of [['2'], ['Y', '2'], ['Y', '-2']]) {
      mener(e, CADRE, 'RO', '1900,0', ...tape);
      expect(items(e)).toEqual([PORTE]);
      expect(Object.keys(e.depot.projet().retouches3d.barres)).toEqual(expect.arrayContaining(CADRE));
      e.tape('U');
    }
  });

  it('un montant retouché le reste : son profil suit l’ouverture', () => {
    const e = mener(essai(avec(PORTE)), ['OU1-MG'], 'CH', 'P', 'UPE 200');
    mener(e, CADRE, 'D', '@500,0,0');
    expect(items(e)).toEqual([{ ...PORTE, position: 2400 }]);
    expect(barre(e, 'OU1-MG').profileId).toBe('UPE 200');
  });
});

describe('ce qui reste une affaire de barres', () => {
  const x = (e: Essai): number => barre(e, 'OU1-MG').start.x;

  it('sur demande, les barres seules', () => {
    const e = essai(avec(PORTE));
    const avant = x(e);
    mener(e, ['OU1-MG'], 'D');
    expect(e.s.lire().demande?.invite).toBe('Déplacer, l’ouverture suit — point de base, ou déplacement (@dx,dy,dz)');
    e.tape('B');
    expect(e.s.lire().demande?.invite).toBe('Déplacer — point de base, ou déplacement (@dx,dy,dz)');
    e.tape('@200,0,0');
    expect(items(e)).toEqual([PORTE]);
    expect(x(e)).toBeCloseTo(avant + 200, 6);
  });

  it('prises avec autre chose, sorties de la façade, ou montées d’un étage', () => {
    const poteau = essai(avec(PORTE)).m().members.find((b) => b.role === 'poteau')?.id as string;
    for (const [ids, pas] of [
      [[...CADRE, poteau], '@200,0,0'],
      [CADRE, '@200,-3000,0'],
      [CADRE, '@0,0,1000'],
      [CADRE, '@200,0,1000'],
      [['OU1-MD'], '@200,-1000,0'],
      [['OU1-MD'], '@200,0,1000'],
      [['OU1-LT'], '@1000,0,100'],
    ] as const) {
      const e = mener(essai(avec(PORTE)), ids, 'D', pas);
      expect(items(e), `${ids} ${pas}`).toEqual([PORTE]);
      expect(Object.keys(e.depot.projet().retouches3d.barres), `${ids} ${pas}`).toEqual(expect.arrayContaining([...ids]));
    }
  });

});

/**
 * ⚠ La porte menée d'une travée à l'autre y coupe des lisses que le bâtiment n'avait pas : elles restaient
 * où il n'est plus. Et d'un bâtiment tourné, on ne pouvait plus mener la moindre porte.
 */
describe.each([
  ['déplacé', ['D', '@5000,2000,0'], translation(v3(5000, 2000, 0)), 0],
  ['tourné de trente degrés', ['RO', '0,0', '30'], rotation(v3(0, 0, 0), EZ, 30), 30],
  ['tourné d’équerre', ['RO', '15000,10000', '90'], rotation(v3(15000, 10000, 0), EZ, 90), 90],
] as const)('dans un bâtiment %s', (_, geste, t, angle) => {
  const mene = (...l: Ouverture[]): Essai => {
    const e = essai(avec(...l));
    e.tape('TOUT', ...geste);
    return e;
  };
  /** Le bâtiment qu'auraient donné les paramètres, là où la main l'a mené. */
  const tient = (e: Essai, ...l: Ouverture[]): void => {
    expect(items(e)).toEqual(l);
    const voulu = buildProject(avec(...l));
    const places = (m: StructuralModel): Map<string, readonly Vec3[]> =>
      new Map([...m.members.map((b): [string, readonly Vec3[]] => [b.id, [b.start, b.end]]), ...m.plates.map((x): [string, readonly Vec3[]] => [x.id, [x.origin]])]);
    const [la, ici] = [places(voulu), places(e.m())];
    expect([...ici.keys()].sort()).toEqual([...la.keys()].sort());
    for (const [id, points] of la) points.forEach((q, i) => expect(distance(t.point(q), ici.get(id)?.[i] as Vec3), id).toBeLessThan(0.01));
    expect(e.m().constats).toEqual([]);
  };
  const pas = (l: number): string => `@${l}<${angle}`;

  it('elle se déplace, s’élargit et se copie, d’une travée à l’autre', () => {
    const e = mene(PORTE);
    mener(e, CADRE, 'D', pas(300));
    tient(e, { ...PORTE, position: 2200 });
    mener(e, CADRE, 'D', pas(6000));
    tient(e, { ...PORTE, position: 8200 });
    mener(e, ['OU1-MD'], 'D', pas(400));
    tient(e, { ...PORTE, position: 8200, largeur: 1600 });
    mener(e, CADRE, 'CO', pas(6000));
    tient(e, { ...PORTE, position: 8200, largeur: 1600 }, { ...PORTE, id: 'OU2', position: 14200, largeur: 1600 });
    mener(e, ['OU1-MG'], 'CH', 'P', 'UPE 200');
    mener(e, CADRE, 'E');
    tient(e, { ...PORTE, id: 'OU2', position: 14200, largeur: 1600 });
    e.tape('U', 'U', 'U', 'U', 'U', 'U');
    tient(e, PORTE);
  });

  it('elle se montre là où elle ira', () => {
    const e = mene(PORTE);
    mener(e, CADRE, 'D');
    const base = barre(e, 'OU1-MG').start;
    e.clic(base, 'OU1-MG');
    // Le pointeur s'écarte de vingt centimètres devant la façade : elle y glisse.
    const vu = e.s.lire().demande?.apercu?.(visee(t.point(add(t2(base), v3(700, -200, 0)))));
    expect(vu?.texte).toMatch(/^OU1 : position 2\s600 mm$/);
    const montre = vu?.mouvements?.[0]?.pas as Vec3;
    expect(distance(montre, t.direction(v3(700, 0, 0)))).toBeLessThan(0.01);
  });

  /** Un point du bâtiment, là où il était. */
  const t2 = (q: Vec3): Vec3 => {
    const o = t.point(v3(0, 0, 0));
    const [u, v] = [t.direction(v3(1, 0, 0)), t.direction(v3(0, 1, 0))];
    const d = sub(q, o);
    return v3(dot(d, u), dot(d, v), d.z);
  };
});

describe('copier et effacer', () => {
  it('une croix de contreventement qui barre désormais une porte se dit tout de suite', () => {
    const quatre = [0, 1, 2, 3].map((k) => ({ ...PORTE, id: `OU${k + 1}`, position: 1900 + 6000 * k }));
    const e = mener(essai(avec(...quatre)), CADRE, 'CO', '@24000,0,0');
    expect(e.journal()).toMatch(/Ouverture OU5 posée : porte de 1\s200 × 2\s100 mm, long pan gauche, position 25\s900 mm\.\nPalées de stabilité : travées 1 et 5, au lieu de 5\.\n⚠ Ouverture OU1 : la palée de stabilité de la travée 1 passe devant\./);
    // Dite une fois, elle ne se redit pas à chaque geste.
    const dites = (): number => e.journal().split('passe devant').length;
    const avant = dites();
    mener(e, ['OU3-LT'], 'D', '@0,0,100');
    expect(dites()).toBe(avant);
  });

  it('une copie est une ouverture de plus, et se retourne sur l’autre long pan', () => {
    const e = mener(essai(avec(PORTE)), CADRE, 'CO', '@12000,0,0');
    expect(items(e)).toEqual([PORTE, { ...PORTE, id: 'OU2', position: 13900 }]);
    mener(e, CADRE, 'MI', 'F', 'N');
    expect(items(e)[2]).toEqual({ ...PORTE, id: 'OU3', face: 'long-pan-droit' });
    // Milieu de la longueur : la porte passe de l'autre côté, à la même distance du bout.
    mener(e, CADRE, 'MI', 'L', 'O');
    expect(items(e)[0]).toEqual({ ...PORTE, position: 30000 - 1900 - 1200 });
    sansRetouche(e);
  });

  it('en série, celles qui ont leur place sont posées, et l’on sait pourquoi les autres ne le sont pas', () => {
    const seule = mener(essai(avec(PORTE)), CADRE, 'CO', '@3500,0,0');
    expect(items(seule)).toEqual([PORTE]);
    expect(seule.journal()).toMatch(/Copier 3 objets : refusé\. Ouverture copiée : rencontre le poteau de la file 2/);
    const e = mener(essai(avec(PORTE, CHASSIS)), DU_CHASSIS, 'AR', 'L', '@4000,0,0', '4');
    expect(items(e).map((o) => o.position)).toEqual([1900, 8000, 16000, 20000]);
    expect(e.journal()).toMatch(/une ouverture n’est pas posée : rencontre le poteau de la file 3 à 12,00 m/);
    expect(e.m().members.filter((b) => b.role === 'chevetre')).toHaveLength(3 + 3 * 4);
  });

  it('un montant seul se copie comme une barre', () => {
    const e = mener(essai(avec(PORTE)), ['OU1-MD'], 'CO', '@300,0,0');
    expect(items(e)).toEqual([PORTE]);
    expect(e.depot.projet().freeMembers).toHaveLength(1);
  });

  it('⚠ un montant copié contre le sien ne reçoit pas une seconde fois ses lisses', () => {
    const e = essai(avec(PORTE));
    const attaches = (): string[] => e.m().plates.filter((x) => x.kind === 'attache-lisse' && x.id.startsWith('LI-')).map((x) => x.id);
    const [avant, percee] = [attaches(), barre(e, 'LI-00-0-1').holes.length];
    expect(avant).toContain('LI-00-0-1-AL0');
    mener(e, ['OU1-MD'], 'CO', '@40,0,0');
    // Elles vont au plus proche des deux, et la lisse n'a toujours que ses trous.
    expect(attaches().sort()).toEqual([...avant].sort());
    expect(barre(e, 'LI-00-0-1').holes).toHaveLength(percee);
  });

  it('effacé tout entier, le cadre emporte l’ouverture : ses lisses se referment', () => {
    const lisses = (e: Essai): number => e.m().members.filter((b) => b.role === 'lisse').length;
    const plein = lisses(essai());
    const e = essai(avec(PORTE));
    expect(lisses(e)).toBeGreaterThan(plein);
    mener(e, ['OU1-MG'], 'CH', 'P', 'UPE 200');
    mener(e, CADRE, 'E');
    expect([items(e), lisses(e)]).toEqual([[], plein]);
    // Aucune retouche ne reste derrière, sans sa pièce.
    sansRetouche(e);
    // Un linteau seul n'est pas une ouverture.
    const f = mener(essai(avec(PORTE)), ['OU1-LT'], 'E');
    expect(items(f)).toEqual([PORTE]);
    expect(f.depot.projet().retouches3d.barres).toEqual({ 'OU1-LT': { efface: true } });
  });
});

describe('la poignée d’un montant', () => {
  const attraper = (e: Essai): void => {
    e.s.choisir(['OU1-MD']);
    e.s.attraper(poigneesDe(e.depot.projet(), e.m(), ['OU1-MD']).filter((q) => q.sorte === 'entier'));
  };

  it('élargit l’ouverture, et le montre pendant que l’on tire', () => {
    const e = essai(avec(PORTE));
    attraper(e);
    const d = e.s.lire().demande;
    const de = d?.base ?? v3(0, 0, 0);
    const vu = d?.apercu?.(visee(v3(de.x + 300, de.y - 90, de.z)));
    expect(vu?.texte).toMatch(/^OU1 : largeur 1\s500 mm$/);
    expect(vu?.mouvements?.[0]?.pas).toEqual(v3(300, 0, 0));
    e.clic(v3(de.x + 300, de.y - 90, de.z));
    expect(items(e)).toEqual([{ ...PORTE, largeur: 1500 }]);
  });

  it('tirée le long d’une lisse, elle tombe au centimètre ; sur un point précis, elle y va', () => {
    const lisse = 'LI-01-0';
    for (const [nature, largeur] of [['axe', 1810], ['face', 1810], ['sommet', 1807.3]] as const) {
      const e = essai(avec(PORTE));
      attraper(e);
      const { x, y, z } = e.s.lire().demande?.base ?? v3(0, 0, 0);
      const la = v3(x + 607.3, y, z + 140.7);
      expect(e.s.lire().demande?.apercu?.(visee(la, lisse, undefined, nature)).texte).toMatch(new RegExp(`largeur ${largeur === 1810 ? '1\\s810' : '1\\s807,3'} mm$`));
      e.clic(la, lisse, undefined, nature);
      expect(items(e), nature).toEqual([{ ...PORTE, largeur }]);
    }
  });

  it('en copie, ou à la demande, ne prend que la barre', () => {
    const e = essai(avec(PORTE));
    attraper(e);
    e.tape('B', '@150,0,0');
    expect(items(e)).toEqual([PORTE]);
    expect(Object.keys(e.depot.projet().retouches3d.barres)).toEqual(['OU1-MD']);
    attraper(e);
    e.tape('C', '@0,-2000,0', '');
    expect(items(e)).toEqual([PORTE]);
    expect(e.depot.projet().freeMembers).toHaveLength(1);
  });
});
