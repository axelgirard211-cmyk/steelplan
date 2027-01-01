import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { avecRetouches, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import type { Retouche } from '../../edition3d/carnet';
import { effacer } from '../../edition3d/effacer';
import { piecesDe } from '../../edition3d/lexique';
import { rotation, translation } from '../../edition3d/mouvement';
import { deplacer } from '../../edition3d/mouvoir';
import type { Member } from '../../geometry/member';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import type { TrouDeBarre } from '../../model/retouches3d';
import { buildSheets } from '../buildSheets';
import { FORMATS } from '../layout';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';
import { pointsDe } from './textesSuperposes';

/**
 * TOUT PRENDRE, D'UN COUP — déplacer, tourner, effacer le bâtiment entier, ou n'en laisser
 * qu'un côté, comme Ctrl+A le propose.
 *
 * ⚠ Les plans d'ensemble cadraient sur les pièces et traçaient les files ailleurs : à trente
 * mètres du cadre, ou à l'infini quand il n'en restait aucune, et l'écran s'y figeait.
 */
const PROJETS = [['le projet par défaut', D] as const, ...projetsDEpreuve().filter(([n]) => ['ferme-treillis', 'auvent-monopente'].includes(n))];

type Geste = (p: ProjectParams, m: StructuralModel) => Retouche;
const sauf = (garder: (b: Member, p: ProjectParams) => boolean): Geste => (p, m) => effacer(p, m, m.members.filter((b) => !garder(b, p)).map((b) => b.id));
const milieu = (p: ProjectParams) => v3((p.grid.nBays * p.grid.baySpacing) / 2, p.grid.span / 2, 0);
const GESTES: readonly (readonly [string, Geste])[] = [
  ['déplacé en diagonale', (p, m) => deplacer(p, m, piecesDe(m), translation(v3(35_000, 23_000, 3700)))],
  ['enterré', (p, m) => deplacer(p, m, piecesDe(m), translation(v3(0, 0, -20_000)))],
  ['tourné de trente degrés', (p, m) => deplacer(p, m, piecesDe(m), rotation(milieu(p), v3(0, 0, 1), 30))],
  ['couché', (p, m) => deplacer(p, m, piecesDe(m), rotation(milieu(p), v3(1, 0, 0), 90))],
  ['effacé', (p, m) => effacer(p, m, piecesDe(m))],
  ['réduit à ses poteaux', sauf((b) => b.role === 'poteau')],
  ['réduit à ses pannes', sauf((b) => b.role === 'panne')],
  ['réduit à son long pan gauche', sauf((b) => Math.max(b.start.y, b.end.y) < 500)],
  ['réduit à son dernier portique', sauf((b, p) => Math.min(b.start.x, b.end.x) > (p.grid.nBays - 0.5) * p.grid.baySpacing)],
];

const contourDe = (e: DrawEntity): readonly Pt[] =>
  e.kind === 'arc' ? Array.from({ length: 13 }, (_, i) => ({ x: e.c.x + e.r * Math.cos(e.a0 + ((e.a1 - e.a0) * i) / 12), y: e.c.y + e.r * Math.sin(e.a0 + ((e.a1 - e.a0) * i) / 12) })) : pointsDe(e);

/** Ce qu'une planche a d'impossible : un trait hors de la feuille, une coordonnée qui n'est pas un nombre, une vue vide. */
function defauts(s: Sheet): string[] {
  const { largeur, hauteur } = FORMATS[s.format];
  const ecarts = s.scene.entities.map((e) => Math.max(...contourDe(e).map((q) => Math.max(-q.x, -q.y, q.x - largeur, q.y - hauteur))));
  return [
    ...(ecarts.some((d) => !Number.isFinite(d)) ? [`${s.id} : une coordonnée sans valeur`] : []),
    ...(ecarts.some((d) => d > 0.5) ? [`${s.id} : hors de la feuille de ${Math.max(...ecarts).toFixed(0)} mm`] : []),
    ...(Number.isFinite(s.echelle) ? [] : [`${s.id} : échelle ${s.echelle}`]),
  ];
}

const dossier = (p: ProjectParams): { readonly m: StructuralModel; readonly l: Sheet[] } => {
  const m = buildProject(p);
  return { m, l: buildSheets(m, p, buildBom(p, m)) };
};
const apres = (p: ProjectParams, g: Geste): ProjectParams => ({ ...p, ...g(p, buildProject(p)) });

describe.each(PROJETS)('tout le bâtiment, d’un coup : %s', (_, p) => {
  it.each(GESTES)('%s, son dossier tient sur ses feuilles', (_, geste) => {
    expect(dossier(apres(p, geste)).l.flatMap(defauts)).toEqual([]);
  });
});

describe('un bâtiment déplacé d’un bloc', () => {
  const resume = (p: ProjectParams): string[] => dossier(p).l.map((s) => `${s.id} · ${s.titre} · ${s.format} · 1:${s.echelle} · ${s.scene.entities.length} traits`);

  // ⚠ Aucun portique n'était plus à sa file : le dossier perdait une coupe et les détails de tous ses nœuds.
  it.each(PROJETS)('garde son dossier, planche pour planche : %s', (_, p) => {
    const avant = resume(p);
    for (const nom of ['déplacé en diagonale', 'enterré', 'tourné de trente degrés']) expect(resume(apres(p, GESTES.find(([n]) => n === nom)![1])), nom).toEqual(avant);
  }, 30_000);
});

describe('une vue où il ne reste rien', () => {
  const ids = (nom: string): string[] => dossier(apres(D, GESTES.find(([n]) => n === nom)![1])).l.map((s) => s.id);
  const VUES = ['plan', 'elevations', 'coupe-A', 'coupe-B', 'facade-avant', 'facade-arriere', 'facade-ouest', 'facade-est', 'montage-plan', 'montage-avant', 'montage-arriere', 'montage-pignons'];
  const vues = (l: readonly string[]): string[] => VUES.filter((v) => l.includes(v));

  it('ne se sort pas ; les autres gardent leur nom', () => {
    expect(vues(dossier(D).l.map((s) => s.id))).toEqual(VUES);
    expect(vues(ids('effacé'))).toEqual([]);
    const gauche = vues(ids('réduit à son long pan gauche'));
    expect(gauche).toContain('facade-avant');
    expect(gauche).not.toContain('facade-arriere');
    expect(gauche).not.toContain('montage-arriere');
  });

  it('ne laisse aucune planche blanche : pas de calepinage sans barre à couper, ni d’ordre de montage sans pièce', () => {
    const l = ids('effacé');
    expect(l.filter((id) => /^(calepinage|montage|debit|fab|toles|detail)/.test(id))).toEqual([]);
    expect(l.length).toBeGreaterThan(0);
  });
});

describe('le portique que montrent la coupe et les détails', () => {
  const vues = (p: ProjectParams): string[] => dossier(p).l.filter((s) => /^(coupe|detail)-/.test(s.id)).map((s) => (s.kind === 'coupe' ? s.titre : s.id));
  const NOEUDS = ['detail-genou', 'detail-faitage', 'detail-pied', 'detail-palee'];
  const portique = (i: number) => (b: Member): boolean => ['poteau', 'traverse', 'console'].includes(b.role) && Math.abs(b.start.x - i * 6000) < 1;

  it('est le voisin quand la main a effacé ou déplacé celui du milieu', () => {
    // ⚠ Le dossier perdait les détails du genou, du faîtage et du pied, et coupait dans le vide.
    expect(vues(D)).toEqual(['Coupe A-A — file 3', 'Coupe B-B — file 1 (pignon)', ...NOEUDS]);
    const sans = apres(D, (p, m) => effacer(p, m, m.members.filter(portique(2)).map((b) => b.id)));
    expect(vues(sans)).toEqual(['Coupe A-A — file 2', 'Coupe B-B — file 1 (pignon)', ...NOEUDS]);
    const ecarte = apres(D, (p, m) => deplacer(p, m, m.members.filter(portique(2)).map((b) => b.id), translation(v3(1500, 0, 0))));
    expect(vues(ecarte)).toEqual(['Coupe A-A — file 2', 'Coupe B-B — file 1 (pignon)', ...NOEUDS]);
  });

  it('est celui du pignon quand il ne reste que lui, coupé une seule fois', () => {
    const pignons = apres(D, sauf((b) => !['poteau', 'traverse', 'console'].includes(b.role) || portique(0)(b) || portique(5)(b)));
    expect(vues(pignons).slice(0, 4)).toEqual(['Coupe A-A — file 1 (pignon)', 'detail-genou', 'detail-faitage', 'detail-pied']);
  });

  it('a le détail de sa palée, même dessinée à la main dans un bâtiment qui n’en avait pas', () => {
    const sans = { ...D, bracing: { ...D.bracing, wall: { ...D.bracing.wall, enabled: false } } };
    expect(vues(sans)).not.toContain('detail-palee');
    const [une] = buildProject(D).members.filter((b) => b.role === 'contreventement' && Math.max(b.start.y, b.end.y) < 1 && Math.abs(b.start.z - b.end.z) > 1000);
    const { profileId: profile, grade, start, end } = une!;
    expect(vues({ ...sans, freeMembers: [{ id: 'L1', profile, grade, start, end, rotation: 0, label: '', role: 'contreventement' }] })).toContain('detail-palee');
  });
});

describe('des trous percés au même pas, par dizaines', () => {
  const trous = (de: number, pas: number, n: number): TrouDeBarre[] => Array.from({ length: n }, (_, i) => ({ s: de + i * pas, at: { y: 0, z: 0 }, d: 14, through: 'y' }));
  const p = avecRetouches(D, {
    trousDeBarre: { 'LI-02-1': { rebouches: [], ajoutes: trous(500, 50, 100) }, '2-PG': { rebouches: [], ajoutes: trous(400, 100, 50) } },
    tolesLibres: [
      {
        id: 'T1',
        nature: 'libre',
        nuance: 'S235',
        epaisseur: 10,
        contour: [{ y: -800, z: -550 }, { y: 800, z: -550 }, { y: 800, z: 550 }, { y: -800, z: 550 }],
        trous: Array.from({ length: 600 }, (_, i) => ({ at: { y: -725 + 50 * Math.floor(i / 20), z: -475 + 50 * (i % 20) }, d: 18 })),
        porteur: null,
        origine: v3(3000, 3000, 2000),
        u: v3(1, 0, 0),
        v: v3(0, 0, 1),
        libelle: 'perforée',
      },
    ],
  });
  const { m, l } = dossier(p);
  const ecrits = (id: (s: Sheet) => boolean): string[] => l.filter(id).flatMap((s) => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : [])));
  const repere = (id: string): string => m.members.find((b) => b.id === id)!.mark;

  it('se cotent d’un nombre et d’un pas, sans qu’un chiffre sorte de la feuille', () => {
    // ⚠ Cent nombres s'écartaient en éventail, jusque sur la planche d'à côté.
    expect(l.flatMap(defauts)).toEqual([]);
    expect(ecrits((s) => s.id === `debit-${repere('LI-02-1')}`)).toContain('99 × 50');
    // Au pas de cent, chaque nombre tient en face de son trou : il reste écrit.
    expect(ecrits((s) => s.id === `debit-${repere('2-PG')}`)).toEqual(expect.arrayContaining(trous(400, 100, 50).map((t) => String(t.s))));
    expect(ecrits((s) => s.id.startsWith('toles-a-plat'))).toEqual(expect.arrayContaining(['29 × 50', '19 × 50']));
  });
});
