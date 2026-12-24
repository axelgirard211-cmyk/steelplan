import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, scale, v3, type Vec3 } from '../../math/vec3';
import { plateFrame } from '../connections/geom';
import { railLevels } from '../secondaire/niveaux';
import { ouverturesValides, soustraire } from '../secondaire/ouvertures';
import { ouverturesRefusees } from '../secondaire/refusDesOuvertures';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { roofZ } from '../../model/grid';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { getTemplate } from '../../model/templates';
import { validateProject } from '../../model/validate';
import { buildProject } from '../buildProject';
import { buildEnveloppe, piedDuBardage } from '../enveloppe';

const PORTAIL: Ouverture = {
  id: 'P1',
  face: 'long-pan-gauche',
  type: 'portail',
  // Entre les poteaux des files 2 et 3 (6 et 12 m), avec la place des attaches.
  position: 7000,
  largeur: 4000,
  hauteur: 4500,
  allege: 0,
};

const CHASSIS: Ouverture = {
  id: 'F1',
  face: 'pignon-ouest',
  type: 'chassis',
  position: 6000,
  largeur: 2000,
  hauteur: 1500,
  allege: 2000,
};

function avec(items: Ouverture[]): ProjectParams {
  return {
    ...DEFAULT_PROJECT,
    ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items },
  };
}

const troisiemeLisse = (): number => railLevels(DEFAULT_PROJECT)[2] as number;

/* ================================================================== */
/* Découpe des lisses                                                  */
/* ================================================================== */

describe('soustraction d’intervalles', () => {
  it('coupe un segment en DEUX quand le trou est au milieu', () => {
    /*
     * ⚠ Les deux morceaux comptent. Ne garder que le plus long — ou renoncer au
     * segment entier dès qu'il y a recoupement — ferait disparaître du bardage
     * juste à côté du portail, là où il en faut le plus.
     */
    expect(soustraire(0, 6000, [[2000, 4000]])).toEqual([
      [0, 2000],
      [4000, 6000],
    ]);
  });

  it('laisse le segment intact quand le trou est ailleurs', () => {
    expect(soustraire(0, 6000, [[7000, 9000]])).toEqual([[0, 6000]]);
  });

  it('supprime le segment quand le trou le couvre entièrement', () => {
    expect(soustraire(2000, 4000, [[0, 6000]])).toEqual([]);
  });

  it('ne débite pas un résidu de quelques millimètres', () => {
    // Un bout de 50 mm n'est pas une lisse : ni commandable, ni posable.
    expect(soustraire(0, 6000, [[50, 6000]])).toEqual([]);
  });

  it('encaisse plusieurs trous sur le même segment', () => {
    expect(
      soustraire(0, 10_000, [
        [2000, 3000],
        [6000, 7000],
      ]),
    ).toEqual([
      [0, 2000],
      [3000, 6000],
      [7000, 10_000],
    ]);
  });
});

/* ================================================================== */
/* Le modèle construit                                                 */
/* ================================================================== */

describe('ouvertures dans le modèle', () => {
  const M = buildProject(avec([PORTAIL, CHASSIS]));

  it('AUCUNE lisse ne traverse une ouverture', () => {
    /*
     * ⚠ L'INVARIANT DE L'OUVERTURE. Une lisse qui traverserait le portail
     * passerait au travers de la porte : invisible sur une vue d'ensemble, elle
     * se découvre le jour où le menuisier vient poser le dormant. Le contrôle
     * porte sur la GÉOMÉTRIE des barres, pas sur le compte : une lisse peut
     * légitimement être coupée en deux et rester deux lisses.
     */
    const fautes: string[] = [];
    for (const o of ouverturesValides(avec([PORTAIL, CHASSIS]))) {
      const longPan = o.face.startsWith('long-pan');
      for (const l of M.members.filter((m) => m.role === 'lisse')) {
        const z = l.start.z;
        if (z < o.allege || z > o.allege + o.hauteur) continue;
        // Abscisse de la lisse le long de sa façade, et sa position hors façade.
        const s0 = Math.min(longPan ? l.start.x : l.start.y, longPan ? l.end.x : l.end.y);
        const s1 = Math.max(longPan ? l.start.x : l.start.y, longPan ? l.end.x : l.end.y);
        const horsPlan = longPan ? l.start.y : l.start.x;
        // Seule la façade concernée est en cause : l'autre long pan est ailleurs.
        const memeFacade =
          o.face === 'long-pan-gauche' || o.face === 'pignon-ouest'
            ? horsPlan < 0
            : horsPlan > 0;
        if (!memeFacade) continue;
        const chevauche = s0 < o.position + o.largeur - 1 && o.position + 1 < s1;
        if (chevauche) fautes.push(`${o.id} traversée par ${l.id} (${s0}…${s1} à z=${z})`);
      }
    }
    expect(fautes, fautes.join('\n')).toHaveLength(0);
  });

  it('borde chaque ouverture de deux montants et d’un linteau', () => {
    const chevetres = M.members.filter((m) => m.role === 'chevetre');
    for (const id of ['P1', 'F1']) {
      const siens = chevetres.filter((c) => c.id.startsWith(`${id}-`));
      expect(siens.filter((c) => c.position.startsWith('montant')), id).toHaveLength(2);
      expect(siens.filter((c) => c.position.startsWith('linteau')), id).toHaveLength(1);
    }
  });

  it('ne pose une traverse basse QUE sous une allège', () => {
    /*
     * Une porte descend au sol : il n'y a rien à porter sous elle. Lui donner
     * une traverse basse poserait une barre en travers du passage.
     */
    const bas = (id: string): number =>
      M.members.filter((m) => m.id.startsWith(`${id}-`) && m.position.startsWith('traverse basse'))
        .length;
    expect(bas('P1')).toBe(0); // portail, allège nulle
    expect(bas('F1')).toBe(1); // châssis, allège 2 m
  });

  it('fait monter les montants AU-DESSUS du linteau, jusqu’à un appui', () => {
    /*
     * ⚠ Un montant arrêté au linteau serait une console encastrée dans le sol :
     * il reprendrait le vent des lisses coupées sans appui en tête. Il monte
     * donc jusqu'à la première lisse continue au-dessus de l'ouverture.
     */
    const montant = M.members.find((m) => m.id === 'P1-MG');
    expect(montant).toBeDefined();
    const tete = PORTAIL.allege + PORTAIL.hauteur;
    expect(montant!.end.z).toBeGreaterThan(tete);
    const niveaux = railLevels(DEFAULT_PROJECT).filter((z) => z > tete);
    // Sous cette lisse d'appui, qu'il ne traverse pas : sa demi-largeur, plus 10 mm de jeu.
    const lisse = sectionOutline(getProfile(DEFAULT_PROJECT.secondary.rails.profile), 1).outer;
    const demi = Math.max(...lisse.map((q) => Math.abs(q.y)));
    expect(montant!.end.z).toBe(Math.floor(Math.min(...niveaux) - demi - 10));
  });

  it('pose le chevêtre dans le PLAN DES LISSES, pas sur l’axe du poteau', () => {
    // Sinon il serait en retrait d'une demi-hauteur de profil derrière les
    // lisses qu'il doit précisément recevoir.
    const lisse = M.members.find((m) => m.role === 'lisse' && m.start.y < 0);
    const montant = M.members.find((m) => m.id === 'P1-MG');
    expect(montant!.start.y).toBeCloseTo(lisse!.start.y, 6);
  });

  it('n’ajoute rien quand les ouvertures sont désactivées', () => {
    const sans = buildProject({
      ...avec([PORTAIL]),
      ouvertures: { ...avec([PORTAIL]).ouvertures, enabled: false },
    });
    expect(sans.members.filter((m) => m.role === 'chevetre')).toHaveLength(0);
    expect(sans.stats.massKg).toBeCloseTo(buildProject(DEFAULT_PROJECT).stats.massKg, 6);
  });
});

/* ================================================================== */
/* Le passage                                                          */
/* ================================================================== */

/** Points d'une façade : abscisse, altitude, pour tout ce qui borde une ouverture. */
function acierAutourDe(p: ProjectParams, o: Ouverture): { nom: string; s: number[]; z: number[]; tole: boolean }[] {
  const m = buildProject(p);
  const longPan = o.face.startsWith('long-pan');
  const abscisse = (q: Vec3): number => (longPan ? q.x : q.y);
  const barres = m.members.filter((x) => x.id.startsWith(`${o.id}-`));
  const siennes = new Set(barres.map((x) => x.id));
  return [
    ...barres.map((x) => {
      const f = memberFrame(x);
      const pts = sectionOutline(getProfile(x.profileId), 1).outer.flatMap((q) =>
        [x.start, x.end].map((bout) => add(bout, add(scale(f.ay, q.y), scale(f.az, q.z)))),
      );
      return { nom: x.position, s: pts.map(abscisse), z: pts.map((q) => q.z), tole: false };
    }),
    // Une platine de pied est noyée sous le sol : ce sont ses tiges qui dépassent.
    ...m.plates
      .filter((pl) => pl.porteur !== null && siennes.has(pl.porteur))
      .map((pl) => {
        const { u, v } = plateFrame(pl);
        const pied = pl.kind === 'platine-pied';
        const pts = pied
          ? pl.holes.flatMap((h) => [-h.d / 2, h.d / 2].map((r) => add(pl.origin, add(scale(u, h.at.y + r), v3(0, 0, 40)))))
          : pl.outline.map((q) => add(pl.origin, add(scale(u, q.y), scale(v, q.z))));
        return { nom: pl.position, s: pts.map(abscisse), z: pts.map((q) => q.z), tole: !pied };
      }),
  ];
}

/** Aire d'un contour plan prise dans le rectangle [s0, s1] × [z0, z1] (mm²). */
function aireDans(contour: readonly { s: number; z: number }[], s0: number, s1: number, z0: number, z1: number): number {
  type P = { s: number; z: number };
  const couper = (l: readonly P[], d: (q: P) => number): P[] =>
    l.flatMap((q, i) => {
      const suivant = l[(i + 1) % l.length] as P;
      const [a, b] = [d(q), d(suivant)];
      const croise = a * b < 0 ? [{ s: q.s + ((suivant.s - q.s) * a) / (a - b), z: q.z + ((suivant.z - q.z) * a) / (a - b) }] : [];
      return [...(a >= 0 ? [q] : []), ...croise];
    });
  const l = [(q: P) => q.s - s0, (q: P) => s1 - q.s, (q: P) => q.z - z0, (q: P) => z1 - q.z].reduce(couper, contour);
  return Math.abs(l.reduce((a, q, i) => a + q.s * (l[(i + 1) % l.length] as P).z - (l[(i + 1) % l.length] as P).s * q.z, 0)) / 2;
}

describe('passage laissé par une ouverture', () => {
  /*
   * ⚠ L'axe des montants se posait sur les bords demandés : un portail de 4 000 en laissait
   * 3 930 entre aciers, et les tiges d'ancrage sortaient du sol dans le passage.
   */
  for (const profile of ['UPE 160', 'IPE 160', 'SHS 100x100x5'] as const) {
    it(`${profile} : la largeur et la hauteur demandées, entre faces d’acier`, () => {
      const p: ProjectParams = { ...avec([PORTAIL, CHASSIS]), ouvertures: { ...avec([PORTAIL, CHASSIS]).ouvertures, profile } };
      for (const o of [PORTAIL, CHASSIS]) {
        const pieces = acierAutourDe(p, o);
        const dedans = pieces.filter(
          ({ s, z, tole }) =>
            (tole
              ? aireDans(s.map((x, i) => ({ s: x, z: z[i] as number })), o.position, o.position + o.largeur, o.allege, o.allege + o.hauteur)
              : Math.min(Math.max(...s) - o.position, o.position + o.largeur - Math.min(...s), Math.max(...z) - o.allege, o.allege + o.hauteur - Math.min(...z))) > 0.5,
        );
        expect(dedans.map((x) => x.nom), o.id).toEqual([]);
        // Et rien de plus : l'acier borde le vide, au jeu du linteau près.
        const montant = (cote: string) => pieces.find((x) => x.nom.startsWith(`montant ${cote}`))!;
        expect(Math.max(...montant('gauche').s)).toBeCloseTo(o.position, 6);
        expect(Math.min(...montant('droit').s)).toBeCloseTo(o.position + o.largeur, 6);
        expect(Math.min(...pieces.find((x) => x.nom.startsWith('linteau'))!.z)).toBeCloseTo(o.allege + o.hauteur, 6);
      }
    });
  }

  it('un U montre son dos au vide, sur les quatre côtés', () => {
    const p = avec([CHASSIS]);
    const m = buildProject(p);
    const u = getProfile('UPE 160');
    const dos = u.shape === 'U' ? u.cy : 0;
    const vers = (id: string) => {
      const x = m.members.find((q) => q.id === id)!;
      return { origine: x.start, versLesAiles: memberFrame(x).ay, centre: dos };
    };
    // Pignon ouest : l'abscisse court selon Y.
    expect(vers('F1-MG').versLesAiles.y).toBeCloseTo(-1, 9);
    expect(vers('F1-MD').versLesAiles.y).toBeCloseTo(1, 9);
    expect(vers('F1-LT').versLesAiles.z).toBeCloseTo(1, 9);
    expect(vers('F1-TB').versLesAiles.z).toBeCloseTo(-1, 9);
    expect(vers('F1-MG').origine.y).toBeCloseTo(CHASSIS.position - dos, 6);
  });

  it('le linteau s’engage entre les montants : 5 mm de jeu à chaque bout', () => {
    const l = buildProject(avec([PORTAIL])).members.find((x) => x.id === 'P1-LT')!;
    expect([l.start.x, l.end.x].sort((a, b) => a - b)).toEqual([PORTAIL.position + 5, PORTAIL.position + PORTAIL.largeur - 5]);
  });
});

describe('ce qui tient un chevêtre', () => {
  const G = DEFAULT_PROJECT.grid;
  const montantEtTete = (p: ProjectParams, id = 'P1') => {
    const m = buildProject(p);
    const montant = m.members.find((x) => x.id === `${id}-MG`)!;
    const tete = m.plates.find((x) => x.porteur === montant.id && x.position.startsWith('plat de tête'));
    return { m, montant, tete };
  };

  /*
   * ⚠ Au-dessus de la dernière lisse, plus rien ne passait : les montants d'un portail de 5 m
   * sous un égout de 6 m montaient à 5,99 m et s'arrêtaient en l'air.
   */
  for (const hauteur of [3000, 3500, 4500, 4700, 5000, 5400]) {
    it(`un portail de ${hauteur} mm a ses deux montants tenus en tête`, () => {
      const p = avec([{ ...PORTAIL, hauteur }]);
      expect(ouverturesValides(p)).toHaveLength(1);
      const { m, montant, tete } = montantEtTete(p);
      expect(tete, 'plat de tête').toBeDefined();
      // Le plat recouvre le montant de 60 mm : de quoi le souder.
      const basDuPlat = tete!.origin.z + Math.min(...tete!.outline.map((q) => q.z));
      expect(montant.end.z - basDuPlat).toBeGreaterThan(58);
      // Il est boulonné à une lisse qui passe d'un poteau à l'autre au-dessus de lui.
      const lisse = m.members.find((x) => x.role === 'lisse' && x.holes.some((h) => h.from === tete!.id))!;
      expect(lisse.start.z).toBeGreaterThan(montant.end.z);
      expect([lisse.start.x, lisse.end.x]).toEqual([G.baySpacing, 2 * G.baySpacing]);
    });
  }

  it('sans lisse au-dessus, il en reçoit une : une seule, dans sa travée', () => {
    const sans = buildProject(avec([]));
    const { m } = montantEtTete(avec([{ ...PORTAIL, hauteur: 5000 }]));
    const lisses = (x: typeof m) => x.members.filter((q) => q.role === 'lisse' && q.start.y < 0 && q.start.z > 5100);
    expect(lisses(sans)).toHaveLength(0);
    expect(lisses(m)).toHaveLength(1);
    expect(lisses(m)[0]?.position).toContain('lisse de tête');
  });

  it('la lisse qui les tient est du profil du chevêtre, les autres restent des lisses', () => {
    // Elle porte les deux montants en plus de son bardage : la renforcer ne doit pas
    // obliger à changer toutes les lisses du bâtiment.
    const p: ProjectParams = { ...avec([PORTAIL]), ouvertures: { ...avec([PORTAIL]).ouvertures, profile: 'HEB 160', grade: 'S355' } };
    const m = buildProject(p);
    const lisses = m.members.filter((x) => x.role === 'lisse');
    const tenues = lisses.filter((x) => x.profileId === 'HEB 160');
    expect(tenues).toHaveLength(1);
    const [lisse] = tenues as [Member];
    expect(lisse.position).toMatch(/^lisse de tête d’ouverture — long pan gauche, travée 2/);
    expect(lisse.grade).toBe('S355');
    expect(lisse.holes.filter((h) => h.from.endsWith('-ALT'))).toHaveLength(4);
    // Boulonnée aux deux poteaux, sa semelle extérieure dans le plan du bardage.
    expect(new Set(lisse.holes.filter((h) => h.from.endsWith('-PG')).map((h) => h.from))).toEqual(new Set(['1-PG', '2-PG']));
    const dehors = (x: Member) => Math.min(...sectionOutline(getProfile(x.profileId), 1).outer.map((q) => x.start.y + memberFrame(x).ay.y * q.y + memberFrame(x).az.y * q.z));
    expect(dehors(lisse)).toBeCloseTo(dehors(lisses.find((x) => x.id === 'LI-02-3')!), 6);
    // Un tube n'a pas d'aile où passer ses boulons : la lisse reste une lisse.
    const tube = buildProject({ ...p, ouvertures: { ...p.ouvertures, profile: 'SHS 160x160x8' } });
    expect(tube.members.filter((x) => x.role === 'lisse').every((x) => x.profileId === 'UPE 160')).toBe(true);
  });

  it('ne manque pas non plus sur un bâtiment sans lisses', () => {
    const base = avec([PORTAIL]);
    const { tete } = montantEtTete({ ...base, secondary: { ...base.secondary, rails: { ...base.secondary.rails, enabled: false } } });
    expect(tete).toBeDefined();
  });

  it('et le profil de chevêtre y est contrôlé comme ailleurs', () => {
    const sansLisses = (profile: string): ProjectParams => {
      const base = avec([PORTAIL]);
      return { ...base, ouvertures: { ...base.ouvertures, profile }, secondary: { ...base.secondary, rails: { ...base.secondary.rails, enabled: false } } };
    };
    // Rien ne lui impose alors la hauteur de lisses qui n'existent pas…
    expect(validateProject(sansLisses('UPE 200')).filter((x) => x.path === 'ouvertures.profile')).toEqual([]);
    // … mais un tube n'a toujours pas d'aile où boulonner la lisse de tête.
    expect(validateProject(sansLisses('SHS 160x160x8')).find((x) => x.path === 'ouvertures.profile')?.message).toMatch(/sans aile/);
  });

  it('ni sur un pignon qui n’en a pas, quand les long pans en ont', () => {
    const base = avec([{ ...CHASSIS, position: 6500 }]);
    const { tete } = montantEtTete({ ...base, secondary: { ...base.secondary, rails: { ...base.secondary.rails, onGables: false } } }, 'F1');
    expect(tete).toBeDefined();
  });

  it('refuse l’ouverture qui ne laisse pas la place de les tenir', () => {
    const p = avec([{ ...PORTAIL, hauteur: 5800 }]);
    expect(ouverturesValides(p)).toHaveLength(0);
    expect(ouverturesRefusees(p)[0]?.raison).toMatch(/tenir ses montants en tête.*réduire la hauteur de \d+ mm/);
  });

  it('une lisse qui toucherait le linteau ou la traverse basse leur laisse la place', () => {
    // Linteaux et allèges autour de la troisième lisse, à tous les écarts.
    const z = troisiemeLisse();
    for (let ecart = -160; ecart <= 160; ecart += 10) {
      for (const o of [
        { ...PORTAIL, hauteur: z + ecart },
        { ...PORTAIL, hauteur: 1000, allege: z + ecart, type: 'chassis' as const },
      ]) {
        const m = buildProject(avec([o]));
        const etendue = (x: Member): { s0: number; s1: number; z0: number; z1: number } => {
          const f = memberFrame(x);
          const z = sectionOutline(getProfile(x.profileId), 1).outer.map((q) => x.start.z + f.ay.z * q.y);
          return { s0: Math.min(x.start.x, x.end.x), s1: Math.max(x.start.x, x.end.x), z0: Math.min(...z), z1: Math.max(...z) };
        };
        const horizontales = m.members.filter((x) => (x.role === 'lisse' || x.role === 'chevetre') && x.start.y < 0 && Math.abs(x.start.z - x.end.z) < 1);
        for (const [i, a] of horizontales.entries()) {
          for (const b of horizontales.slice(i + 1)) {
            const [ea, eb] = [etendue(a), etendue(b)];
            const enS = Math.min(ea.s1, eb.s1) - Math.max(ea.s0, eb.s0);
            const enZ = Math.min(ea.z1, eb.z1) - Math.max(ea.z0, eb.z0);
            expect(enS > 1 && enZ > 0.01, `${o.hauteur}/${o.allege} : ${a.position} dans ${b.position}`).toBe(false);
          }
        }
      }
    }
  });

  it('sur la semelle d’un montant, deux plats ne se recouvrent pas', () => {
    const z = troisiemeLisse();
    for (let ecart = -100; ecart <= 100; ecart += 20) {
      const m = buildProject(avec([{ ...PORTAIL, hauteur: z + ecart }]));
      for (const id of ['P1-MG', 'P1-MD']) {
        const plats = m.plates
          .filter((x) => x.porteur === id && x.kind === 'attache-lisse')
          .map((x) => x.outline.map((q) => x.origin.z + q.z))
          .map((z) => [Math.min(...z), Math.max(...z)] as const)
          .sort((a, b) => a[0] - b[0]);
        for (const [i, x] of plats.entries()) {
          const suivant = plats[i + 1];
          if (suivant) expect(suivant[0] - x[1], `${id}, portail de ${z + ecart}`).toBeGreaterThanOrEqual(4.9);
        }
      }
    }
  });
});

/* ================================================================== */
/* Ce que le logiciel refuse                                           */
/* ================================================================== */

describe('ouvertures refusées', () => {
  it('refuse et NOMME une ouverture qui déborde de la façade', () => {
    /*
     * ⚠ Refusée, jamais rabotée en silence. Ramener discrètement un portail de
     * 6 m dans une travée de 5 m donnerait un plan qui ne correspond ni à ce
     * qui a été demandé ni à ce qui sera construit.
     */
    const p = avec([{ ...PORTAIL, position: 28_000, largeur: 4000 }]);
    expect(ouverturesValides(p)).toHaveLength(0);
    const refus = ouverturesRefusees(p);
    expect(refus).toHaveLength(1);
    expect(refus[0]?.raison).toMatch(/déborde de la façade/);
  });

  it('refuse une ouverture dont la tête dépasse l’égout', () => {
    const p = avec([{ ...PORTAIL, hauteur: 8000 }]);
    expect(ouverturesRefusees(p)[0]?.raison).toMatch(/dépasse l’égout/);
  });

  it('dit de combien réduire celle qui n’a pas la place de tenir ses montants, et tient parole', () => {
    for (const o of [
      { ...PORTAIL, hauteur: 5990 },
      { ...CHASSIS, allege: 0, type: 'porte' as const, hauteur: 6300 },
    ]) {
      const raison = ouverturesRefusees(avec([o]))[0]?.raison ?? '';
      expect(raison).toMatch(/réduire la hauteur de \d+ mm/);
      const de = Number(/(\d+) mm/.exec(raison)?.[1]);
      expect(ouverturesValides(avec([{ ...o, hauteur: o.hauteur - de }])), raison).toHaveLength(1);
      expect(ouverturesValides(avec([{ ...o, hauteur: o.hauteur - de + 10 }])), raison).toHaveLength(0);
    }
  });

  it('refuse la seconde de deux ouvertures qui se chevauchent', () => {
    const p = avec([PORTAIL, { ...PORTAIL, id: 'P2', position: 8000, largeur: 2000 }]);
    expect(ouverturesValides(p).map((o) => o.id)).toEqual(['P1']);
    expect(ouverturesRefusees(p)[0]?.raison).toMatch(/chevauche l’ouverture P1/);
  });

  it('refuse deux ouvertures accolées : leurs montants seraient au même endroit', () => {
    const p = avec([
      { ...PORTAIL, largeur: 2000 },
      { ...PORTAIL, id: 'P2', position: 9000, largeur: 2000 },
    ]);
    expect(ouverturesValides(p).map((o) => o.id)).toEqual(['P1']);
    expect(ouverturesRefusees(p)[0]?.raison).toMatch(/trop proche de l’ouverture P1/);
  });

  it('accepte deux ouvertures d’une travée séparées par la place de leurs attaches', () => {
    const p = avec([
      { ...PORTAIL, largeur: 1500 },
      { ...PORTAIL, id: 'P2', position: 9300, largeur: 1500 },
    ]);
    expect(ouverturesValides(p)).toHaveLength(2);
  });

  it('refuse une ouverture devant un poteau', () => {
    const p = avec([{ ...PORTAIL, position: 10_000 }]);
    expect(ouverturesValides(p)).toHaveLength(0);
    expect(ouverturesRefusees(p)[0]?.raison).toMatch(/rencontre le poteau de la file 3/);
  });

  it('accepte deux ouvertures superposées sur des faces différentes', () => {
    const p = avec([PORTAIL, { ...PORTAIL, id: 'P2', face: 'long-pan-droit' }]);
    expect(ouverturesValides(p)).toHaveLength(2);
  });
});

/* ================================================================== */
/* Plus haut que l'égout                                               */
/* ================================================================== */

describe('ouvertures plus hautes que l’égout', () => {
  /*
   * ⚠ Toutes s'arrêtaient à l'égout. Sur le long pan haut d'un bâtiment à une pente — celui par où
   * entrent les engins —, et sous un pignon pentu, le mur monte plus haut, et ses lisses avec lui.
   */
  const auvent = (o: Partial<Ouverture>): ProjectParams => ({
    ...getTemplate('auvent-monopente')!.build(),
    ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items: [{ ...PORTAIL, face: 'long-pan-droit', ...o }] },
  });
  /** 40 % de pente : le toit est à 8 m au droit du potelet des 5 m, à 10 m au faîtage. */
  const pentu = (o: Partial<Ouverture>): ProjectParams => {
    const p = avec([{ ...CHASSIS, allege: 0, type: 'porte', largeur: 3000, ...o }]);
    return { ...p, grid: { ...p.grid, slope: 40, slopeRight: 40 } };
  };
  const cas = [
    ['long pan haut d’un auvent, 4 m à l’égout et 4,96 m en face', auvent({ hauteur: 4600 })],
    ['pignon pentu, 6 m à l’égout', pentu({ hauteur: 7000 })],
  ] as const;

  for (const [nom, p] of cas) {
    it(`${nom} : l’ouverture passe, bordée et tenue en tête`, () => {
      expect(ouverturesRefusees(p)).toEqual([]);
      const [o] = ouverturesValides(p) as [Ouverture];
      expect(o.hauteur).toBeGreaterThan(p.grid.eaveHeight);
      const m = buildProject(p);
      const montants = ['P1', 'F1'].flatMap((id) => [`${id}-MG`, `${id}-MD`]).flatMap((id) => m.members.filter((x) => x.id === id));
      expect(montants).toHaveLength(2);
      const tete = m.members.filter((x) => x.role === 'lisse' && x.holes.some((h) => h.from.endsWith('-ALT')));
      expect(tete).toHaveLength(1);
      const lisse = tete[0] as Member;
      expect(lisse.start.z).toBeGreaterThan(o.hauteur);
      // Sous le toit de ses deux appuis, dans lequel elle ne peut pas entrer.
      for (const bout of [lisse.start, lisse.end]) expect(bout.z + 80).toBeLessThan(roofZ(p.grid, bout.y));
      for (const x of montants) {
        expect(x.end.z).toBeGreaterThan(o.hauteur);
        expect(x.end.z).toBeLessThan(lisse.start.z);
      }
    });

    it(`${nom} : la tôle est percée à la cote demandée`, () => {
      const [o] = ouverturesValides(p) as [Ouverture];
      const nu = { ...p, enveloppe: { ...p.enveloppe, bardage: { ...p.enveloppe.bardage, longPanDroit: true, pignonOuest: true } } };
      const pan = buildEnveloppe({ ...nu, secondary: { ...nu.secondary, rails: { ...nu.secondary.rails, onGables: true } } }).find((x) => x.id === o.face)!;
      expect(pan.surfaceBrute - pan.surfaceNette).toBeCloseTo((o.largeur * (o.hauteur - piedDuBardage(p))) / 1e6, 6);
      expect(Math.max(...pan.contour.map((q) => q.z))).toBeGreaterThan(o.hauteur);
    });
  }

  it('au-delà du toit, elle est refusée, avec l’altitude du toit à cet endroit', () => {
    expect(ouverturesRefusees(auvent({ hauteur: 5000 }))[0]?.raison).toBe('dépasse le toit : tête à 5,00 m pour un toit à 4,96 m à cet endroit');
    // Un pignon se lit au plus bas des deux bords : ici celui de gauche.
    expect(ouverturesRefusees(pentu({ hauteur: 8500 }))[0]?.raison).toBe('dépasse le toit : tête à 8,50 m pour un toit à 8,40 m à cet endroit');
    // Le long pan bas de l'auvent, lui, s'arrête bien à l'égout.
    expect(ouverturesRefusees(auvent({ face: 'long-pan-gauche', hauteur: 4600 }))[0]?.raison).toMatch(/dépasse l’égout/);
  });
});
