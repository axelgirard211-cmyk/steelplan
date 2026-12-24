import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { FaceOuverture, Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { getTemplate } from '../../model/templates';
import { isValid, validateProject } from '../../model/validate';
import { gablePostStations } from '../secondaire/facades';
import { ouverturesValides } from '../secondaire/ouvertures';
import { ouverturesRefusees } from '../secondaire/refusDesOuvertures';

/*
 * UNE OUVERTURE REFUSÉE DIT OÙ ELLE AURAIT SA PLACE.
 *
 * ⚠ « Décaler ou réduire l'ouverture » laissait chercher de combien, et vers où. Un portail au
 * milieu d'un pignon n'a d'ailleurs pas à bouger : c'est au potelet qui y tombe de le faire, et
 * rien ne disait combien en mettre. Chaque valeur annoncée est essayée ici, puis serrée d'un cran.
 */

const ouvre = (o: Partial<Ouverture>): Ouverture => ({ id: 'P1', face: 'pignon-ouest', type: 'portail', position: 8000, largeur: 4000, hauteur: 4000, allege: 0, ...o });
const avec = (items: readonly Ouverture[], base: ProjectParams = D): ProjectParams => ({
  ...base,
  ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items },
});
const potelets = (p: ProjectParams, x: Partial<ProjectParams['secondary']['gablePosts']>): ProjectParams => ({
  ...p,
  secondary: { ...p.secondary, gablePosts: { ...p.secondary.gablePosts, ...x } },
});
const raison = (p: ProjectParams): string => ouverturesRefusees(p)[0]?.raison ?? '';
const acceptees = (p: ProjectParams): string[] => ouverturesValides(p).map((o) => o.id);

describe('un portail au milieu d’un pignon, là où tombe un potelet', () => {
  it('dit combien de potelets lui laissent la place, ou à quelle position il passe', () => {
    // Trois potelets tous les 5 m : le portail de 4 m passe entre deux d'entre eux, pas au milieu du pignon.
    // Quatre laisseraient 4 m d'axe en axe : trop peu, et le message n'en parle pas.
    const p = avec([ouvre({})]);
    expect(raison(p)).toBe('rencontre le potelet à 10,00 m : il y a la place à la position 5710 mm, ou avec 2 potelets au lieu de 3');
    expect(acceptees(potelets(p, { count: 2 }))).toEqual(['P1']);
    expect(acceptees(potelets(p, { count: 4 }))).toEqual([]);
    expect(isValid(validateProject(potelets(p, { count: 2 })))).toBe(true);
  });

  it('propose d’en mettre un de plus quand il reste la place', () => {
    const p = avec([ouvre({ position: 9000, largeur: 2000 })]);
    expect(raison(p)).toContain(', ou avec 2 ou 4 potelets au lieu de 3');
    for (const count of [2, 4]) expect(acceptees(potelets(p, { count })), `${count} potelets`).toEqual(['P1']);
  });

  it('parle en entraxe quand c’est l’entraxe qui se règle', () => {
    const p = potelets(avec([ouvre({ position: 9000, largeur: 2000 })]), { mode: 'entraxe', spacing: 5000 });
    expect(raison(p)).toContain(', ou avec des potelets tous les 6670 ou 4000 mm au lieu de 5000');
    for (const spacing of [6670, 4000]) expect(acceptees(potelets(p, { spacing })), `${spacing} mm`).toEqual(['P1']);
  });

  it('d’un pignon étroit, propose de se passer de potelet', () => {
    // 6 m de pignon, des portiques tous les 6 m : sans potelet, ses lisses ne portent pas plus loin qu'en long pan.
    const etroit = potelets({ ...D, grid: { ...D.grid, span: 6000 } }, { count: 1 });
    const p = avec([ouvre({ position: 1500, largeur: 3000 })], etroit);
    expect(raison(p)).toMatch(/^rencontre le potelet à 3,00 m : il y a la place sans potelet$/);
    expect(acceptees(potelets(p, { enabled: false }))).toEqual(['P1']);
    // De 9 m, ses lisses porteraient trop loin : on ne le propose plus.
    const large = potelets({ ...D, grid: { ...D.grid, span: 9000 } }, { count: 1 });
    expect(raison(avec([ouvre({ position: 3000, largeur: 3000 })], large))).not.toContain('sans potelet');
  });

  it('ne propose pas une répartition qui en condamnerait une autre', () => {
    // La porte du pignon est passe entre les potelets de 5 et 10 m ; à deux potelets, l'un tombe dedans.
    const porte = ouvre({ id: 'P2', face: 'pignon-est', type: 'porte', position: 6000, largeur: 1500, hauteur: 2200 });
    expect(raison(avec([ouvre({})]))).toContain('avec 2 potelets');
    expect(raison(avec([porte, ouvre({})]))).toBe('rencontre le potelet à 10,00 m : il y a la place à la position 5710 mm');
  });
});

describe('une ouverture devant un poteau', () => {
  it('dit la position libre la plus proche', () => {
    // Poteaux IPE 400 tous les 6 m : 90 mm de demi-semelle, 230 mm pour le montant et l'attache des lisses.
    const p = avec([ouvre({ face: 'long-pan-gauche', position: 11_000, largeur: 3000 })]);
    expect(raison(p)).toBe('rencontre le poteau de la file 3 à 12,00 m : il y a la place à la position 12320 mm');
  });

  it('trop large pour toutes les travées, dit ce qui y passe au plus', () => {
    const p = avec([ouvre({ face: 'long-pan-gauche', position: 6200, largeur: 5600 })]);
    expect(raison(p)).toBe('rencontre le poteau de la file 2 à 6,00 m : il passe au plus 5360 mm de large entre deux poteaux');
    expect(acceptees(avec([ouvre({ face: 'long-pan-gauche', position: 6320, largeur: 5360 })]))).toEqual(['P1']);
    expect(acceptees(avec([ouvre({ face: 'long-pan-gauche', position: 6320, largeur: 5370 })]))).toEqual([]);
  });

  it('chevauchant une autre, dit aussi où aller', () => {
    const premiere = ouvre({ id: 'P0', face: 'long-pan-gauche', position: 6400, largeur: 2000 });
    const p = avec([premiere, ouvre({ face: 'long-pan-gauche', position: 8000, largeur: 1500 })]);
    expect(raison(p)).toMatch(/^chevauche l’ouverture P0 : il y a la place à la position \d+ mm$/);
    const colle = avec([premiere, ouvre({ face: 'long-pan-gauche', position: 8450, largeur: 1500 })]);
    expect(raison(colle)).toMatch(/^trop proche de l’ouverture P0, .+ : il y a la place à la position \d+ mm$/);
  });
});

/** Les positions, de 10 en 10 mm, plus proches de celle demandée que celle annoncée. */
const plusProches = (demandee: number, annoncee: number): number[] => {
  const ecart = Math.abs(annoncee - demandee);
  const out: number[] = [];
  for (let d = 0; d < ecart; d += 10) out.push(demandee - d, demandee + d);
  return out;
};

describe('la position annoncée est bonne, et c’est la plus proche', () => {
  const monopente = getTemplate('auvent-monopente')!.build();
  const industriel = getTemplate('batiment-industriel')!.build();
  const cas: readonly (readonly [string, ProjectParams, FaceOuverture, number])[] = [
    ['vierge, long pan', D, 'long-pan-gauche', 2200],
    ['vierge, pignon', D, 'pignon-est', 1800],
    ['deux ouvertures déjà posées', avec([ouvre({ id: 'A', face: 'long-pan-droit', position: 6500, largeur: 2000 }), ouvre({ id: 'B', face: 'long-pan-droit', position: 13_000, largeur: 3000 })]), 'long-pan-droit', 1600],
    ['auvent, long pan haut', monopente, 'long-pan-droit', 2500],
    ['bâtiment industriel, pignon', industriel, 'pignon-ouest', 3000],
  ];
  for (const [nom, base, face, largeur] of cas) {
    it(nom, () => {
      const poser = (position: number): ProjectParams => {
        const items = [...(base.ouvertures.enabled ? base.ouvertures.items : []), ouvre({ face, position, largeur, hauteur: 2500 })];
        return avec(items, base);
      };
      const longueur = face.startsWith('pignon') ? base.grid.span : base.grid.nBays * base.grid.baySpacing;
      let vus = 0;
      for (let position = 100; position + largeur < longueur; position += 730) {
        const p = poser(position);
        const lue = /à la position (\d+) mm/.exec(raison(p));
        if (!lue) {
          expect(acceptees(p), `${position}`).toContain('P1');
          continue;
        }
        const annoncee = Number(lue[1]);
        expect(ouverturesRefusees(poser(annoncee)), `${position} → ${annoncee}`).toEqual([]);
        for (const x of plusProches(position, annoncee)) {
          if (x < 0 || x + largeur > longueur) continue;
          expect(ouverturesRefusees(poser(x)).length, `${position} → ${annoncee}, mais ${x}`).toBeGreaterThan(0);
        }
        vus += 1;
      }
      expect(vus).toBeGreaterThan(2);
    });
  }
});

describe('la répartition annoncée tient parole', () => {
  it('sur des pignons de toutes largeurs, en nombre comme en entraxe', () => {
    let vus = 0;
    for (const span of [12_000, 15_000, 18_000, 20_000, 24_000, 30_000]) {
      for (const largeur of [1200, 3000, 4500]) {
        for (const count of [1, 2, 3, 4, 5]) {
          for (const mode of ['nombre', 'entraxe'] as const) {
            const base = potelets({ ...D, grid: { ...D.grid, span } }, { mode, count, spacing: Math.ceil(span / (count + 1)) });
            const p = avec([ouvre({ position: (span - largeur) / 2, largeur, hauteur: 3000 })], base);
            expect(gablePostStations(p)).toHaveLength(count);
            const texte = /avec (?:des potelets tous les )?([\d ou]+?) (?:potelets?|mm) au lieu de (\d+)$/.exec(raison(p));
            if (!texte) continue;
            for (const v of (texte[1] as string).split(' ou ').map(Number)) {
              const q = potelets(p, mode === 'nombre' ? { count: v } : { spacing: v });
              expect(acceptees(q), `${span}, ${largeur}, ${mode} ${count} → ${v}`).toEqual(['P1']);
              vus += 1;
            }
          }
        }
      }
    }
    expect(vus).toBeGreaterThan(50);
  });
});
