import { describe, expect, it } from 'vitest';
import { memberFrame } from '../../../core/geometry/member';
import { distance, EX, EY, EZ, sub, v3, type Vec3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT as D } from '../../../core/model/defaults';
import { boutVisible } from '../../../core/edition3d/barres';
import { boulonsDe, changerTout } from '../../../core/edition3d/ensemble';
import { plateFrame } from '../../../core/build/connections/geom';
import { poigneesDe, solidaires } from '../commandes/poignees';
import { essai, visee, type Essai } from './essai';
import { ajoutees, auRepos, avecUneBarre, barre, proche, tole } from './relire';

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

  it('pose un profil debout, où qu’il aille ; et couché si on le tourne', () => {
    const e = essai();
    const hauteur = (): Vec3 => memberFrame(ajoutees(e).at(-1) as Parameters<typeof memberFrame>[0]).az;
    // Dans la pente d'un portique, l'axe le moins aligné est X : `defaultUp` la coucherait.
    e.tape('B', '0,-9000,0', '@0,3000,600', '');
    expect(hauteur().x).toBeCloseTo(0, 6);
    expect(hauteur().z).toBeGreaterThan(0.95);
    e.tape('B', '0,-9000,0', '@4000,0,0', '');
    proche(hauteur(), EZ);
    // Un poteau regarde la portée.
    e.tape('B', '0,-9000,0', 'z4000', '');
    proche(hauteur(), EY);
    e.tape('B', 'A', '90', '2000,-9000,0', '@0,3000,0', '');
    expect(hauteur().z).toBeCloseTo(0, 6);
  });

  it('⚠ dans un bâtiment tourné, un poteau regarde la portée comme ses voisins', () => {
    const e = essai();
    e.tape('TOUT', 'RO', '3000,8000,0', '30');
    auRepos(e);
    const la = memberFrame(barre(e, '2-PG')).az;
    expect(Math.abs(la.x)).toBeGreaterThan(0.4);
    e.tape('B', 'R', 'poteau', '0,-9000,0', 'z4000', '');
    proche(memberFrame(ajoutees(e).at(-1) as Parameters<typeof memberFrame>[0]).az, la);
  });

  it('refuse deux points confondus, et garde le premier', () => {
    const e = essai();
    e.tape('B', '0,-5000,0', '@5,0,0');
    expect(e.journal()).toContain('au moins 20 mm');
    e.tape('@0,0,0');
    expect(e.journal()).not.toContain('impossible');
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

  it('garde le coin de deux barres, même tiré par celle qui s’arrête contre l’autre', () => {
    const e = avecUneBarre('0,-5000,0', '@4000,0,0', '@0,-2000,0');
    e.s.choisir(['LIBRE-L1', 'LIBRE-L2']);
    prendre(e, (x) => x.sorte === 'bout' && x.piece === 'LIBRE-L2' && x.bout === 'start');
    e.clic(v3(4300, -5200, 0));
    auRepos(e);
    proche(barre(e, 'LIBRE-L1').end, v3(4300, -5200, 0));
    proche(barre(e, 'LIBRE-L2').start, v3(4300, -5200, 0));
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

  it('ne le tire pas hors des pièces qu’il serre, et prévient s’il en entame le bord', () => {
    const e = essai();
    const id = [...boulonsDe(e.m())].find(([, x]) => x.pieces.includes('2-PG-PLA'))?.[0] as string;
    e.s.choisir([id]);
    const avant = e.depot.projet();
    prendre(e, (x) => x.sorte === 'entier');
    e.tape('@400,0,0');
    expect(e.depot.projet()).toBe(avant);
    expect(e.journal()).toMatch(/refusé\. Le trou sortirait du métal de P[A-Z]*\d/);
    e.s.executer('Changer le perçage', (p, m) => changerTout(p, m, [id], { percage: 90 }));
    expect(e.depot.projet()).not.toBe(avant);
    expect(e.journal()).toMatch(/⚠ Un trou entame un bord de la pièce/);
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
