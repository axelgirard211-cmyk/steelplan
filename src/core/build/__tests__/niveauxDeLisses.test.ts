import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { FaceOuverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { basDePlatineDeGenou } from '../buildFrame';
import { buildProject } from '../buildProject';
import type { StructuralModel } from '../types';
import { railLevels, soubassementTropHaut } from '../secondaire/niveaux';

/**
 * JUSQU'OÙ MONTENT LES LISSES.
 *
 * ⚠ Elles s'arrêtaient toutes sous l'égout. Le bardage montait encore de 2,7 m au faîtage du
 * pignon par défaut, de 2,4 m au long pan haut d'un auvent, de 2,9 m sous une ferme, sans rien
 * où se visser ; et la dernière portée de tôle dépassait l'entraxe demandé.
 */

const D = DEFAULT_PROJECT;
const exemple = (id: string): ProjectParams => TEMPLATES.find((t) => t.id === id)!.build();
const lisses = (p: ProjectParams, patch: Partial<ProjectParams['secondary']['rails']>): ProjectParams => ({
  ...p,
  secondary: { ...p.secondary, rails: { ...p.secondary.rails, ...patch } },
});
const potelets = (p: ProjectParams, patch: Partial<ProjectParams['secondary']['gablePosts']>): ProjectParams => ({
  ...p,
  secondary: { ...p.secondary, gablePosts: { ...p.secondary.gablePosts, ...patch } },
});
const trame = (p: ProjectParams, patch: Partial<ProjectParams['grid']>): ProjectParams => ({ ...p, grid: { ...p.grid, ...patch } });

const PREFIXE: Readonly<Record<FaceOuverture, string>> = {
  'long-pan-gauche': 'LI-0',
  'long-pan-droit': 'LI-1',
  'pignon-ouest': 'LIP-0',
  'pignon-est': 'LIP-1',
};

/** Lisses posées sur une façade, travée par travée, du bas vers le haut. */
function posees(m: StructuralModel, face: FaceOuverture): Member[][] {
  const out: Member[][] = [];
  for (const li of m.members.filter((x) => x.role === 'lisse' && x.id.startsWith(PREFIXE[face]))) {
    const t = Number(li.id.split('-')[2]);
    (out[t] ??= []).push(li);
  }
  return out.map((l) => l.sort((a, b) => a.start.z - b.start.z));
}

/** Leurs altitudes. Le trait de perçage tombe au millimètre : l'axe s'en écarte d'un demi au plus. */
const niveaux = (m: StructuralModel, face: FaceOuverture): number[][] => posees(m, face).map((l) => l.map((x) => Math.round(x.start.z / 10) * 10));

describe('niveaux des lisses', () => {
  it('se comptent du soubassement à la panne de rive, au centimètre', () => {
    // De 1 000 à 6 332 pour 1 500 demandés : quatre portées de 1 333, arrondies à 1 340.
    expect(railLevels(D)).toEqual([1000, 2340, 3680, 5020]);
    const m = buildProject(D);
    expect(m.spacings.rails).toBe(1340);
    const rive = Math.min(...m.members.filter((x) => x.role === 'panne').map((x) => x.start.z));
    expect(rive - 5020).toBeGreaterThan(1300);
    expect(rive - 5020).toBeLessThanOrEqual(1340);
  });

  it('ne dépassent jamais l’entraxe demandé en arrondissant', () => {
    // 5 332 en quatre portées pour 1 333 demandés : 1 333, pas 1 340.
    const rive = 6332;
    const m = buildProject(lisses(D, { spacing: 1333.2 }));
    expect(m.spacings.rails).toBeLessThanOrEqual(1333.2);
    expect(rive - Math.max(...railLevels(lisses(D, { spacing: 1333.2 })))).toBeLessThanOrEqual(1340);
  });

  it('sans panne pour tenir la tôle en tête, se comptent jusqu’à l’égout', () => {
    const p: ProjectParams = { ...D, secondary: { ...D.secondary, purlins: { ...D.secondary.purlins, enabled: false } } };
    expect(railLevels(p)).toEqual([1000, 2250, 3500, 4750]);
  });

  it('en nombre imposé, ce nombre est celui du long pan', () => {
    expect(railLevels(lisses(D, { mode: 'nombre', count: 3 }))).toEqual([1000, 2780, 4560]);
    expect(railLevels(lisses(D, { mode: 'nombre', count: 1 }))).toEqual([1000]);
  });

  it('montent au pignon tant que deux potelets les tiennent', () => {
    /*
     * Les potelets à 5 et 15 m s'arrêtent à 6 264, et 6 mm plus bas au bord de leur biais. Une
     * UPE 160 y prend 47,3 mm sous la tête, plus 10 de jeu : 6 200. Aux travées d'angle, la
     * platine de genou descend à 5 461 : l'équerre n'a la place que 350 mm au-dessus de 5 020.
     */
    const m = buildProject(D);
    const pignon = [
      [1000, 2340, 3680, 5020],
      [1000, 2340, 3680, 5020, 6200],
      [1000, 2340, 3680, 5020, 6200],
      [1000, 2340, 3680, 5020],
    ];
    expect(niveaux(m, 'pignon-ouest')).toEqual(pignon);
    expect(niveaux(m, 'pignon-est')).toEqual(pignon);
    for (const face of ['long-pan-gauche', 'long-pan-droit'] as const) {
      expect(niveaux(m, face)).toEqual(Array.from({ length: D.grid.nBays }, () => [1000, 2340, 3680, 5020]));
    }
  });

  it('se répondent d’une travée de pignon à l’autre', () => {
    // Le potelet le plus bas des travées à compléter commande : 8 020 partout, et non 8 420 au milieu.
    const p = exemple('batiment-industriel');
    const courantes = railLevels(p);
    expect(courantes).toEqual([1000, 2490, 3980, 5470, 6960]);
    expect(niveaux(buildProject(p), 'pignon-ouest')).toEqual([courantes, [...courantes, 8020], [...courantes, 8020], [...courantes, 8020], courantes]);
  });

  it('montent au long pan haut d’un bâtiment à une pente', () => {
    const p = exemple('auvent-monopente');
    const m = buildProject(p);
    expect(niveaux(m, 'long-pan-gauche')[0]).toEqual([1000, 2100, 3200]);
    expect(niveaux(m, 'long-pan-droit')).toEqual(Array.from({ length: p.grid.nBays }, () => [1000, 2100, 3200, 4300]));
  });

  it('montent sous une ferme jusqu’à la tête des poteaux, au même niveau partout', () => {
    const m = buildProject(exemple('ferme-treillis'));
    const faces = (Object.keys(PREFIXE) as FaceOuverture[]).flatMap((f) => niveaux(m, f));
    expect(new Set(faces.map((l) => l.join(' '))).size).toBe(1);
    const l = faces[0] as number[];
    expect(l.slice(0, 3)).toEqual([1000, 2310, 3620]);
    expect(l).toHaveLength(4);
    // Le poteau s'arrête sous l'entrait, à 4 557.
    const tete = Math.min(...m.members.filter((x) => x.role === 'poteau').map((x) => x.end.z)) - 43.2;
    expect(tete - (l[3] as number)).toBeGreaterThanOrEqual(57);
    expect(tete - (l[3] as number)).toBeLessThan(130);
  });

  it('sans potelets, vont d’un poteau d’angle à l’autre', () => {
    /*
     * ⚠ Elles restaient coupées au droit de potelets qu'on n'avait pas posés : huit tronçons
     * sur seize ne tenaient à rien, et la note les vérifiait sur 5 m au lieu de 20.
     */
    const m = buildProject(potelets(D, { enabled: false }));
    expect(niveaux(m, 'pignon-ouest')).toEqual([[1000, 2340, 3680, 5020]]);
    for (const li of posees(m, 'pignon-ouest').flat()) {
      expect(li.end.y - li.start.y).toBe(D.grid.span);
      expect(new Set(li.holes.map((h) => h.from)).size).toBe(2);
    }
  });

  it('un soubassement qui monte dans la tête des poteaux est signalé, avec sa hauteur limite', () => {
    expect(soubassementTropHaut(D)).toBeNull();
    expect(soubassementTropHaut(lisses(D, { sillHeight: 5300 }))).toBeNull();
    // Équerre de 120 centrée 17 mm au-dessus de la lisse, 10 de jeu sous la platine à 5 461.
    expect(soubassementTropHaut(lisses(D, { sillHeight: 5800 }))).toBe(5370);
    // En long pan seulement : sous la platine de la console, à 5 757.
    expect(soubassementTropHaut(lisses(D, { sillHeight: 5800, onGables: false }))).toBe(5690);
    expect(soubassementTropHaut(lisses(D, { sillHeight: 5800, enabled: false }))).toBeNull();
  });
});

describe('ce que toute lisse demande à la façade', () => {
  const ferme = exemple('ferme-treillis');
  const CAS: [string, ProjectParams][] = [
    ...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]),
    ...[3, 5, 15, 25, 40].map((slope): [string, ProjectParams] => [`pente de ${slope} %`, trame(D, { slope, slopeRight: slope })]),
    ...[500, 700, 1000, 2000, 3000].map((spacing): [string, ProjectParams] => [`lisses tous les ${spacing}`, lisses(D, { spacing })]),
    ...[1, 2, 6, 9].map((count): [string, ProjectParams] => [`${count} lisses`, lisses(D, { mode: 'nombre', count })]),
    ...[1, 2, 5].map((count): [string, ProjectParams] => [`${count} potelets`, potelets(D, { count })]),
    ['fermé, à une pente', trame(D, { roofType: 'monopente' })],
    ['fermé, à une pente de 5 %', trame(D, { roofType: 'monopente', slope: 5 })],
    ['auvent fermé', { ...lisses(exemple('auvent-monopente'), { onGables: true }), ...{} }],
    ['dissymétrique', trame(D, { asymmetric: true, slope: 8, slopeRight: 20 })],
    ['pignon distinct', { ...D, frame: { ...D.frame, distinctGableFrame: true, gableColumnProfile: 'IPE 300', gableRafterProfile: 'IPE 270' } }],
    ['ferme à une pente', trame(ferme, { roofType: 'monopente', slope: 5 })],
    ['ferme, lisses tous les 700', lisses(ferme, { spacing: 700 })],
    ['ferme à entrait retroussé', { ...ferme, truss: { ...ferme.truss, straightTie: false } }],
    ['soubassement de 3 m', lisses(D, { sillHeight: 3000 })],
    ['soubassement à 20 cm de l’égout', lisses(D, { sillHeight: 5800 })],
    ['sans pannes', { ...D, secondary: { ...D.secondary, purlins: { ...D.secondary.purlins, enabled: false } } }],
    ['sans débord', { ...D, secondary: { ...D.secondary, purlins: { ...D.secondary.purlins, eaveOverhang: 0 } } }],
    ...['IPE 160', 'Z 200x2.0', 'C 200x2.0', 'UPN 100'].map((profile): [string, ProjectParams] => [`lisses en ${profile}`, lisses(D, { profile })]),
  ];

  /** Haut et bas du métal d'une barre verticale : sur toutes ses fibres, coupes comprises. */
  const etendue = (m: Member): { bas: number; haut: number } => {
    const f = memberFrame(m);
    const s = (coupe: Member['cutStart']): number[] => sectionOutline(getProfile(m.profileId), 1).outer.map((q) => fibreAbscissa(f, m.start, coupe, q));
    return { bas: m.start.z + Math.max(...s(m.cutStart)), haut: m.start.z + Math.min(...s(m.cutEnd)) };
  };

  for (const [nom, p] of CAS) {
    const m = buildProject(p);
    const parId = new Map(m.members.map((x) => [x.id, x]));
    const faces = Object.keys(PREFIXE) as FaceOuverture[];

    it(`${nom} : chacune est boulonnée à ses deux bouts, dans le métal de son appui`, () => {
      for (const face of faces) {
        for (const li of posees(m, face).flat()) {
          const l = Math.hypot(li.end.x - li.start.x, li.end.y - li.start.y);
          expect(li.holes.some((h) => h.s < 200) && li.holes.some((h) => h.s > l - 200), li.id).toBe(true);
          for (const id of new Set(li.holes.map((h) => h.from))) {
            const appui = parId.get(id) as Member;
            const porteur = appui.role === 'equerre' ? (parId.get(appui.porteur ?? '') as Member) : appui;
            const { haut } = etendue(porteur);
            // Toute la hauteur de l'aile plaquée reste sous la tête de son appui.
            const pr = sectionOutline(getProfile(li.profileId), 1).outer.map((q) => li.start.z + memberFrame(li).ay.z * q.y);
            if (appui.role !== 'equerre') expect(Math.max(...pr), `${li.id} sur ${porteur.id}`).toBeLessThanOrEqual(haut);
            else expect(Math.max(appui.start.z, appui.end.z), `${appui.id} sur ${porteur.id}`).toBeLessThanOrEqual(haut);
          }
        }
      }
    });

    it(`${nom} : l’équerre d’angle reste sous la platine de genou`, () => {
      for (const e of m.members.filter((x) => x.role === 'equerre')) {
        const file = e.start.x < 1000 ? 0 : p.grid.nBays;
        if (soubassementTropHaut(p) !== null) continue;
        const platine = basDePlatineDeGenou(p, file, e.start.y < p.grid.span / 2 ? 'gauche' : 'droite');
        if (platine !== null) expect(Math.max(e.start.z, e.end.z), e.id).toBeLessThanOrEqual(platine);
      }
    });

    it(`${nom} : de l’une à l’autre, jamais plus que l’entraxe demandé, ni moins que la moitié du pas`, () => {
      const r = p.secondary.rails;
      const demande = r.mode === 'entraxe' ? r.spacing : m.spacings.rails;
      for (const face of faces) {
        for (const l of posees(m, face)) {
          const z = l.map((x) => x.start.z);
          expect(z.length).toBeGreaterThan(0);
          for (const [i, b] of z.slice(1).entries()) {
            const ecart = b - (z[i] as number);
            expect(ecart, `${face} à ${b}`).toBeLessThanOrEqual(demande + 1);
            expect(ecart, `${face} à ${b}`).toBeGreaterThanOrEqual(m.spacings.rails / 2 - 1);
          }
        }
      }
    });

    it(`${nom} : au-dessus de la dernière, l’entraxe demandé, ou plus de place pour une autre`, () => {
      const r = p.secondary.rails;
      const demande = r.mode === 'entraxe' ? r.spacing : m.spacings.rails;
      const pannes = m.members.filter((x) => x.role === 'panne');
      const demi = Math.max(...sectionOutline(getProfile(r.profile), 1).outer.map((q) => Math.abs(q.y)));
      for (const face of faces) {
        for (const travee of posees(m, face)) {
          const li = travee[travee.length - 1] as Member;
          // Ce qui tient la tôle en tête : la panne la plus haute à l'aplomb de la travée.
          const [y0, y1] = [Math.min(li.start.y, li.end.y) - 400, Math.max(li.start.y, li.end.y) + 400];
          const dessus = pannes.filter((x) => x.start.y >= y0 && x.start.y <= y1).map((x) => x.start.z);
          const sommet = dessus.length === 0 ? null : face.startsWith('pignon') ? Math.max(...dessus) : Math.min(...dessus);
          if (sommet === null) continue;
          const reste = sommet - li.start.z;
          if (reste <= demande + 1) continue;
          // Place laissée sous les têtes : potelets, platines de genou ou de console, entrait.
          const tetes = [...new Set(li.holes.map((h) => h.from))].map((id) => {
            const appui = parId.get(id) as Member;
            if (appui.role === 'potelet') return etendue(appui).haut - demi;
            const po = appui.role === 'equerre' ? (parId.get(appui.porteur ?? '') as Member) : appui;
            const cote = po.start.y < p.grid.span / 2 ? 'gauche' : 'droite';
            const genou = basDePlatineDeGenou(p, Number(po.id.split('-')[0]), cote);
            if (appui.role === 'equerre') return Math.min(genou ?? Infinity, etendue(po).haut - 30) - 60;
            const console = m.plates.filter((x) => x.kind === 'platine-about' && Math.abs(x.origin.x - po.start.x) < 1 && Math.abs(x.origin.y - po.start.y) < 400);
            const dehors = console.filter((x) => (cote === 'gauche' ? x.origin.y < po.start.y : x.origin.y > po.start.y));
            return Math.min(etendue(po).haut, ...dehors.map((x) => x.origin.z + Math.min(...x.outline.map((q) => q.z)))) - demi;
          });
          const place = Math.min(...tetes) - li.start.z;
          expect(place, `${face} : ${Math.round(reste)} mm de tôle au-dessus de ${li.id}`).toBeLessThan(m.spacings.rails / 2 + 45);
        }
      }
    });
  }
});
