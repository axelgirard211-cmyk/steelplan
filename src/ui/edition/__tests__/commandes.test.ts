import { describe, expect, it } from 'vitest';
import { distance, v3, type Vec3 } from '../../../core/math/vec3';
import { boutVisible } from '../../../core/edition3d/barres';
import { COMMANDES, REPERTOIRE } from '../commandes/index';
import { essai, visee } from './essai';
import { ajoutees, auRepos, avecUneBarre, barre, proche } from './relire';

describe('les noms des commandes', () => {
  it('ne désignent jamais deux commandes à la fois', () => {
    const vus = new Map<string, string>();
    for (const c of COMMANDES) {
      for (const a of new Set([c.nom.toUpperCase(), ...c.alias])) {
        expect(vus.get(a) ?? c.nom, `${a} : ${c.nom} et ${vus.get(a) ?? ''}`).toBe(c.nom);
        vus.set(a, c.nom);
        expect(REPERTOIRE.trouver(a)?.nom).toBe(c.nom);
        expect(REPERTOIRE.trouver(`_${a.toLowerCase()}`)?.nom).toBe(c.nom);
      }
      expect(c.aide.length).toBeGreaterThan(10);
    }
  });

  it.each([
    ['D', 'deplacer'],
    ['co', 'copier'],
    ['trim', 'ajuster'],
    ['prolonge', 'ajuster'],
    ['Étirer', 'etirer'],
    ['etir', 'etirer'],
    ['réseau', 'reseau'],
    ['tout choisir', 'tout'],
  ])('« %s » → %s', (tape, nom) => expect(REPERTOIRE.trouver(tape)?.nom).toBe(nom));

  it('ne devine pas ce qui est ambigu ou inconnu', () => {
    expect(REPERTOIRE.trouver('')).toBeNull();
    expect(REPERTOIRE.trouver('xyz')).toBeNull();
    const e = essai();
    e.tape('xyz');
    expect(e.journal()).toContain('Commande inconnue : « xyz »');
    e.tape('?');
    expect(e.journal()).toContain('Déplace les pièces choisies');
  });
});

describe('déplacer', () => {
  it('demande les pièces, puis deux points', () => {
    const e = essai();
    e.tape('D');
    expect(e.s.lire().demande?.attend).toBe('selection');
    const avant = barre(e, 'PA-g3-1').start;
    e.clic(avant, 'PA-g3-1');
    e.tape('');
    e.clic(avant);
    e.tape('z50');
    auRepos(e);
    proche(barre(e, 'PA-g3-1').start, { ...avant, z: avant.z + 50 });
    expect(e.s.selection()).toEqual(['PA-g3-1']);
    expect(e.depot.faites()).toEqual(['Déplacer 1 objet']);
  });

  it('prend la sélection déjà faite, et un déplacement tapé d’emblée', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('d', '@0;0;12,5');
    proche(barre(e, 'LIBRE-L1').start, v3(0, -5000, 12.5));
    e.tape('', 'y-100');
    proche(barre(e, 'LIBRE-L1').start, v3(0, -5100, 12.5));
    // Une longueur et un angle ne disent jamais un point : ils disent aussi de combien l'on déplace.
    e.tape('', '@300<90', '', '100<0');
    proche(barre(e, 'LIBRE-L1').start, v3(100, -4800, 12.5));
  });

  it('prend une distance vers le pointeur', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('D', '#0,-5000,0');
    e.s.viser(visee(v3(37, -5000, 0)));
    e.tape('250');
    proche(barre(e, 'LIBRE-L1').start, v3(250, -5000, 0));
  });

  it('se quitte sans rien changer, par Échap comme par Entrée', () => {
    const e = avecUneBarre();
    const p = e.depot.projet();
    e.s.choisir(['LIBRE-L1']);
    e.tape('D', '#0,0,0');
    e.s.echapper();
    auRepos(e);
    e.tape('D', '#0,0,0', '');
    auRepos(e);
    expect(e.depot.projet()).toBe(p);
    e.s.echapper();
    expect(e.s.selection()).toEqual([]);
    e.tape('P');
    expect(e.s.selection()).toEqual(['LIBRE-L1']);
  });

  it('montre d’avance où iront les pièces', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('D', '#0,0,0');
    const [t] = e.s.lire().demande?.apercu?.(visee(v3(0, 0, 300))).mouvements ?? [];
    proche(t?.point(v3(1, 2, 3)) as Vec3, v3(1, 2, 303));
  });

  it('dit ce qu’il ne comprend pas, et redemande', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('D', 'n’importe quoi');
    expect(e.journal()).toContain('Saisie non comprise');
    expect(e.s.lire().demande).not.toBeNull();
    e.tape('#0,0,0', '250');
    // Sans pointeur, 250 n'a pas de direction.
    expect(e.journal()).toContain('Pointez d’abord la direction');
  });

  it('⚠ après une faute de frappe, le déplacement annoncé par la demande se tape encore', () => {
    const e = avecUneBarre();
    const avant = ajoutees(e)[0]?.start as Vec3;
    e.s.choisir(['LIBRE-L1']);
    e.tape('D', '@0;0;x', '@0,0,250');
    auRepos(e);
    proche(ajoutees(e)[0]?.start as Vec3, { ...avant, z: avant.z + 250 });
    // « DE » abandonné en route n'y change rien non plus.
    e.tape('D', 'DE', '', 'z-250');
    auRepos(e);
    proche(ajoutees(e)[0]?.start as Vec3, avant);
  });
});

describe('les points', () => {
  it('se prennent à un décalage d’un autre, ou au milieu de deux', () => {
    const e = essai();
    e.tape('B', 'DE');
    e.clic(v3(1000, -5000, 0));
    e.tape('40,60,0', 'M2');
    e.clic(v3(0, -8000, 0));
    e.clic(v3(4000, -8000, 0));
    e.tape('');
    const [b] = ajoutees(e);
    proche(b?.start as Vec3, v3(1040, -4940, 0));
    proche(b?.end as Vec3, v3(2000, -8000, 0));
  });

  it('se lisent dans le plan de travail', () => {
    const e = essai();
    e.tape('SCU', 'P', '#6000,-3000,0', 'B', '0,0', '0,2500', '@1000<0', '');
    const [a, b] = ajoutees(e);
    proche(a?.end as Vec3, v3(6000, -3000, 2500));
    proche(b?.end as Vec3, v3(6000, -2000, 2500));
    e.tape('SCU', 'A');
    expect(e.s.planFixe()).toBeNull();
  });
});

describe('copier, tourner, retourner', () => {
  it('pose une copie à chaque clic, jusqu’à Entrée', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('CO', '#0,0,0', '@0,0,500', '@0,0,1000', '');
    auRepos(e);
    expect(ajoutees(e).map((b) => b.start.z).sort((a, b) => a - b)).toEqual([0, 500, 1000]);
  });

  it('tourne d’un angle, ou d’une direction à une autre', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('RO', '#0,-5000,0', '90');
    proche(barre(e, 'LIBRE-L1').end, v3(0, -1000, 0));
    e.tape('RO', '#0,-5000,0');
    e.clic(v3(0, -4000, 0));
    e.clic(v3(1000, -5000, 0));
    proche(barre(e, 'LIBRE-L1').end, v3(4000, -5000, 0));
    e.tape('RO', '#0,-5000,0', 'Y', '-30');
    expect(barre(e, 'LIBRE-L1').end.z).toBeCloseTo(2000, 3);
  });

  it('tourne une copie, et laisse l’original', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('RO', '#0,-5000,0', 'C', '90');
    expect(ajoutees(e)).toHaveLength(2);
    proche(barre(e, 'LIBRE-L1').end, v3(4000, -5000, 0));
  });

  it('retourne de part et d’autre du faîtage, d’un plan ou de deux points', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('MI', 'F', '');
    proche(barre(e, 'LIBRE-L2').start, v3(0, 25000, 0));
    e.s.choisir(['LIBRE-L1']);
    e.tape('MI', 'X', '#5000,0,0', 'O');
    proche(barre(e, 'LIBRE-L1').start, v3(10000, -5000, 0));
    e.tape('MI', '#0,0,0', '@1000,0,0', 'O');
    proche(barre(e, 'LIBRE-L1').start, v3(10000, 5000, 0));
  });
});

describe('étirer', () => {
  it('tire les abouts entourés, déplace ce qui est pris en entier, et laisse le reste', () => {
    const e = avecUneBarre('0,-5000,0', '@4000,0,0', '@0,-2000,0');
    e.tape('ET');
    e.s.fenetre({ pieces: ['LIBRE-L2'], bouts: [{ piece: 'LIBRE-L1', bout: 'end' }] }, 'ajouter');
    e.tape('', '@500,0,0');
    auRepos(e);
    proche(barre(e, 'LIBRE-L1').start, v3(0, -5000, 0));
    proche(boutVisible(barre(e, 'LIBRE-L1'), 'end'), v3(4500, -5000, 0));
    proche(barre(e, 'LIBRE-L2').end, v3(4500, -7000, 0));
  });

  it('prend le bout le plus proche du clic', () => {
    const e = avecUneBarre();
    e.tape('S');
    e.clic(v3(300, -5000, 100), 'LIBRE-L1');
    e.tape('', '#0,-5000,0', '@-700,0,0');
    proche(barre(e, 'LIBRE-L1').start, v3(-700, -5000, 0));
    proche(barre(e, 'LIBRE-L1').end, v3(4000, -5000, 0));
  });
});

describe('réseau, décaler, aligner', () => {
  it('répète en ligne, en rangées et en rond', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('RE', 'L', '@0,0,300', '4');
    expect(ajoutees(e)).toHaveLength(4);
    e.s.annuler();
    e.tape('RE', 'R', '#0,0,0', '@0,0,300', '3', '@0,-500,0', '2');
    expect(ajoutees(e)).toHaveLength(6);
    e.s.annuler();
    e.tape('RE', 'P', '#0,-9000,0', '4', '360');
    expect(ajoutees(e)).toHaveLength(4);
    expect(ajoutees(e).some((b) => distance(b.start, v3(4000, -9000, 0)) < 0.01)).toBe(true);
  });

  it('refuse un réseau démesuré', () => {
    const e = essai();
    e.tape('TOUT', 'RE', 'L', '@0,100000,0', '100');
    expect(e.journal()).toContain('c’est trop');
    expect(e.depot.faites()).toEqual([]);
  });

  it('copie en parallèle, du côté que l’on montre', () => {
    const e = avecUneBarre();
    e.tape('DEC', '800');
    e.clic(v3(2000, -5000, 0), 'LIBRE-L1');
    e.clic(v3(2000, -9000, 0));
    e.tape('');
    proche(barre(e, 'LIBRE-L2').start, v3(0, -5800, 0));
    expect(e.s.reglages().decalage).toBe(800);
  });

  it('amène deux points sur deux autres', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('AL', '#0,-5000,0', '#1000,-6000,0', '#4000,-5000,0', '#1000,-6000,3000', '');
    proche(barre(e, 'LIBRE-L1').start, v3(1000, -6000, 0));
    proche(barre(e, 'LIBRE-L1').end, v3(1000, -6000, 4000));
  });
});

describe('ajuster, raccorder, couper, joindre, longueur', () => {
  it('prolonge jusqu’à une face, d’équerre ou à fleur, avec un jeu', () => {
    const e = avecUneBarre('0,-5000,0', '@4000,0,0');
    e.tape('B', '4500,-9000,0', '@0,8000,0', '');
    // La face de l'âme du second, en X = 4500 − tw/2.
    const face = v3(4497.2, -5000, 0);
    e.tape('AJ');
    e.clic(face, 'LIBRE-L2', v3(-1, 0, 0), 'face');
    e.clic(v3(3900, -5000, 90), 'LIBRE-L1');
    e.tape('');
    auRepos(e);
    expect(boutVisible(barre(e, 'LIBRE-L1'), 'end').x).toBeCloseTo(4497.2, 1);
    e.tape('AJ');
    e.clic(face, 'LIBRE-L2', v3(-1, 0, 0), 'face');
    e.tape('J', '15');
    e.clic(v3(4400, -5000, 90), 'LIBRE-L1');
    e.tape('');
    expect(boutVisible(barre(e, 'LIBRE-L1'), 'end').x).toBeCloseTo(4482.2, 1);
  });

  it('dit pourquoi une barre parallèle à la face ne s’ajuste pas', () => {
    const e = avecUneBarre();
    e.tape('AJ', 'P', '#0,0,0', 'Y');
    e.clic(v3(3900, -5000, 0), 'LIBRE-L1');
    expect(e.journal()).toContain('parallèle à cette face');
    expect(e.s.lire().demande).not.toBeNull();
  });

  it('raccorde deux barres d’onglet', () => {
    const e = avecUneBarre('0,-5000,0', '@4000,0,0');
    e.tape('B', '4300,-4500,0', '@0,3000,0', '', 'RA');
    e.clic(v3(3900, -5000, 0), 'LIBRE-L1');
    e.clic(v3(3900, -5000, 0), 'LIBRE-L1');
    expect(e.journal()).toContain('cliquez une autre barre');
    e.clic(v3(4300, -4400, 0), 'LIBRE-L2');
    auRepos(e);
    proche(barre(e, 'LIBRE-L1').end, v3(4300, -5000, 0), 0.1);
    proche(barre(e, 'LIBRE-L2').start, v3(4300, -5000, 0), 0.1);
  });

  it('coupe ici, à une distance du bout, ou retire un tronçon', () => {
    const e = avecUneBarre();
    e.tape('CU');
    e.clic(v3(1500, -5000, 100), 'LIBRE-L1');
    e.tape('');
    expect(ajoutees(e).map((b) => Math.round(distance(b.start, b.end))).sort()).toEqual([1500, 2500]);
    expect(e.s.selection()).toHaveLength(2);
    e.tape('J');
    expect(ajoutees(e)).toHaveLength(1);
    expect(distance(ajoutees(e)[0]?.start as Vec3, ajoutees(e)[0]?.end as Vec3)).toBeCloseTo(4000, 3);

    const [seule] = ajoutees(e);
    e.tape('CU');
    e.clic(v3(1500, -5000, 100), seule?.id);
    e.tape('1200');
    expect(ajoutees(e).map((b) => Math.round(distance(b.start, b.end))).sort()).toEqual([1200, 2800]);
    e.s.annuler();
    e.tape('CU');
    e.clic(v3(1000, -5000, 100), seule?.id);
    e.clic(v3(1600, -5000, 100), seule?.id);
    expect(ajoutees(e).map((b) => Math.round(distance(b.start, b.end))).sort()).toEqual([1000, 2400]);
  });

  it('donne une longueur, ou l’allonge', () => {
    const e = avecUneBarre();
    e.tape('LO', '+150');
    e.clic(v3(3900, -5000, 0), 'LIBRE-L1');
    e.tape('', 'LO', '3000');
    e.clic(v3(100, -5000, 0), 'LIBRE-L1');
    e.tape('');
    proche(barre(e, 'LIBRE-L1').end, v3(4150, -5000, 0));
    proche(barre(e, 'LIBRE-L1').start, v3(1150, -5000, 0));
  });
});
