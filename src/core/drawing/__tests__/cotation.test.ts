import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { groupByMark } from '../../build/marks';
import type { Member } from '../../geometry/member';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { TEMPLATES } from '../../model/templates';
import type { ProjectParams } from '../../model/project';
import { deg2rad } from '../../math/tolerance';
import { chaineDeCotes, coteLineaire, coteRepetee } from '../dimension';
import { DrawScene, pt, type DrawEntity, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { sheetDebit } from '../sheets/debit';
import { sheetFacade, type Face } from '../sheets/facades';
import { elementsAFabriquer } from '../sheets/element';
import { sheetFabrication } from '../sheets/fabrication';
import { sheetsTolesAPlat } from '../sheets/tolesAPlat';
import { coinsDe } from './textesSuperposes';

/**
 * LISIBILITÉ DE LA COTATION SUR LES PLANS D'ATELIER.
 *
 * ⚠ Une cote illisible n'est pas un défaut de présentation : c'est une cote
 * PERDUE. L'ouvrier qui ne peut pas la lire mesure sur le dessin, et le dessin
 * est à l'échelle 1:20.
 *
 * Deux recouvrements ont existé, tous deux venant de la même cause — la PINCE et
 * les ENTRAXES tracés sur une seule ligne de cote :
 *  - « 65 » sous « 5 × 122 = 610 » sur l'élévation d'un poteau ;
 *  - « 45 » sous « 260 » sur la vue à plat d'une platine de pied.
 * Rien ne les signalait : les valeurs étaient justes, les traits dans le cadre,
 * et le contrôle de non-débordement passait.
 */

/** Chasse moyenne d'un caractère, en fraction de la hauteur du texte. */
const CHASSE = 0.55;
/**
 * Recouvrement toléré (mm papier).
 *
 * Deux libellés qui se frôlent restent lisibles ; c'est le chevauchement franc
 * qui efface un chiffre. Les défauts constatés faisaient 1,9 et 3,8 mm.
 */
const TOLERANCE = 1.2;

/** Un libellé de cote : nombre seul, cote répétée, angle, cote préfixée. */
const EST_UNE_COTE = /^(mini |maxi )?[\d\s×.,°=-]+$/u;

interface Boite {
  readonly texte: string;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** Boîte englobante d'un texte, rotation comprise. */
function boiteDe(e: Extract<DrawEntity, { kind: 'texte' }>): Boite {
  const largeur = e.texte.length * e.hauteur * CHASSE;
  const dx = e.ancrage === 'centre' ? -largeur / 2 : e.ancrage === 'droite' ? -largeur : 0;
  const dy = e.ligneDeBase === 'milieu' ? -e.hauteur / 2 : e.ligneDeBase === 'haut' ? -e.hauteur : 0;

  const a = deg2rad(e.rotation);
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const coins = [
    [dx, dy],
    [dx + largeur, dy],
    [dx + largeur, dy + e.hauteur],
    [dx, dy + e.hauteur],
  ].map(([u, v]) => ({
    x: e.at.x + (u as number) * cos - (v as number) * sin,
    y: e.at.y + (u as number) * sin + (v as number) * cos,
  }));

  return {
    texte: e.texte,
    x0: Math.min(...coins.map((c) => c.x)),
    x1: Math.max(...coins.map((c) => c.x)),
    y0: Math.min(...coins.map((c) => c.y)),
    y1: Math.max(...coins.map((c) => c.y)),
  };
}

/** Couples de cotes dont les libellés se recouvrent franchement. */
function recouvrements(s: Sheet): string[] {
  const boites = s.scene.entities
    .flatMap((e) => (e.kind === 'texte' ? [e] : []))
    .filter((e) => EST_UNE_COTE.test(e.texte))
    .map(boiteDe);

  const out: string[] = [];
  for (let i = 0; i < boites.length; i++) {
    for (let j = i + 1; j < boites.length; j++) {
      const a = boites[i] as Boite;
      const b = boites[j] as Boite;
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (ox > TOLERANCE && oy > TOLERANCE) {
        out.push(`« ${a.texte} » sous « ${b.texte} » (${ox.toFixed(1)} × ${oy.toFixed(1)} mm)`);
      }
    }
  }
  return out;
}

/** Les planches d'ENSEMBLE : vue en plan, quatre façades, coupes. */
function planchesEnsemble(p: ProjectParams): Sheet[] {
  const model = buildProject(p);
  const opts = { page: 1, total: 99, meta: p.meta };
  return (['avant', 'arriere', 'ouest', 'est'] as Face[]).map((f) =>
    sheetFacade(model, p, f, opts),
  );
}

/** Les planches d'atelier d'un projet : débits et fabrications. */
function planchesAtelier(p: ProjectParams): Sheet[] {
  const model = buildProject(p);
  const debits = [...groupByMark(model.members).entries()].map(([, l], i) =>
    sheetDebit(l[0] as Member, {
      page: i + 1,
      total: 99,
      meta: p.meta,
      quantite: l.length,
    }),
  );
  const fabrications = elementsAFabriquer(model).map((e, i) =>
    sheetFabrication(e, { page: i + 1, total: 99, meta: p.meta, finition: p.finition }),
  );
  const toles = sheetsTolesAPlat(model, { page: 1, total: 99, meta: p.meta, finition: p.finition });
  return [...debits, ...fabrications, ...toles];
}

describe('cotation des façades', () => {
  it('n’écrit jamais deux cotes l’une sur l’autre', () => {
    /*
     * ⚠ Étendu aux façades le jour où elles sont passées de une à quatre. Une
     * façade vue de l'extérieur retourne le repère : la chaîne de cotes s'y
     * déroule de droite à gauche, et la cote totale bascule de l'autre côté de
     * la chaîne. C'est exactement le genre de basculement qui met deux nombres
     * au même endroit sans que personne le remarque avant l'impression.
     */
    for (const s of planchesEnsemble(DEFAULT_PROJECT)) {
      expect(recouvrements(s), s.titre).toEqual([]);
    }
  });
});

describe('cotation des planches d’atelier', () => {
  it('n’écrit jamais deux cotes l’une sur l’autre', () => {
    for (const s of planchesAtelier(DEFAULT_PROJECT)) {
      expect(recouvrements(s), s.titre).toEqual([]);
    }
  });

  it('tient sur tous les gabarits, treillis compris', () => {
    for (const t of TEMPLATES) {
      for (const s of planchesAtelier(t.build())) {
        expect(recouvrements(s), `${t.id} — ${s.titre}`).toEqual([]);
      }
    }
  });
});

describe('cote linéaire, quel que soit le sens où on la trace', () => {
  /*
   * ⚠ Une façade vue de l'autre côté se cote de droite à gauche. Le texte, ramené
   * à l'endroit, passait alors SOUS le trait et se trouvait barré ; serrée, la
   * cote s'écrivait sur la queue de sa flèche.
   */
  const o = pt(100, 100);
  const sens: [string, number][] = [['à droite', 0], ['à gauche', 180], ['en haut', 90], ['en bas', -90], ['en biais', 35], ['en biais, à rebours', 215]];

  /** Le point est-il dans le quadrilatère (convexe) du texte ? */
  const dedans = (q: Pt, c: readonly Pt[]): boolean =>
    c.every((a, i) => {
      const b = c[(i + 1) % c.length] as Pt;
      return (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x) > 0;
    });

  for (const [nom, angle] of sens) {
    for (const [cas, l] of [['large', 60], ['serrée', 5]] as const) {
      it(`${cas}, tracée ${nom} : aucun trait ne barre le nombre`, () => {
        const s = new DrawScene();
        const b = pt(o.x + l * Math.cos(deg2rad(angle)), o.y + l * Math.sin(deg2rad(angle)));
        coteLineaire(s, o, b, 0, 1234, { attaches: false });
        const texte = s.entities.find((e) => e.kind === 'texte') as Extract<DrawEntity, { kind: 'texte' }>;
        const coins = coinsDe(texte);
        for (const e of s.entities) {
          if (e.kind !== 'ligne') continue;
          for (let k = 0; k <= 200; k++) {
            const q = pt(e.a.x + ((e.b.x - e.a.x) * k) / 200, e.a.y + ((e.b.y - e.a.y) * k) / 200);
            expect(dedans(q, coins), `${q.x.toFixed(1)} ; ${q.y.toFixed(1)}`).toBe(false);
          }
        }
      });
    }
  }
});

describe('cotes qui s’additionnent', () => {
  const nombres = (s: DrawScene): string[] => s.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));

  it('une chaîne fait toujours son total, arrondis compris', () => {
    // Pinces de 55,5 mm sur une platine de 700 : « 55 + 589 + 55 » faisait 699.
    const s = new DrawScene();
    chaineDeCotes(s, [0, 55.5, 644.5, 700].map((x) => pt(x, 0)), -10, [55.5, 589, 55.5], { decalageTotal: -20 });
    const [a, b, c, total] = nombres(s).map(Number);
    expect(total).toBe(700);
    expect((a as number) + (b as number) + (c as number)).toBe(700);
  });

  it('des entraxes répétés ne disent jamais une égalité fausse', () => {
    const repete = (n: number, e: number): string | undefined => {
      const s = new DrawScene();
      coteRepetee(s, pt(0, 0), pt(200, 0), 5, n, e);
      return nombres(s)[0];
    };
    expect(repete(5, 122)).toBe('5 × 122 = 610');
    // « 5 × 122 = 612 » : le lecteur qui refait le compte ne sait plus lequel croire.
    expect(repete(5, 122.36)).toBe('5 × 122,4 = 612');
    expect(repete(6, 6000)).toBe('6 × 6000 = 36000');
  });
});
