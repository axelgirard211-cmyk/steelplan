import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { plateFrame } from '../../build/connections/geom';
import { piece, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import type { Plate, StructuralModel } from '../../build/types';
import { memberFrame, type Member } from '../../geometry/member';
import { add, distance, scale, v3, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { estAjoutee } from '../../model/retouches3d';
import type { Bout } from '../../geometry/coupeDAbout';
import type { Retouche } from '../carnet';
import { copier } from '../copier';
import { couper, joindre } from '../couper';
import { effacer, rendreAuGenerateur } from '../effacer';
import { changerTout } from '../ensemble';
import { piecesDe } from '../lexique';
import { rotation, translation, type Mouvement } from '../mouvement';
import { deplacer, etirer } from '../mouvoir';
import { coiffer } from '../poser';
import { redimensionner } from '../regler';
import { redessiner } from '../tracer';

/**
 * DEUX JUMEAUX : le même bâtiment, l'un resté sur ses files, l'autre mené ailleurs d'un bloc. Le
 * même geste, fait aux deux, doit les laisser jumeaux — mêmes pièces, mêmes repères, même place les
 * unes par rapport aux autres, mêmes remarques.
 *
 * ⚠ Chaque cas ci-dessous les séparait. Le bâtiment en place ne se voyait pas faux ; c'est l'autre
 * qui le disait, ou l'inverse.
 */
type Geste = (p: ProjectParams, m: StructuralModel, t: Mouvement) => Retouche;

const bouger = (id: string, pas: Vec3): Geste => (p, m, t) => deplacer(p, m, [id], translation(t.direction(pas)));
const oter = (...ids: string[]): Geste => (p, m) => effacer(p, m, ids);
const rendre = (...ids: string[]): Geste => (p, m) => rendreAuGenerateur(p, m, ids);
const fait = <T extends Retouche>(r: T | string): T => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};
const scier = (id: string, s0: number, s1 = s0): Geste => (p, m) => fait(couper(p, m, id, s0, s1));
const tirer = (piece: string, bout: Bout, pas: Vec3): Geste => (p, m, t) => etirer(p, m, { pieces: [], bouts: [{ piece, bout }] }, t.direction(pas));
/** Une file entière, recopiée à côté d'elle. */
const recopier = (file: number, pas: Vec3): Geste => (p, m, t) =>
  copier(p, m, piecesDe(m).filter((id) => id.startsWith(`${file}-`)), [translation(t.direction(pas))]);
const platine = (id: string, bout: Bout): Geste => (p, m) => fait(coiffer(p, m, id, bout, { epaisseur: 15, nuance: 'S275', largeur: 160, hauteur: 160 }) ?? 'refusée');
const rejoindre = (role: Member['role']): Geste => (p, m) => fait(joindre(p, m, m.members.filter((b) => b.role === role && estAjoutee(b.id)).map((b) => b.id)));

const Z = v3(0, 0, 1);
const AILLEURS: readonly (readonly [string, Mouvement])[] = [
  ['glissé et relevé', translation(v3(12_000, 7000, 500))],
  ['tourné de trente degrés', rotation(v3(3000, 8000, 0), Z, 30)],
  ['retourné', rotation(v3(15_000, 10_000, 0), Z, 180)],
];

const faire = (p: ProjectParams, geste: Geste, t: Mouvement): ProjectParams => ({ ...p, ...geste(p, buildProject(p), t) });
const EN_PLACE = translation(v3(0, 0, 0));

function milieuDe(pl: Plate): Vec3 {
  const { u, v } = plateFrame(pl);
  const n = pl.outline.length;
  return add(pl.origin, add(scale(u, pl.outline.reduce((s, q) => s + q.y, 0) / n), scale(v, pl.outline.reduce((s, q) => s + q.z, 0) / n)));
}

const dixieme = (v: number): number => Math.round(v * 10) / 10;

/** Tout ce qui distingue le second du premier, une fois le premier mené au même endroit. */
function ecarts(a: StructuralModel, b: StructuralModel, t: Mouvement): string[] {
  const noms = (m: StructuralModel): string[] => [...m.members, ...m.haunches, ...m.plates].map((x) => `${x.id} ${x.mark}`);
  const dits = (m: StructuralModel): string[] => m.constats.map((c) => `${c.piece} : ${c.message}`);
  const cordons = (m: StructuralModel): string[] => m.welds.map((w) => `${w.id} ${w.type} a${w.throat} × ${dixieme(w.length)}`);
  const seuls = (x: readonly string[], y: readonly string[], ou: string): string[] => x.filter((q) => !y.includes(q)).map((q) => `${ou} : ${q}`);
  const [barres, toles] = [new Map(b.members.map((x) => [x.id, x])), new Map(b.plates.map((x) => [x.id, x]))];
  const loin = (id: string, q: Vec3, la: Vec3 | undefined): string[] => (la && distance(t.point(q), la) > 0.05 ? [`${id} à ${distance(t.point(q), la).toFixed(2)} mm`] : []);
  return [
    ...seuls(noms(a), noms(b), 'en place seulement'),
    ...seuls(noms(b), noms(a), 'ailleurs seulement'),
    ...seuls(dits(a), dits(b), 'dit en place seulement'),
    ...seuls(dits(b), dits(a), 'dit ailleurs seulement'),
    ...seuls(cordons(a), cordons(b), 'soudé en place seulement'),
    ...seuls(cordons(b), cordons(a), 'soudé ailleurs seulement'),
    // Deux cordons pareils, sur les deux lèvres d'une même fente, peuvent s'échanger.
    ...a.welds.filter((w) => !b.welds.some((x) => x.type === w.type && distance(t.point(w.at), x.at) < 0.05)).map((w) => `le cordon ${w.id} n’est plus au même endroit`),
    ...a.members.flatMap((x) => {
      const y = barres.get(x.id);
      if (!y) return [];
      const vrille = distance(t.direction(memberFrame(x).az), memberFrame(y).az) > 1e-4 ? [`${x.id} a tourné sur elle-même`] : [];
      return [...loin(x.id, x.start, y.start), ...loin(x.id, x.end, y.end), ...vrille];
    }),
    ...a.plates.flatMap((x) => {
      const y = toles.get(x.id);
      return y ? loin(x.id, milieuDe(x), milieuDe(y)) : [];
    }),
  ];
}

/** Les gestes d'avant le départ, ceux d'après, et le modèle du premier : à quoi l'on voit que le cas est bien celui-là. */
interface Cas {
  readonly nom: string;
  readonly projet?: ProjectParams;
  readonly avant?: readonly Geste[];
  readonly apres?: readonly Geste[];
  readonly temoin: (m: StructuralModel) => void;
}

const projet = (nom: string): ProjectParams => new Map(projetsDEpreuve()).get(nom) as ProjectParams;
const eclisse = projet('batiment-industriel, éclissé');
const ferme = projet('ferme-treillis');
const petiteCorniere: ProjectParams = { ...D, connections: { ...D.connections, purlinCleat: { ...D.connections.purlinCleat, profile: 'L 60x60x6' } } };
const grosTubes: ProjectParams = { ...ferme, bracing: { ...ferme.bracing, roof: { ...ferme.bracing.roof, profile: 'CHS 114.3x5' } } };
const genouBas: ProjectParams = { ...D, frame: { ...D.frame, haunch: { ...D.frame.haunch, depth: 365 } } };
const enK: ProjectParams = { ...D, bracing: { ...D.bracing, wall: { ...D.bracing.wall, shape: 'k' }, gable: { ...D.bracing.gable, shape: 'k' } } };
/** Une porte dont le linteau arrive sur ses montants à la hauteur d'une lisse. */
const porte: ProjectParams = {
  ...D,
  ouvertures: { ...D.ouvertures, enabled: true, items: [{ id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 3000, hauteur: 2200, allege: 0 }] },
};
const auBord = (m: StructuralModel): string[] => m.constats.filter((c) => c.nature === 'au-bord').map((c) => c.piece);

const CAS: readonly Cas[] = [
  {
    nom: 'une lierne déplacée, puis tout le bâtiment',
    avant: [bouger('LN-g3-2-1', v3(262, -15, 62))],
    temoin: (m) => expect(distance(piece(m.members, 'LN-g3-2-1').start, piece(buildProject(D).members, 'LN-g3-2-1').start)).toBeCloseTo(Math.hypot(262, 15, 62), 3),
  },
  {
    nom: 'une diagonale déplacée, puis tout le bâtiment',
    avant: [bouger('CVP-0-0-d1', v3(180, 0, -240))],
    temoin: (m) => expect(distance(piece(m.members, 'CVP-0-0-d1').start, piece(buildProject(D).members, 'CVP-0-0-d1').start)).toBeGreaterThan(100),
  },
  {
    nom: 'un poteau effacé, dont les diagonales restent où elles étaient',
    apres: [oter('0-PG')],
    temoin: (m) => expect(m.members.some((b) => b.id === '0-PG')).toBe(false),
  },
  {
    nom: 'un poteau avancé de trente centimètres, dont les diagonales gardent leurs goussets',
    apres: [bouger('0-PG', v3(300, 0, 0))],
    temoin: (m) => expect(m.plates.filter((pl) => pl.kind === 'gousset-cv' && pl.porteur === '1-PG').length).toBeGreaterThan(1),
  },
  {
    nom: 'une traverse effacée, dont l’échantignolle de rive reste sur le poteau',
    apres: [oter('2-TG')],
    temoin: (m) => expect(piece(m.members, 'AT-g1-2').porteur).toBe('2-PG'),
  },
  {
    nom: 'une traverse écartée de ses pannes : les trous de ses échantignolles entament leur bord',
    apres: [bouger('2-TG', v3(33, 196, 73))],
    temoin: (m) => expect(auBord(m).filter((id) => id.startsWith('AT-g')).length).toBeGreaterThan(3),
  },
  {
    nom: 'des trous que le générateur perce lui-même au bord de cornières trop petites',
    projet: petiteCorniere,
    apres: [bouger('LI-03-1', v3(0, 0, 40))],
    temoin: (m) => expect(auBord(m)).toEqual([]),
  },
  {
    nom: 'un tronçon de traverse déplacé, tout le bâtiment, puis ce tronçon rendu',
    projet: eclisse,
    avant: [bouger('1-TDb', v3(40, 0, 25))],
    apres: [rendre('1-TDb')],
    temoin: (m) => {
      const nu = buildProject(eclisse);
      for (const b of m.members) expect(distance(b.start, piece(nu.members, b.id).start), b.id).toBeLessThan(0.01);
    },
  },
  {
    nom: 'un seul des deux raidisseurs d’un poteau épaissi',
    apres: [(p, m) => changerTout(p, m, ['1-PG-RDBa'], { epaisseur: 25 })],
    temoin: (m) => expect(piece(m.plates, '1-PG-RDBa').thickness).toBe(25),
  },
  {
    nom: 'une traverse coupée en deux, qui garde ses échantignolles et ses nœuds',
    apres: [scier('2-TG', 5000)],
    temoin: (m) => expect(m.members.filter((b) => b.role === 'attache' && b.id.endsWith('-2')).length).toBe(buildProject(D).members.filter((b) => b.role === 'attache' && b.id.endsWith('-2')).length),
  },
  {
    nom: 'un poteau dont on retire dix centimètres',
    apres: [scier('0-PG', 2500, 2600)],
    temoin: (m) => expect(m.plates.filter((pl) => pl.kind === 'gousset-cv').length).toBe(buildProject(D).plates.filter((pl) => pl.kind === 'gousset-cv').length),
  },
  {
    nom: 'une panne coupée en deux, puis rejointe',
    apres: [scier('PA-g3-1', 2000), rejoindre('panne')],
    temoin: (m) => expect(m.members.map((b) => b.id)).toEqual(buildProject(D).members.map((b) => b.id)),
  },
  {
    nom: 'une diagonale coupée en deux, puis rejointe',
    apres: [scier('CVP-0-0-d1', 2000), rejoindre('contreventement')],
    temoin: (m) => expect(m.members.map((b) => b.id)).toEqual(buildProject(D).members.map((b) => b.id)),
  },
  {
    nom: 'un gousset de ferme recoupé à la main, qui ne se lit pas par son autre face',
    projet: ferme,
    avant: [(p, m) => fait(redimensionner(p, m, 'GOU-1-I2', { largeur: 87 }) ?? 'refusée')],
    temoin: (m) => expect(milieuDe(piece(m.plates, 'GOU-1-I2')).y).not.toBeCloseTo(piece(m.plates, 'GOU-1-I2').origin.y, 0),
  },
  {
    nom: 'une platine décalée sur sa traverse, puis tout le bâtiment',
    projet: eclisse,
    avant: [bouger('1-TGa-PLR', v3(20, 0, 35))],
    temoin: (m) => expect(distance(piece(m.plates, '1-TGa-PLR').origin, piece(buildProject(eclisse).plates, '1-TGa-PLR').origin)).toBeCloseTo(Math.hypot(20, 35), 1),
  },
  {
    nom: 'une platine posée au bout d’une échantignolle, puis tout le bâtiment, et l’échantignolle rendue',
    avant: [platine('AT-g3-2', 'end')],
    apres: [bouger('AT-g3-2', v3(0, 0, 20)), rendre('AT-g3-2')],
    temoin: (m) => expect(piece(m.plates, 'TOLE-T1').porteur).toBe('AT-g3-2'),
  },
  {
    nom: 'une console et une lisse étirées, qui gardent leur dessus en haut',
    apres: [tirer('0-CD', 'end', v3(-104, -96, 88)), tirer('LI-10-0', 'end', v3(60, 40, -90))],
    temoin: (m) => expect(distance(piece(m.members, 'LI-10-0').end, piece(buildProject(D).members, 'LI-10-0').end)).toBeGreaterThan(100),
  },
  {
    nom: 'une panne étirée d’où pend une lierne',
    projet: projet('batiment-industriel, monopente'),
    apres: [tirer('PA-g2-3', 'start', v3(-85, 155, 80))],
    temoin: (m) => expect(m.members.some((b) => b.id === 'LN-g1-3-1')).toBe(true),
  },
  {
    nom: 'une lierne de faîtage étirée de travers',
    apres: [tirer('LN-g6-1-1', 'end', v3(90, 40, 60))],
    temoin: (m) => expect(distance(piece(m.members, 'LN-g6-1-1').end, piece(buildProject(D).members, 'LN-g6-1-1').end)).toBeGreaterThan(100),
  },
  {
    nom: 'une traverse coupée en deux, puis tout le bâtiment : ses jarrets restent ceux du générateur',
    projet: projet('vierge, monopente'),
    avant: [scier('2-TR', 5000)],
    temoin: (m) => expect(m.haunches.map((h) => h.id)).toEqual(buildProject(projet('vierge, monopente')).haunches.map((h) => h.id)),
  },
  {
    nom: 'un potelet penché, dont le gousset ne touche plus la platine de faîtage',
    projet: projet('hangar-agricole, éclissé'),
    apres: [tirer('PT-11', 'start', v3(-182, -85, 68))],
    // Soudé par son bord du haut, sous elle : c'est là qu'est son origine.
    temoin: (m) => expect(distance(m.welds.find((w) => w.id === 'PT-11-GT-SO')?.at as Vec3, piece(m.plates, 'PT-11-GT').origin)).toBeLessThan(0.05),
  },
  {
    nom: 'une file recopiée à deux centimètres de la sienne : les pannes gardent leurs cornières',
    apres: [recopier(2, v3(25, 0, 0))],
    temoin: (m) => expect(piece(m.members, 'AT-g3-2').holes.length).toBe(piece(buildProject(D).members, 'AT-g3-2').holes.length),
  },
  {
    nom: 'une file de pignon recopiée à quatre centimètres : les potelets gardent leur traverse',
    projet: projet('vierge, monopente'),
    apres: [recopier(0, v3(-39, 0, 0))],
    temoin: (m) => expect(piece(m.plates, 'PT-00-GT').outline).toEqual(piece(buildProject(projet('vierge, monopente')).plates, 'PT-00-GT').outline),
  },
  {
    nom: 'un poteau recopié à trente centimètres du sien',
    apres: [(p, m, t) => copier(p, m, ['2-PG'], [translation(t.direction(v3(0, 300, 0)))])],
    temoin: (m) => expect(distance(piece(m.members, '2-TG').start, piece(buildProject(D).members, '2-TG').start)).toBeLessThan(0.01),
  },
  {
    nom: 'un plat de tête de poteau recoupé à la main',
    avant: [(p, m) => fait(redessiner(p, m, '2-PG-PF', piece(m.plates, '2-PG-PF').outline.map((q) => ({ ...q, y: Math.min(q.y, 40) }))))],
    temoin: (m) => expect(distance(milieuDe(piece(m.plates, '2-PG-PF')), piece(m.plates, '2-PG-PF').origin)).toBeGreaterThan(10),
  },
  {
    nom: 'des jarrets que le générateur fait lui-même presque plats',
    projet: genouBas,
    temoin: (m) => expect(Math.max(...m.haunches.map((h) => h.rootDepth))).toBeLessThan(10),
  },
  {
    nom: 'des diagonales trop grosses, que le générateur lui-même laisse sans gousset',
    projet: grosTubes,
    temoin: (m) => expect(m.plates.some((pl) => pl.id.startsWith('CVT-0-0-d1'))).toBe(false),
  },
  {
    nom: 'un linteau et une lisse sur le même plat d’attache',
    projet: porte,
    temoin: (m) => expect(m.plates.some((pl) => pl.id.startsWith('P1-MG-ALC'))).toBe(true),
  },
  {
    nom: 'des palées en K, dont deux brins partagent un gousset',
    projet: enK,
    temoin: (m) => expect(m.plates.filter((pl) => pl.id.includes('-GC-CVP')).length).toBe(m.members.filter((b) => b.id.startsWith('CVP')).length * 1.5),
  },
  {
    nom: 'un potelet d’un autre profil',
    apres: [(p, m) => changerTout(p, m, ['PT-01'], { profil: 'HEA 200' })],
    temoin: (m) => expect(piece(m.members, 'PT-01').profileId).toBe('HEA 200'),
  },
];

describe('deux jumeaux, l’un resté en place, l’autre mené ailleurs', () => {
  it.each(CAS.map((c) => [c.nom, c] as const))('le restent : %s', (_, { projet: p0 = D, avant = [], apres = [], temoin }) => {
    const chezLui = avant.reduce((p, g) => faire(p, g, EN_PLACE), p0);
    const a = buildProject(apres.reduce((p, g) => faire(p, g, EN_PLACE), chezLui));
    temoin(a);
    for (const [ou, t] of AILLEURS) {
      const parti = faire(chezLui, (p, m) => deplacer(p, m, piecesDe(m), t), t);
      expect(ecarts(a, buildProject(apres.reduce((p, g) => faire(p, g, t), parti)), t), ou).toEqual([]);
    }
  }, 30_000);
});
