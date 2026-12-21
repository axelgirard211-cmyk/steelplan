import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../core/build/buildProject';
import { haunchMassKg } from '../../../core/build/jarret';
import { getProfile } from '../../../core/catalog/index';
import { contourDeTrou, type Hole } from '../../../core/geometry/holes';
import { cutLengths, squareCut, type Member } from '../../../core/geometry/member';
import type { Notch } from '../../../core/geometry/notches';
import { polygonArea, sectionOutline } from '../../../core/geometry/section';
import { RHO_ACIER } from '../../../core/math/tolerance';
import { v3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { TEMPLATES } from '../../../core/model/templates';
import { fentesDesTubes, formeDeBarre, sectionDe, type FenteOrientee } from '../barre';
import { coteDeFixation, fixationsDe, formeDeFixation } from '../boulon';
import { formeDeJarret } from '../jarret';
import { FACETTES_TROU } from '../prisme';
import { aireDe } from '../region';
import { NATURE, volume, type Solide } from '../solide';
import { formeDeTole } from '../tole';
import { aretesOuvertes } from './fermeture';

/**
 * SOLIDES DES PIÈCES — fermés, faces dehors, au volume de la pièce.
 *
 * ⚠ Le volume algébrique d'un maillage ne vaut celui de la pièce que si toutes
 * ses faces regardent hors de la matière, et la coupe dynamique ne se remplit que
 * si aucune ne manque. Ces deux contrôles attrapent à peu près tout.
 */

const barre = (profileId: string, o: Partial<Member> = {}): Member => ({
  id: 'B',
  role: 'libre',
  profileId,
  grade: 'S235',
  start: v3(100, 200, 300),
  end: v3(2100, 200, 300),
  up: v3(0, 0, 1),
  mirrored: false,
  cutStart: squareCut(v3(100, 200, 300), v3(1, 0, 0), -1),
  cutEnd: squareCut(v3(2100, 200, 300), v3(1, 0, 0), 1),
  holes: [],
  notches: [],
  porteur: null,
  mark: 'B1',
  assemblage: 'B1',
  position: '',
  ...o,
});
const trou = (s: number, y: number, z: number, d: number, through: 'y' | 'z'): Hole => ({ s, at: { y, z }, d, through, part: 'ame', from: 'x' });
const entaille = (s0: number, s1: number, depth: number, side: Notch['side']): Notch => ({ s0, s1, depth, side, reason: '' });
/** Aire d'un trou tel qu'il est taillé : un polygone, un peu moins qu'un disque. */
const aireTrou = (d: number): number => (FACETTES_TROU / 2) * (d / 2) ** 2 * Math.sin((2 * Math.PI) / FACETTES_TROU);

const projets = [DEFAULT_PROJECT, ...TEMPLATES.map((t) => t.build())].map((p) => buildProject(p));

/** Contrôle chaque forme distincte une fois : les pièces identiques la partagent. */
function chaqueForme<T extends { cle: string; tailler: () => Solide }, P>(
  pieces: readonly P[],
  forme: (p: P) => T | null,
  controler: (s: Solide, p: P) => void,
): number {
  const vues = new Set<string>();
  for (const p of pieces) {
    const f = forme(p);
    if (!f || vues.has(f.cle)) continue;
    vues.add(f.cle);
    controler(f.tailler(), p);
  }
  return vues.size;
}

describe('barres', () => {
  it('sont fermées, au volume de la section moins les trous, sur tous les gabarits', () => {
    for (const m of projets) {
      const fentes = fentesDesTubes(m.members, m.plates);
      const n = chaqueForme(
        m.members,
        (b) => formeDeBarre(b, fentes.get(b.id)),
        (s, b) => {
          expect(aretesOuvertes(s), `${b.id} ${b.profileId}`).toBe(0);
          const aire = aireDe(sectionDe(b.profileId, b.mirrored));
          const brut = aire * cutLengths(b).axis;
          const v = volume(s);
          if (b.holes.length + (b.fentes?.length ?? 0) === 0) expect(v / brut, b.id).toBeCloseTo(1, 3);
          // Percée ou fendue, elle pèse un peu moins — jamais plus, jamais la moitié.
          else expect(v / brut, b.id).toBeGreaterThan(0.95);
          expect(v / brut, b.id).toBeLessThan(1.001);
        },
      );
      // C'est ce qui rend la vue rapide : quelques dizaines de formes pour tout le bâtiment.
      expect(n).toBeLessThan(m.members.length / 4);
    }
  });

  it('retirent exactement leurs trous : âme, semelles, et ailes en pente', () => {
    const cas: [string, Hole, number][] = [
      ['IPE 300', trou(500, 0, 40, 22, 'y'), 7.1],
      ['IPE 300', trou(500, 45, 150, 18, 'z'), 10.7],
      ['HEA 300', trou(800, -80, -140, 26, 'z'), 14],
      ['L 60x60x6', trou(400, 20, -16, 14, 'z'), 6],
      ['RHS 200x120x6', trou(400, 0, 80, 14, 'z'), 6],
      ['Z 200x2.0', trou(400, 0, 0, 14, 'y'), 2],
    ];
    for (const [id, h, e] of cas) {
      const plein = volume(formeDeBarre(barre(id)).tailler());
      const s = formeDeBarre(barre(id, { holes: [h] })).tailler();
      expect(aretesOuvertes(s), id).toBe(0);
      expect((plein - volume(s)) / (aireTrou(h.d) * e), id).toBeCloseTo(1, 2);
      // Son centre s'accroche à la mesure, sur chacune des deux faces.
      expect([...s.accroches].filter((_, i) => i % 4 === 3 && s.accroches[i] === NATURE.centre)).toHaveLength(2);
    }
    // Aile d'UPN, en pente de 8 % : la paroi traversée n'a pas d'épaisseur unique.
    const u = formeDeBarre(barre('UPN 200', { holes: [trou(500, 20, 95, 18, 'z')] })).tailler();
    expect(aretesOuvertes(u)).toBe(0);
  });

  it('montrent quand même un trou posé sur un congé', () => {
    // y = 12 mm : dans le congé d'âme, où la paroi n'est pas plane.
    const s = formeDeBarre(barre('IPE 400', { holes: [trou(500, 12, 190, 18, 'z')] })).tailler();
    expect(aretesOuvertes(s)).toBe(0);
    const plein = formeDeBarre(barre('IPE 400')).tailler();
    expect(s.indices.length).toBeGreaterThan(plein.indices.length);
  });

  it('portent leurs grugeages, simples, doubles et décalés', () => {
    const p = getProfile('IPE 300');
    if (p.shape !== 'I') throw new Error('profil inattendu');
    const plein = volume(formeDeBarre(barre('IPE 300')).tailler());
    // Une semelle et 20 mm d'âme, congés compris : au moins ce que compte la masse.
    const retire = (n: readonly Notch[]): number => {
      const s = formeDeBarre(barre('IPE 300', { notches: n })).tailler();
      expect(aretesOuvertes(s), JSON.stringify(n)).toBe(0);
      return plein - volume(s);
    };
    const simple = retire([entaille(0, 90, 30, 'sup')]);
    expect(simple).toBeGreaterThan(90 * (p.b * p.tf + (30 - p.tf) * p.tw) * 0.999);
    expect(retire([entaille(0, 90, 30, 'sup'), entaille(0, 90, 30, 'inf')])).toBeCloseTo(2 * simple, 0);
    expect(retire([entaille(0, 90, 30, 'sup'), entaille(0, 140, 30, 'inf')])).toBeCloseTo(simple * (1 + 140 / 90), 0);
    // En pleine longueur, et sur un chant de semelle.
    expect(retire([entaille(700, 790, 30, 'sup')])).toBeCloseTo(simple, 0);
    expect(retire([entaille(1900, 2000, 20, 'droite')])).toBeCloseTo(2 * 20 * p.tf * 100, 0);
  });

  it('entaillent le même côté d’une pièce en miroir que son modèle', () => {
    const cote = (mirrored: boolean): number => {
      const s = formeDeBarre(barre('UPN 200', { mirrored, notches: [entaille(0, 100, 10, 'droite')] })).tailler();
      // Le côté « droite » est celui des y de section positifs : le bout des ailes.
      const x = [...s.positions].filter((_, i) => i % 3 === 0);
      const y = [...s.positions].filter((_, i) => i % 3 === 1);
      const auBout = y.filter((_, i) => (x[i] as number) < 1e-6);
      return mirrored ? Math.min(...auBout) : Math.max(...auBout);
    };
    expect(cote(true)).toBeCloseTo(-cote(false), 6);
  });

  it('fendent les tubes sur la longueur engagée', () => {
    const fente: FenteOrientee = { about: 'origine', longueur: 80, largeur: 10, normale: v3(0, 1, 0) };
    for (const id of ['CHS 60.3x4', 'SHS 60x60x4']) {
      const p = getProfile(id);
      const plein = volume(formeDeBarre(barre(id)).tailler());
      const s = formeDeBarre(barre(id), [fente]).tailler();
      expect(aretesOuvertes(s), id).toBe(0);
      const t = 't' in p ? p.t : 0;
      // Deux parois traversées, un trait de 10 sur 80.
      expect((plein - volume(s)) / (2 * 10 * 80 * t), id).toBeCloseTo(1, 1);
      const deux = formeDeBarre(barre(id), [fente, { ...fente, about: 'extremite' }]).tailler();
      expect(aretesOuvertes(deux), id).toBe(0);
      expect(plein - volume(deux)).toBeCloseTo(2 * (plein - volume(s)), 0);
    }
  });

  it('ne confondent pas deux pièces qui diffèrent d’un trou', () => {
    const a = formeDeBarre(barre('IPE 300', { holes: [trou(500, 0, 40, 22, 'y')] }));
    const b = formeDeBarre(barre('IPE 300', { holes: [trou(501, 0, 40, 22, 'y')] }));
    const c = formeDeBarre(barre('IPE 300', { holes: [trou(500, 0, 40, 22, 'y')], start: v3(100, 200, 300), id: 'autre' }));
    expect(a.cle).not.toBe(b.cle);
    expect(a.cle).toBe(c.cle);
  });
});

describe('tôles et jarrets', () => {
  it('sont fermés, au volume de ce qui est découpé', () => {
    for (const m of projets) {
      chaqueForme(m.plates, formeDeTole, (s, pl) => {
        expect(aretesOuvertes(s), pl.id).toBe(0);
        const aire = Math.abs(polygonArea(pl.outline)) - pl.holes.reduce((x, h) => x + Math.abs(polygonArea(contourDeTrou(h, 24))), 0);
        expect(volume(s) / (aire * pl.thickness), pl.id).toBeCloseTo(1, 4);
      });
      chaqueForme(m.haunches, formeDeJarret, (s, h) => {
        expect(aretesOuvertes(s), h.id).toBe(0);
        // La masse du modèle ne compte pas les congés : quelques pour cent d'écart.
        const r = (volume(s) * RHO_ACIER) / haunchMassKg(h);
        expect(r, h.id).toBeGreaterThan(1);
        expect(r, h.id).toBeLessThan(1.05);
        // ⚠ Rien sous la sous-face : le jarret ne descend pas plus bas que sur les plans.
        expect(s.min[2]).toBeCloseTo(0, 6);
      });
    }
  });
});

describe('boulonnerie', () => {
  it('compte quatre écrous par lierne et tous les boulons du modèle', () => {
    for (const m of projets) {
      const f = fixationsDe(m);
      const liernes = m.members.filter((b) => b.role === 'lierne').length;
      expect(f.filter((x) => x.genre === 'ecrous')).toHaveLength(2 * liernes);
      expect(f.filter((x) => x.genre !== 'ecrous')).toHaveLength(m.stats.boltCount);
    }
  });

  it('serre l’empilage entre tête et écrou, tige à la longueur commandée', () => {
    const f = { d: 20, serrage: 33.5, longueur: 65 };
    for (const detail of [true, false]) {
      const s = formeDeFixation('boulon', detail);
      const z = [...s.positions].filter((_, i) => i % 3 === 2).map((x) => coteDeFixation(x, f));
      // Aucun sommet de la tête ou de l'écrou dans l'épaisseur serrée : ils sont dehors.
      const appuis = [...new Set(z.map((x) => Math.round(x * 10) / 10))].sort((a, b) => a - b);
      expect(Math.min(...z)).toBeLessThan(-0.6 * f.d);
      expect(Math.max(...z)).toBeGreaterThan(f.serrage + 0.7 * f.d);
      expect(appuis.some((x) => x > 0.1 && x < f.serrage - 0.1)).toBe(false);
    }
    const z = [...formeDeFixation('boulon', true).positions].filter((_, i) => i % 3 === 2).map((x) => coteDeFixation(x, f));
    // Sous tête : la rondelle, puis la longueur de tige.
    expect(Math.max(...z)).toBeCloseTo(f.longueur - 0.19 * f.d, 4);
  });

  it('est faite de solides fermés', () => {
    for (const genre of ['boulon', 'ancrage', 'ecrous'] as const) {
      for (const detail of [true, false]) {
        const s = formeDeFixation(genre, detail);
        // À l'échelle d'un M100, pour la tolérance de rapprochement des sommets.
        const grand = { ...s, positions: s.positions.map((x) => x * 100) };
        expect(aretesOuvertes(grand), `${genre} ${detail}`).toBe(0);
        expect(volume(grand)).toBeGreaterThan(0);
      }
    }
  });
});

describe('sections', () => {
  it('assombrissent l’intérieur d’un I et laissent ses semelles à l’air libre', () => {
    const c = sectionDe('IPE 400', false).exterieur;
    const dessus = c.filter((x) => x.a.z > 199 && x.b.z > 199);
    const ame = c.filter((x) => Math.abs(x.b.z - x.a.z) > 200);
    for (const x of dessus) expect(x.oa).toBeCloseTo(1, 6);
    for (const x of ame) expect(x.oa).toBeLessThan(0.7);
    // Le tracé reste celui des plans.
    const plan = sectionOutline(getProfile('IPE 400'), 5);
    expect(aireDe(sectionDe('IPE 400', false))).toBeCloseTo(polygonArea(plan.outer), 6);
  });
});
