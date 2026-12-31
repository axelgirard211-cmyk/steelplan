import { describe, expect, it } from 'vitest';
import { buildProject, plateMassKg } from '../../build/buildProject';
import { milliers } from '../../math/nombre';
import { v3 } from '../../math/vec3';
import { frameStations } from '../../model/grid';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { TEMPLATES } from '../../model/templates';
import { FORMATS } from '../layout';
import type { DrawEntity } from '../scene';
import type { Sheet } from '../sheet';
import { elementsAFabriquer, tolesLibres } from '../sheets/element';
import { sheetsMontage } from '../sheets/montage';
import { emplacement, type Lieu } from '../sheets/ordreDeMontage';
import { H_REPERE } from '../sheets/reperageVues';

/**
 * PLANS DE REPÉRAGE ET DE MONTAGE.
 *
 * ⚠ Ce que ces planches doivent au chantier, et que rien d'autre ne lui donne :
 * quelle pièce va à quelle file, et dans quel ordre lever. Deux exigences en
 * découlent, et elles sont contraires à celles d'un plan d'ensemble :
 *  - CHAQUE pièce porte son repère, pas un exemplaire par famille ;
 *  - AUCUN repère du modèle ne peut manquer au tableau de montage. Une pièce
 *    absente de la liste est une pièce qui reste sur le camion.
 */

const P = DEFAULT_PROJECT;
const MODEL = buildProject(P);
const META = P.meta;
const PLANCHES = sheetsMontage(MODEL, P, { page: 1, total: 60, meta: META });
const planche = (id: string): Sheet => {
  const s = PLANCHES.find((x) => x.id === id);
  if (!s) throw new Error(`planche ${id} absente`);
  return s;
};
const VUES = ['montage-plan', 'montage-avant', 'montage-arriere', 'montage-pignons'];
/** L'ordre de montage tient sur autant de planches que sa liste en demande. */
const ordreDe = (planches: readonly Sheet[]): Sheet[] => planches.filter((s) => s.id.startsWith('montage-ordre'));

const textes = (s: Sheet): string[] =>
  s.scene.entities.flatMap((e: DrawEntity) => (e.kind === 'texte' ? [e.texte] : []));

/**
 * Marques portées SUR LE DESSIN, à l'exclusion du tableau de montage.
 *
 * ⚠ Le tableau cite lui aussi tous les repères : les compter ensemble ferait
 * passer pour un repérage ce qui n'est qu'une ligne de nomenclature. Le calque
 * `reperage` les sépare exactement.
 */
const marquesDessinees = (s: Sheet): string[] =>
  s.scene.entities.flatMap((e: DrawEntity) =>
    e.kind === 'texte' && e.layer === 'reperage' ? [e.texte] : [],
  );

describe('repérage pièce par pièce', () => {
  it('édite la toiture, chaque long pan, les pignons et l’ordre de montage', () => {
    /*
     * ⚠ Une seule élévation superposait les deux long-pans : le monteur ne
     * savait pas de quel côté était la palée qu'il lisait. Une vue par façade.
     */
    expect(PLANCHES.slice(0, 4).map((s) => s.id)).toEqual(VUES);
    expect(ordreDe(PLANCHES).length).toBe(PLANCHES.length - 4);
    expect(ordreDe(PLANCHES).length).toBeGreaterThan(0);
    for (const s of PLANCHES) expect(s.kind).toBe('montage');
  });

  it('répète le repère sur CHAQUE file, et non une seule fois', () => {
    /*
     * ⚠ C'est toute la différence avec un plan d'ensemble. Celui-ci repère un
     * exemplaire pour identifier une famille ; le plan de montage repère chaque
     * pièce à sa position. Un seul « PO1 » sur la planche et le monteur ne sait
     * pas si les six files portent le même poteau.
     */
    for (const id of ['montage-avant', 'montage-arriere']) {
      // Un poteau par file, courant (PO1A) ou d'angle (PO1B…) : tous repérés.
      const marques = marquesDessinees(planche(id)).filter((t) => /^PO1[A-Z]?$/.test(t));
      expect(marques.length, `${id} : ${marques.length} repère(s) PO1`).toBe(frameStations(P.grid).length);
    }
  });

  it('numérote les files sur le plan et les long-pans, les long-pans sur les pignons', () => {
    // Seule façon de situer une pièce sur le chantier.
    for (const id of ['montage-plan', 'montage-avant', 'montage-arriere']) {
      const t = marquesDessinees(planche(id));
      for (let i = 1; i <= frameStations(P.grid).length; i++) expect(t, `${id} : file ${i}`).toContain(`${i}`);
    }
    const pignons = marquesDessinees(planche('montage-pignons'));
    expect(pignons).toContain('A');
    expect(pignons).toContain('B');
  });

  it('ne pose aucun repère sur un autre', () => {
    /*
     * ⚠ Les repères s'écrivaient sur les barres et les uns sur les autres :
     * « TR1B » se lisait barré par l'âme de la traverse. Chacun a désormais sa
     * place, sur un masque qui coupe les traits sous lui.
     */
    for (const id of VUES) {
      const boites = planche(id).scene.entities.flatMap((e: DrawEntity) => {
        if (e.kind !== 'texte' || e.layer !== 'reperage' || e.hauteur !== H_REPERE) return [];
        const l = (e.texte.length * 0.62 * H_REPERE) / 2;
        return [{ texte: e.texte, x0: e.at.x - l, x1: e.at.x + l, y0: e.at.y - H_REPERE / 2, y1: e.at.y + H_REPERE / 2 }];
      });
      expect(boites.length, id).toBeGreaterThan(0);
      for (let i = 0; i < boites.length; i++) {
        for (let j = i + 1; j < boites.length; j++) {
          const a = boites[i]!;
          const b = boites[j]!;
          const recouvre = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
          expect(recouvre, `${id} : ${a.texte} sur ${b.texte}`).toBe(false);
        }
      }
      // Et chacun sur son masque blanc.
      const masques = planche(id).scene.entities.filter((e) => e.kind === 'remplissage' && e.gris === 1);
      expect(masques.length, id).toBe(boites.length);
    }
  });
});

describe('ordre de montage', () => {
  const table = ordreDe(PLANCHES).flatMap(textes).join('\n');
  /** Les cellules de la ligne d'un repère, de gauche à droite. */
  const cellule = (repere: string): string[] => {
    const e = ordreDe(PLANCHES).map((s) => s.scene.entities.flatMap((x) => (x.kind === 'texte' ? [x] : []))).find((l) => l.some((x) => x.texte === repere))!;
    const y = e.find((x) => x.texte === repere)!.at.y;
    return e.filter((x) => Math.abs(x.at.y - y) < 0.01).sort((a, b) => a.at.x - b.at.x).map((x) => x.texte);
  };

  it('lève les poteaux avant les traverses, et les contreventements avant les pannes', () => {
    /*
     * ⚠ Les contreventements AVANT l'ossature secondaire, et ce n'est pas de
     * l'ordonnancement : tant qu'une travée n'est pas contreventée, elle ne tient
     * que par la grue. Poser les pannes d'abord revient à charger une structure
     * qui n'est pas encore stable.
     */
    const rang = (t: string): number => table.indexOf(t);
    expect(rang('1 — Poteaux et potelets')).toBeGreaterThanOrEqual(0);
    expect(rang('1 — Poteaux et potelets')).toBeLessThan(rang('2 — Traverses et fermes'));
    expect(rang('2 — Traverses et fermes')).toBeLessThan(rang('3 — Contreventements'));
    expect(rang('3 — Contreventements')).toBeLessThan(rang('4 — Pannes, lisses et liernes'));
    expect(table).toContain('Le contreventement d’une travée se pose AVANT de libérer la grue.');
  });

  it('N’OUBLIE AUCUN REPÈRE du modèle', () => {
    /*
     * ⚠ L'invariant qui compte. Un rôle qu'aucune phase ne couvrirait ferait
     * disparaître ses pièces du tableau sans un mot — et une pièce absente de la
     * liste de montage est une pièce qui reste sur le camion. Le silence n'est
     * pas une réponse acceptable, ici comme ailleurs.
     */
    // Les repères d'ASSEMBLAGE des pièces qui se lèvent : une échantignolle
    // soudée arrive avec sa traverse, elle ne se monte pas seule.
    const attendus = new Set(MODEL.members.filter((m) => m.porteur === null).map((m) => m.assemblage));
    const listes = new Set(ordreDe(PLANCHES).flatMap(textes));
    const manquants = [...attendus].filter((m) => !listes.has(m));
    expect(manquants, `absents du tableau de montage : ${manquants.join(', ')}`).toEqual([]);
  });

  it('porte aussi les chevêtres d’ouverture', () => {
    // Le projet par défaut n'en a pas : sans ouverture, leur oubli ne se voyait pas.
    const p = {
      ...P,
      ouvertures: {
        enabled: true,
        profile: 'UPE 160',
        grade: 'S235',
        items: [{ id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 }],
      },
    } as const;
    const m = buildProject(p);
    const listes = new Set(ordreDe(sheetsMontage(m, p, { page: 1, total: 60, meta: META })).flatMap(textes));
    const chevetres = new Set(m.members.filter((x) => x.role === 'chevetre' && x.porteur === null).map((x) => x.assemblage));
    expect(chevetres.size).toBeGreaterThan(0);
    expect([...chevetres].filter((c) => !listes.has(c))).toEqual([]);
  });

  it('titre ses colonnes', () => {
    /*
     * ⚠ Les titres étaient relégués en note de bas de liste, « Repère · Profil ·
     * Nb · kg/pièce », et la liste elle-même n'en portait aucun.
     */
    const t = textes(ordreDe(PLANCHES)[0]!);
    for (const titre of ['Repère', 'Pièce', 'Profil', 'Longueur', 'Nb', 'kg / pièce', 'kg', 'Où elle se monte']) expect(t).toContain(titre);
  });

  it('dit de chaque repère où il se monte', () => {
    // Un poteau par croisement de file : c'est ainsi que le chantier l'appelle.
    const deplier = (t: string): string[] =>
      t.split(', ').flatMap((x) => {
        const [de, a] = x.split(' à ').map((c) => Number(c.slice(1)));
        return Array.from({ length: (a ?? de!) - de! + 1 }, (_, i) => `${x[0]}${de! + i}`);
      });
    const poteaux = MODEL.members.filter((m) => m.role === 'poteau');
    for (const repere of new Set(poteaux.map((m) => m.assemblage))) {
      const attendus = poteaux.filter((m) => m.assemblage === repere).map((m) => `${m.start.y < P.grid.span / 2 ? 'A' : 'B'}${Math.round(m.start.x / P.grid.baySpacing) + 1}`);
      expect(deplier(cellule(repere).at(-1)!).sort(), repere).toEqual(attendus.sort());
    }
    expect(cellule(MODEL.members.find((m) => m.role === 'panne')!.assemblage).at(-1)).toBe('toutes les travées');
  });

  it('nomme files, travées et côtés comme le plan de repérage', () => {
    const g = P.grid; // 5 travées de 6 m, 20 m de portée
    const barre = (x0: number, y0: number, x1: number, y1: number): Lieu => ({ a: v3(x0, y0, 0), b: v3(x1, y1, 0) });
    expect(emplacement([barre(0, 0, 0, 0)], g)).toBe('A1');
    expect(emplacement([12_000, 18_000, 24_000, 0].map((x) => barre(x, 20_000, x, 20_000)), g)).toBe('B1, B3 à B5');
    expect(emplacement([barre(12_000, 200, 12_000, 9_990)], g)).toBe('file 3, côté A');
    expect(emplacement([barre(12_000, 200, 12_000, 9_990), barre(18_000, 19_800, 18_000, 10_010)], g)).toBe('côté A : file 3 ; côté B : file 4');
    expect(emplacement([0, 30_000].flatMap((x) => [5_000, 10_000, 15_000].map((y) => barre(x, y, x, y))), g)).toBe('files 1, 6');
    expect(emplacement([0, 1, 2, 3, 4].map((i) => barre(i * 6000, 5_000, (i + 1) * 6000, 5_000)), g)).toBe('toutes les travées, côté A');
    // Une panne continue sur deux travées, puis le montant d'un portail entre deux files.
    expect(emplacement([barre(0, 5_000, 12_000, 5_000)], g)).toBe('travées 1-2, 2-3, côté A');
    expect(emplacement([barre(7_000, 0, 7_000, 0)], g)).toBe('travée 2-3, côté A');
    // Un seul versant : c'est la mi-portée qui sépare les deux façades.
    expect(emplacement([barre(6_000, 0, 6_000, 20_000)], { ...g, roofType: 'monopente' })).toBe('file 2');
  });

  it('donne la masse unitaire ET celle de la phase', () => {
    // L'une décide de l'engin, l'autre de la journée.
    const poteaux = elementsAFabriquer(MODEL).filter((x) => x.membre.role === 'poteau' || x.membre.role === 'potelet');
    const n = poteaux.reduce((somme, x) => somme + x.quantite, 0);
    const kg = poteaux.reduce((somme, x) => somme + x.quantite * x.masseUnitaire, 0);
    expect(table).toContain(`1 — Poteaux et potelets — ${n} pièces, ${milliers(kg)} kg`);
    const un = poteaux[0]!;
    const cells = cellule(un.repere);
    expect(cells).toContain(un.masseUnitaire.toFixed(0));
    expect(cells).toContain(milliers(un.masseUnitaire * un.quantite));
  });

  it('compte aussi les goussets, boulonnés au montage et soudés à rien', () => {
    /*
     * ⚠ Une halle sur fermes se monte avec ses goussets : deux tonnes et demie de
     * tôles qui ne figuraient dans aucune phase, donc sur aucune liste du chantier.
     */
    for (const gabarit of TEMPLATES) {
      const p = gabarit.build();
      const m = buildProject(p);
      const t = ordreDe(sheetsMontage(m, p, { page: 1, total: 60, meta: p.meta })).flatMap(textes);
      for (const mark of new Set(tolesLibres(m).map((pl) => pl.mark))) expect(t, `${gabarit.id} ${mark}`).toContain(mark);
      const phases = t.flatMap((x) => /^\d — .* pièces?, ([\d\s]+) kg$/.exec(x)?.[1] ?? []).map((x) => Number(x.replace(/\s/g, '')));
      expect(Math.abs(phases.reduce((a, b) => a + b, 0) - m.stats.massKg), gabarit.id).toBeLessThanOrEqual(phases.length / 2 + 0.01);
    }
  });

  it('annonce ce que la grue lève de plus lourd, ferme assemblée au sol comprise', () => {
    expect(table).toMatch(/La plus lourde : TR1[A-Z], \d+ kg/);
    const p = TEMPLATES.find((x) => x.id === 'ferme-treillis')!.build();
    const m = buildProject(p);
    const t = ordreDe(sheetsMontage(m, p, { page: 1, total: 60, meta: p.meta })).flatMap(textes).join('\n');
    // Une ferme se lève d'un bloc : ses barres et ses goussets, sur une file.
    const barres = elementsAFabriquer(m);
    const file = (x: number): number => Math.round(x / p.grid.baySpacing);
    const parFile = frameStations(p.grid).map(
      (_, i) =>
        m.members
          .filter((x) => ['membrure-sup', 'membrure-inf', 'montant', 'diagonale'].includes(x.role) && file(x.start.x) === i)
          .reduce((somme, x) => somme + barres.find((e) => e.repere === x.assemblage)!.masseUnitaire, 0) +
        tolesLibres(m).filter((pl) => pl.kind === 'gousset' && file(pl.origin.x) === i).reduce((somme, pl) => somme + plateMassKg(pl), 0),
    );
    const ferme = Math.max(...parFile);
    const annonce = /Une ferme assemblée au sol : ([\d\s]+) kg/.exec(t)?.[1]?.replace(/\s/g, '');
    expect(Math.abs(Number(annonce) - ferme)).toBeLessThan(1);
  });

  it('fait boulonner au sol une traverse livrée en deux tronçons, et donne ce qu’elle pèse entière', () => {
    // ⚠ Seuls les tronçons étaient pesés : la grue se choisissait sur la moitié de ce qu'elle lève.
    expect(table).not.toContain('tronçon');
    const { splice } = P.connections;
    const p = { ...P, connections: { ...P.connections, splice: { ...splice, enabled: true } } };
    const m = buildProject(p);
    const t = ordreDe(sheetsMontage(m, p, { page: 1, total: 60, meta: META })).flatMap(textes);
    const pese = (id: string): number => elementsAFabriquer(m).find((e) => e.repere === m.members.find((x) => x.id === id)!.assemblage)!.masseUnitaire;
    const entieres = m.members.filter((x) => x.role === 'traverse' && x.id.endsWith('a')).map((x) => pese(x.id) + pese(`${x.id.slice(0, -1)}b`));
    expect(entieres.length).toBe(2 * frameStations(p.grid).length);
    expect(t).toContain(`Une traverse, ses deux tronçons boulonnés au sol : ${milliers(Math.max(...entieres))} kg, à lever d’un bloc.`);
  });
});

describe('pignons', () => {
  it('se dessinent aussi grand que la planche le permet, côte à côte ou l’un sur l’autre', () => {
    // ⚠ Côte à côte, deux pignons de 15 ou de 20 m imposaient un A2 rempli au quart.
    for (const id of ['hangar-agricole', 'vierge']) {
      const p = TEMPLATES.find((x) => x.id === id)!.build();
      const s = sheetsMontage(buildProject(p), p, { page: 1, total: 60, meta: p.meta }).find((x) => x.id === 'montage-pignons')!;
      expect([s.format, s.echelle], id).toEqual(['A3', 100]);
    }
  });
});

describe('robustesse', () => {
  it('tient dans le cadre sur tous les gabarits', () => {
    for (const t of TEMPLATES) {
      const p = t.build();
      const m = buildProject(p);
      for (const s of sheetsMontage(m, p, { page: 1, total: 60, meta: p.meta })) {
        const f = FORMATS[s.format];
        expect(JSON.stringify(s.scene.entities), `${t.id} / ${s.titre}`).not.toMatch(
          /null|NaN|Infinity/,
        );
        // Aucun repère laissé sans place sur les gabarits livrés.
        expect(textes(s).filter((x) => x.startsWith('Repères sans place')), `${t.id} / ${s.titre}`).toEqual([]);
        for (const e of s.scene.entities) {
          const pts =
            e.kind === 'ligne'
              ? [e.a, e.b]
              : e.kind === 'polyligne'
                ? e.points
                : e.kind === 'cercle' || e.kind === 'arc'
                  ? [e.c]
                  : e.kind === 'texte'
                    ? [e.at]
                    : [];
          for (const q of pts) {
            expect(q.x, `${t.id} / ${s.titre} : x = ${q.x.toFixed(1)}`).toBeGreaterThan(0);
            expect(q.x, `${t.id} / ${s.titre} : x = ${q.x.toFixed(1)}`).toBeLessThan(f.largeur);
            expect(q.y, `${t.id} / ${s.titre} : y = ${q.y.toFixed(1)}`).toBeGreaterThan(-10);
            expect(q.y, `${t.id} / ${s.titre} : y = ${q.y.toFixed(1)}`).toBeLessThan(f.hauteur);
          }
        }
      }
    }
  });

  it('n’émet que des échelles normalisées', () => {
    const normalisees = [1, 2, 5, 10, 20, 50, 100, 200, 500];
    for (const s of PLANCHES) expect(normalisees).toContain(s.echelle);
    // Le plan de toiture d'une halle courante se lit au 1:100, quitte à passer en A2.
    expect(planche('montage-plan').echelle).toBeLessThanOrEqual(100);
  });
});
