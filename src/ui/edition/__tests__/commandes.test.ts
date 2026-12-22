import { describe, expect, it } from 'vitest';
import { memberFrame } from '../../../core/geometry/member';
import { distance, EX, EY, EZ, sub, v3, type Vec3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT as D } from '../../../core/model/defaults';
import { boutVisible } from '../../../core/edition3d/barres';
import { boulonsDe, changerTout } from '../../../core/edition3d/ensemble';
import { plateFrame } from '../../../core/build/connections/geom';
import { COMMANDES, LIBELLE_GROUPE, trouverCommande } from '../commandes/index';
import { poigneesDe, solidaires } from '../commandes/poignees';
import { essai, visee, type Essai } from './essai';

const barre = (e: Essai, id: string) => {
  const b = e.m().members.find((x) => x.id === id);
  if (!b) throw new Error(`barre ${id} absente`);
  return b;
};
const tole = (e: Essai, id: string) => {
  const b = e.m().plates.find((x) => x.id === id);
  if (!b) throw new Error(`tôle ${id} absente`);
  return b;
};
const auRepos = (e: Essai): void => {
  expect(e.s.lire().demande).toBeNull();
  expect(e.s.lire().commande).toBeNull();
};
const proche = (a: Vec3, b: Vec3, tol = 0.01): void => expect(distance(a, b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`).toBeLessThan(tol);
const ajoutees = (e: Essai) => e.m().members.filter((b) => b.id.startsWith('LIBRE-'));

/** Une barre à soi, loin du bâtiment : ce que l'on en fait se lit sans calcul. */
function avecUneBarre(...points: string[]): Essai {
  const e = essai();
  e.tape('B', ...(points.length > 0 ? points : ['0,-5000,0', '@4000,0,0']), '');
  return e;
}

describe('les noms des commandes', () => {
  it('ne désignent jamais deux commandes à la fois', () => {
    const vus = new Map<string, string>();
    for (const c of COMMANDES) {
      for (const a of new Set([c.nom.toUpperCase(), ...c.alias])) {
        expect(vus.get(a) ?? c.nom, `${a} : ${c.nom} et ${vus.get(a) ?? ''}`).toBe(c.nom);
        vus.set(a, c.nom);
        expect(trouverCommande(a)?.nom).toBe(c.nom);
        expect(trouverCommande(`_${a.toLowerCase()}`)?.nom).toBe(c.nom);
      }
      expect(c.aide.length).toBeGreaterThan(10);
      expect(LIBELLE_GROUPE[c.groupe]).toBeTruthy();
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
  ])('« %s » → %s', (tape, nom) => expect(trouverCommande(tape)?.nom).toBe(nom));

  it('ne devine pas ce qui est ambigu ou inconnu', () => {
    expect(trouverCommande('')).toBeNull();
    expect(trouverCommande('xyz')).toBeNull();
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

describe('percer et gruger', () => {
  it('perce à des cotes rondes, puis à un décalage du trou précédent', () => {
    const e = avecUneBarre();
    const b = barre(e, 'LIBRE-L1');
    const [f, h] = [memberFrame(b), 100];
    e.tape('PER', 'D', '22');
    e.clic(v3(203.4, -4970.2, h), 'LIBRE-L1', f.az, 'face');
    e.tape('@70,0', '');
    const trous = barre(e, 'LIBRE-L1').holes.map((t) => [Math.round(t.s), Math.round(Math.abs(t.at.y)), t.d]);
    expect(trous).toEqual([
      [205, 30, 22],
      [275, 30, 22],
    ]);
    expect(e.journal()).toContain('percé dans une pièce');
  });

  it('boulonne deux pièces serrées, ou n’en perce qu’une', () => {
    const e = essai();
    const [pl, avant] = [tole(e, '2-PG-PLA'), e.m().stats.boltCount];
    const { u, n } = plateFrame(pl);
    const q = { x: pl.origin.x + u.x * 5, y: pl.origin.y + u.y * 5, z: pl.origin.z + u.z * 5 };
    e.tape('PER');
    e.clic(q, '2-PG-PLA', n, 'sommet');
    expect(e.journal()).toMatch(/percé dans 2 pièces/);
    expect(e.m().stats.boltCount).toBe(avant + 1);
    e.s.annuler();
    e.tape('S');
    e.clic(q, '2-PG-PLA', n, 'sommet');
    expect(e.m().stats.boltCount).toBe(avant);
    expect(tole(e, '2-PG-PLA').holes).toHaveLength(pl.holes.length + 1);
  });

  it('grugue la semelle du côté cliqué', () => {
    const e = avecUneBarre();
    e.tape('GR');
    e.clic(v3(50, -5000, 100), 'LIBRE-L1');
    e.tape('120,30');
    const [n] = barre(e, 'LIBRE-L1').notches;
    expect(n?.side).toBe('sup');
    expect([n?.s0, n?.s1, n?.depth]).toEqual([0, 120, 30]);
    e.tape('GR');
    e.clic(v3(3950, -5000, -100), 'LIBRE-L1');
    e.tape('100', '100,900');
    expect(e.journal()).toContain('deux nombres');
    expect(e.journal()).toContain('sous la hauteur du profil');
  });
});

describe('barre', () => {
  it('se trace bout à bout, se ferme, et se corrige en chemin', () => {
    const e = essai();
    e.tape('B', 'P', 'ipe 210');
    expect(e.journal()).toContain('Profil inconnu : « ipe 210 »');
    e.tape('P', 'he160a', 'N', '355', 'R', 'lisse', '0,-5000,0', '@3000,0,0', '@0,-3000,0', 'U', '@0,-2000,0', 'C');
    auRepos(e);
    const l = ajoutees(e);
    expect(l).toHaveLength(3);
    expect(new Set(l.map((b) => `${b.profileId} ${b.grade} ${b.role}`))).toEqual(new Set(['HEA 160 S355 lisse']));
    proche(l[2]?.start as Vec3, v3(3000, -7000, 0));
    proche(l[2]?.end as Vec3, v3(0, -5000, 0));
  });

  it('refuse deux points confondus, et garde le premier', () => {
    const e = essai();
    e.tape('B', '0,-5000,0', '@5,0,0');
    expect(e.journal()).toContain('au moins 20 mm');
    e.tape('@500,0,0', '');
    expect(ajoutees(e)).toHaveLength(1);
  });
});

describe('tôle', () => {
  it('se pose contre la face cliquée, soudée sur sa barre', () => {
    const e = avecUneBarre();
    e.tape('T', 'E', '12');
    e.clic(v3(500, -5040, 100), 'LIBRE-L1', EZ);
    e.tape('@200,0', '@0,80', '@-200,0', '');
    auRepos(e);
    const [pl] = e.m().plates.filter((x) => x.id.startsWith('TOLE-'));
    expect(pl?.porteur).toBe('LIBRE-L1');
    expect(pl?.thickness).toBe(12);
    // Posée dessus : à mi-épaisseur, elle est à 6 mm de la semelle.
    expect(pl?.origin.z).toBeCloseTo(106, 3);
    expect(e.m().welds.find((w) => w.id === `${pl?.id ?? ''}-SO`)?.length).toBeCloseTo(560, 1);
    expect(e.s.selection()).toEqual([pl?.id]);
  });

  it('se trace par deux coins, ou par son centre', () => {
    const e = avecUneBarre();
    e.tape('REC');
    e.clic(v3(500, -5040, 100), 'LIBRE-L1', EZ);
    e.tape('200,80', 'REC', 'C');
    e.clic(v3(2000, -5000, 100), 'LIBRE-L1', EZ);
    e.tape('150,40');
    const [a, b] = e.m().plates.filter((x) => x.id.startsWith('TOLE-'));
    const cotes = (o: typeof a): number[] => [...new Set(o?.outline.map((q) => Math.round(Math.abs(q.y))))].concat([...new Set(o?.outline.map((q) => Math.round(Math.abs(q.z))))]);
    expect(cotes(a)).toEqual([100, 40]);
    expect(cotes(b)).toEqual([150, 40]);
    proche(b?.origin as Vec3, v3(2000, -5000, 105));
  });

  it('refuse un contour qui se croise, et rend la main au dernier sommet', () => {
    const e = avecUneBarre();
    e.tape('T');
    e.clic(v3(500, -5040, 100), 'LIBRE-L1', EZ);
    e.tape('@200,0', '@-200,80', '@200,0', '');
    expect(e.journal()).toContain('se croiseraient');
    expect(e.s.lire().demande).not.toBeNull();
    e.tape('');
    expect(e.m().plates.filter((x) => x.id.startsWith('TOLE-'))).toHaveLength(1);
  });

  it('dans un plan de travail choisi, prend son épaisseur de part et d’autre', () => {
    const e = avecUneBarre();
    e.tape('SCU', 'L', '#0,-5000,0', 'REC');
    e.clic(v3(500, -5000, -100), 'LIBRE-L1', EZ);
    e.tape('200,-150');
    const [pl] = e.m().plates.filter((x) => x.id.startsWith('TOLE-'));
    expect(pl?.origin.y).toBeCloseTo(-5000, 3);
    expect(pl?.porteur).toBe('LIBRE-L1');
  });
});

describe('platine, raidisseurs, soudure', () => {
  it('coiffe un bout sans changer la longueur hors tout', () => {
    const e = avecUneBarre();
    e.tape('PLA', 'E', '15');
    e.clic(v3(3900, -5000, 0), 'LIBRE-L1');
    e.tape('', '');
    auRepos(e);
    const [pl] = e.m().plates.filter((x) => x.id.startsWith('TOLE-'));
    expect(boutVisible(barre(e, 'LIBRE-L1'), 'end').x).toBeCloseTo(3985, 2);
    expect(pl?.origin.x).toBeCloseTo(3992.5, 2);
    const w = e.m().welds.find((x) => x.id === `${pl?.id ?? ''}-SO`);
    // Soudée sur tout le tour d'un IPE 200.
    expect(w?.pourtour).toBe(true);
    expect(w?.length).toBeGreaterThan(700);
  });

  it('raidit l’âme des deux côtés, avec les cordons sur semelles et âme', () => {
    const e = avecUneBarre();
    e.tape('RD');
    e.clic(v3(2000.4, -5000, 100), 'LIBRE-L1');
    e.tape('');
    const l = e.m().plates.filter((x) => x.id.startsWith('TOLE-'));
    expect(l.map((x) => x.kind)).toEqual(['raidisseur', 'raidisseur']);
    expect(l.every((x) => Math.abs(x.origin.x - 2000) < 1e-6)).toBe(true);
    expect(new Set(l.map((x) => x.mark)).size).toBe(1);
    expect(e.m().welds.filter((w) => w.id.startsWith('TOLE-'))).toHaveLength(4);
  });

  it('soude une barre sur une autre, à la gorge d’usage ou à celle que l’on tape', () => {
    const e = avecUneBarre();
    e.tape('B', '2000,-5000,100', '@0,0,1500', '', 'SOU');
    e.clic(v3(1000, -5000, 100), 'LIBRE-L1');
    e.clic(v3(2000, -5000, 200), 'LIBRE-L2');
    e.tape('', '5');
    auRepos(e);
    const w = e.m().welds.find((x) => x.id.startsWith('CORDON-'));
    expect(w?.between).toEqual(['LIBRE-L1', 'LIBRE-L2']);
    expect(w?.throat).toBe(5);
  });

  it('rattache une tôle en vrac à la barre sur laquelle on la soude, sans compter deux fois le cordon', () => {
    const e = avecUneBarre();
    // Dans le vide, puis soudée : c'est la barre qui la portera.
    e.tape('REC', '#1000,-5040,100', '200,80');
    const id = e.s.selection()[0] as string;
    expect(tole(e, id).porteur).toBeNull();
    e.tape('SOU');
    e.clic(v3(1000, -5000, 100), 'LIBRE-L1');
    e.clic(v3(1100, -5000, 105), id);
    e.tape('', '');
    expect(tole(e, id).porteur).toBe('LIBRE-L1');
    expect(e.m().welds.filter((w) => w.between.includes(id))).toHaveLength(1);
  });
});

describe('organiser', () => {
  it('efface, annule, rétablit', () => {
    const e = essai();
    const n = e.m().members.length;
    e.s.choisir(['PT-01']);
    e.tape('E');
    expect(e.m().members.length).toBeLessThan(n);
    expect(e.s.selection()).toEqual([]);
    e.tape('U');
    expect(e.m().members).toHaveLength(n);
    expect(e.journal()).toContain('Annulé : Effacer 1 objet.');
    e.tape('REDO');
    expect(e.m().members.length).toBeLessThan(n);
    e.tape('REDO');
    expect(e.journal()).toContain('Rien à rétablir.');
  });

  it('rend au générateur ce que la main avait changé', () => {
    const e = essai();
    const avant = barre(e, 'PA-g3-1').start;
    e.s.choisir(['PA-g3-1']);
    e.tape('RG');
    expect(e.journal()).toContain('n’ont pas de retouche');
    e.tape('D', '@0,0,40', 'RG');
    proche(barre(e, 'PA-g3-1').start, avant);
    expect(e.depot.projet().retouches3d.barres).toEqual({});
  });

  it('choisit les semblables, un repère, un profil', () => {
    const e = essai();
    e.s.choisir(['PA-g3-1']);
    e.tape('SEM');
    const pannes = e.m().members.filter((b) => b.role === 'panne');
    expect(e.s.selection()).toHaveLength(pannes.length);
    e.tape('RECH', 'po1');
    expect(e.s.selection()).toEqual(e.m().members.filter((b) => b.mark === 'PO1').map((b) => b.id));
    e.tape('RECH', 'ipe360');
    expect(e.s.selection().every((id) => [...e.m().members, ...e.m().haunches].find((b) => b.id === id)?.profileId === 'IPE 360')).toBe(true);
    e.tape('RECH', 'zzz');
    expect(e.journal()).toContain('rien ne répond à « zzz »');
  });

  it('choisit les boulons semblables', () => {
    const e = essai();
    const [b] = boulonsDe(e.m()).keys();
    e.s.choisir([b as string]);
    e.tape('SEM');
    expect(e.s.selection().length).toBeGreaterThan(10);
  });

  it('change le profil, la nuance, et les copie d’une pièce à l’autre', () => {
    const e = avecUneBarre();
    e.tape('B', '0,-7000,0', '@4000,0,0', '');
    e.s.choisir(['LIBRE-L1']);
    e.tape('CH', 'P', 'HEB 200', 'CH', 'N', 'S355');
    expect([barre(e, 'LIBRE-L1').profileId, barre(e, 'LIBRE-L1').grade]).toEqual(['HEB 200', 'S355']);
    e.tape('MA');
    e.clic(v3(0, -5000, 0), 'LIBRE-L1');
    e.clic(v3(0, -7000, 0), 'LIBRE-L2');
    e.tape('');
    expect([barre(e, 'LIBRE-L2').profileId, barre(e, 'LIBRE-L2').grade]).toEqual(['HEB 200', 'S355']);
  });

  it('copie, puis colle ailleurs', () => {
    const e = avecUneBarre();
    e.tape('COLLER');
    expect(e.journal()).toContain('rien n’a été copié');
    e.s.choisir(['LIBRE-L1']);
    e.s.copierAuPressePapiers();
    e.tape('COLLER', '#0,-8000,0');
    proche(barre(e, 'LIBRE-L2').start, v3(0, -8000, 0));
    expect(e.s.selection()).toEqual(['LIBRE-L2']);
  });

  it('pilote la vue', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('ISO', 'Z', '', 'Z', 'T', 'MAS', 'AFF');
    expect(e.vue.appels).toEqual(['isoler LIBRE-L1', 'cadrer LIBRE-L1', 'cadrer tout', 'masquer LIBRE-L1', 'afficher']);
  });

  it('mesure', () => {
    const e = essai();
    e.tape('DI', '#0,0,0', '#3000,4000,0');
    expect(e.journal()).toContain('Distance 5000,0 mm — ΔX 3000,0, ΔY 4000,0');
  });

  it('refuse une retouche qui rendrait le projet invalide, et dit pourquoi', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    const p = e.depot.projet();
    const r = e.s.executer('Casser', (q) => ({ freeMembers: q.freeMembers.map((b) => ({ ...b, end: b.start })), retouches3d: q.retouches3d }));
    expect(r).toBeNull();
    expect(e.depot.projet()).toBe(p);
    expect(e.journal()).toContain('Casser : refusé.');
    e.s.executer('Exploser', () => {
      throw new Error('boum');
    });
    expect(e.journal()).toContain('Exploser : impossible ici (boum).');
  });
});

describe('choisir à la main', () => {
  it('ajoute, retire, bascule, et lâche tout dans le vide', () => {
    const e = essai();
    const q = v3(0, 0, 0);
    e.s.cliquer(visee(q, '2-PG'), 'ajouter');
    e.s.cliquer(visee(q, '2-TG'), 'ajouter');
    e.s.cliquer(visee(q, '2-TG'), 'ajouter');
    expect(e.s.selection()).toEqual(['2-PG', '2-TG']);
    e.s.cliquer(visee(q, '2-PG'), 'retirer');
    e.s.cliquer(visee(q), 'retirer');
    expect(e.s.selection()).toEqual(['2-TG']);
    e.s.cliquer(visee(q, '2-TG'), 'basculer');
    expect(e.s.selection()).toEqual([]);
    e.s.fenetre({ pieces: ['2-PG', '2-TG'] }, 'ajouter');
    e.s.cliquer(visee(q), 'ajouter');
    expect(e.s.selection()).toEqual([]);
    expect(e.s.precedente()).toEqual(['2-PG', '2-TG']);
  });

  it('oublie ce qui n’existe plus', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1', '2-PG']);
    e.s.annuler();
    expect(e.s.selection()).toEqual(['2-PG']);
  });
});

describe('poignées', () => {
  const prendre = (e: Essai, filtre: (x: ReturnType<typeof poigneesDe>[number]) => boolean) => {
    const toutes = poigneesDe(e.depot.projet(), e.m(), e.s.selection());
    const [x] = toutes.filter(filtre);
    if (!x) throw new Error('poignée absente');
    e.s.attraper(solidaires(x, toutes));
    return x;
  };

  it('tire ensemble les bouts qui se touchent', () => {
    const e = avecUneBarre('0,-5000,0', '@4000,0,0', '@0,-2000,0');
    e.s.choisir(['LIBRE-L1', 'LIBRE-L2']);
    prendre(e, (x) => x.sorte === 'bout' && x.piece === 'LIBRE-L1' && x.bout === 'end');
    e.tape('@300,0,0');
    auRepos(e);
    proche(boutVisible(barre(e, 'LIBRE-L1'), 'end'), v3(4300, -5000, 0));
    proche(barre(e, 'LIBRE-L2').start, v3(4300, -5000, 0));
    proche(barre(e, 'LIBRE-L2').end, v3(4000, -7000, 0));
  });

  it('déplace la pièce par son milieu, ou en laisse une copie', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    prendre(e, (x) => x.sorte === 'entier');
    e.tape('z100');
    proche(barre(e, 'LIBRE-L1').start, v3(0, -5000, 100));
    prendre(e, (x) => x.sorte === 'entier');
    e.tape('C', 'z100', 'z200', '');
    expect(ajoutees(e)).toHaveLength(3);
  });

  it('écarte un bord de tôle, sort un angle', () => {
    const e = avecUneBarre();
    e.tape('REC');
    e.clic(v3(500, -5040, 100), 'LIBRE-L1', EZ);
    e.tape('200,80');
    const id = e.s.selection()[0] as string;
    const largeur = (): number => Math.max(...tole(e, id).outline.map((q) => q.y)) - Math.min(...tole(e, id).outline.map((q) => q.y));
    const { u } = plateFrame(tole(e, id));
    const bord = prendre(e, (x) => x.sorte === 'bord' && Math.abs((x.p.x - tole(e, id).origin.x) * u.x) > 90);
    e.tape(`@${bord.p.x > tole(e, id).origin.x ? 50 : -50},33,0`);
    expect(largeur()).toBeCloseTo(250, 2);
    expect(tole(e, id).outline).toHaveLength(4);
    prendre(e, (x) => x.sorte === 'sommet');
    e.tape('@0,-10,0');
    expect(e.depot.faites().filter((x) => x === 'Redessiner une tôle')).toHaveLength(2);
  });

  it('allonge un jarret par sa pointe, et le creuse par son talon', () => {
    const e = essai();
    e.s.choisir(['2-JG']);
    const h = () => e.m().haunches.find((x) => x.id === '2-JG');
    const l = distance(h()?.root as Vec3, h()?.tip as Vec3);
    const pointe = prendre(e, (x) => x.sorte === 'pointe');
    const d = 'dir' in pointe ? pointe.dir : EX;
    e.tape(`@${d.x * 200},${d.y * 200},${d.z * 200}`);
    expect(distance(h()?.root as Vec3, h()?.tip as Vec3)).toBeCloseTo(l + 200, 0);
    const hauteur = h()?.rootDepth as number;
    const talon = prendre(e, (x) => x.sorte === 'talon');
    const b = 'dir' in talon ? talon.dir : EY;
    e.tape(`@${b.x * 30},${b.y * 30},${b.z * 30}`);
    expect(h()?.rootDepth).toBeCloseTo(hauteur + 30, 0);
  });

  it('déplace le boulon entier par un de ses trous, ou ce trou seul', () => {
    const e = essai();
    e.s.choisir(['2-PG-PLA']);
    const n = e.m().stats.boltCount;
    const t = prendre(e, (x) => x.sorte === 'trou');
    e.s.viser(visee(v3(t.p.x + 5, t.p.y, t.p.z)));
    e.tape('4');
    expect(e.m().stats.boltCount).toBe(n);
    expect(e.journal()).not.toContain('⚠');
    const seul = prendre(e, (x) => x.sorte === 'trou');
    e.s.viser(visee(v3(seul.p.x + 5, seul.p.y, seul.p.z)));
    e.tape('S', '15');
    expect(e.m().stats.boltCount).toBe(n - 1);
    expect(e.journal()).toMatch(/⚠ Un trou n’a plus rien en face de lui \(PO2, file 3/);
  });

  it('déplace un boulon par lui-même', () => {
    const e = essai();
    const [id, b] = [...boulonsDe(e.m())].find(([, x]) => x.pieces.includes('2-PG-PLA')) ?? [];
    e.s.choisir([id as string]);
    const p = prendre(e, (x) => x.sorte === 'entier');
    proche(p.p, b?.at as Vec3);
    e.tape('@4,0,0');
    const [suivi] = e.s.selection();
    proche(sub(boulonsDe(e.m()).get(suivi as string)?.at as Vec3, p.p), v3(4, 0, 0), 0.2);
  });
});

it('le projet de départ n’est jamais touché', () => {
  expect(D.freeMembers).toEqual([]);
  expect(D.retouches3d.barres).toEqual({});
});

describe('ce qui ne se relirait pas', () => {
  it('se refuse à la commande : une pièce envoyée à deux kilomètres', () => {
    const e = essai();
    e.s.choisir(['PT-01']);
    const avant = e.depot.projet();
    e.tape('D', 'x2000000');
    expect(e.depot.projet()).toBe(avant);
    expect(e.journal()).toMatch(/refusé.*plus d’un kilomètre/);
  });

  it('se refuse aussi quand seul le lecteur de fichiers le verrait : un trou de deux mètres', () => {
    const e = essai();
    const b = [...boulonsDe(e.m()).keys()][0] as string;
    e.s.choisir([b]);
    const avant = e.depot.projet();
    expect(e.s.executer('Changer le perçage', (p, m) => changerTout(p, m, [b], { percage: 2000 }))).toBeNull();
    expect(e.depot.projet()).toBe(avant);
    expect(e.journal()).toContain('refusé');
  });
});
