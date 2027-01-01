import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { LIBELLES } from '../../comparaison/parametres';
import { DEFAULT_PROJECT } from '../defaults';
import { systemesPour } from '../enveloppe';
import type { ProjectParams } from '../project';
import { sansObjet } from '../sansObjet';
import { getTemplate } from '../templates';
import { validateProject } from '../validate';

/*
 * UN RÉGLAGE MONTRÉ AGIT, UN RÉGLAGE SANS OBJET NE FAIT RIEN.
 *
 * ⚠ « Entraxe des potelets » se tapait sans que rien ne bouge : ils se répartissaient en
 * nombre, et ce nombre ne se réglait nulle part. Une ferme montrait les platines, les
 * raidisseurs et les jarrets d'une traverse qu'elle n'a pas. On essaie donc chaque réglage de
 * l'ouvrage, un par un, sur un bâtiment de chaque famille, et on compare ce qui en sort.
 */

const D = DEFAULT_PROJECT;

/** Peu de travées, pour essayer vite ; un portail dans la dernière. */
const petit = (p: ProjectParams, nBays: number): ProjectParams => ({ ...p, grid: { ...p.grid, nBays } });
const perce = (p: ProjectParams): ProjectParams => ({
  ...p,
  ouvertures: {
    ...p.ouvertures,
    enabled: true,
    items: [
      { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: (p.grid.nBays - 1) * p.grid.baySpacing + 1000, largeur: 4000, hauteur: 3000, allege: 0 },
    ],
  },
});

/** Ce qui se cache derrière un choix est réglé d'avance, et autrement : basculer le choix doit se voir. */
const contraste = (p: ProjectParams, count: number): ProjectParams => ({
  ...p,
  grid: { ...p.grid, slopeRight: p.grid.slope + 4 },
  secondary: {
    purlins: { ...p.secondary.purlins, count: 4 },
    rails: { ...p.secondary.rails, count: 2 },
    gablePosts: { ...p.secondary.gablePosts, spacing: 4000, count },
  },
});
const courant: ProjectParams = contraste({ ...D, frame: { ...D.frame, gableColumnProfile: 'IPE 400', gableRafterProfile: 'IPE 330' } }, 3);

/** Tout ce que les réglages par défaut laissent de côté, en un seul bâtiment. */
const autrement: ProjectParams = {
  ...courant,
  grid: { ...courant.grid, asymmetric: true },
  site: { ...D.site, mode: 'eurocode' },
  frame: {
    ...courant.frame,
    baseFixity: 'encastre',
    distinctGableFrame: true,
    ridgeHaunch: { ...D.frame.ridgeHaunch, enabled: true },
  },
  secondary: {
    purlins: { ...courant.secondary.purlins, profile: 'Z 200x2.0', mode: 'nombre' },
    rails: { ...courant.secondary.rails, profile: 'C 200x2.0', mode: 'nombre' },
    gablePosts: { ...courant.secondary.gablePosts, mode: 'entraxe' },
  },
  // Cinq rangées au genou : sans son jarret, un IPE 330 n'en loge pas six sous le plat qui ferme le poteau.
  connections: { ...D.connections, rafterToColumn: { ...D.connections.rafterToColumn, rows: 5 }, splice: { ...D.connections.splice, enabled: true } },
};

const auvent = getTemplate('auvent-monopente')!.build();
// Poteaux de pignon d'un autre profil, de la même hauteur de section ; pied assez large pour six tiges.
const gabaritDeFerme = getTemplate('ferme-treillis')!.build();
const ferme: ProjectParams = {
  ...gabaritDeFerme,
  frame: { ...gabaritDeFerme.frame, columnProfile: 'HEB 300', gableColumnProfile: 'IPE 300' },
  connections: { ...gabaritDeFerme.connections, columnBase: { ...gabaritDeFerme.connections.columnBase, width: 450 } },
};

const BATIMENTS: Readonly<Record<string, ProjectParams>> = {
  'portique à deux versants': perce(petit(courant, 2)),
  'portique dissymétrique, tout réglé autrement': petit(autrement, 2),
  'portique à un versant': perce(petit(contraste({ ...auvent, frame: { ...auvent.frame, gableColumnProfile: 'IPE 270', gableRafterProfile: 'IPE 270' } }, 1), 1)),
  'ferme Warren': perce(petit(contraste(ferme, 3), 1)),
  'ferme Pratt retroussée, à un versant': petit(
    contraste({ ...ferme, grid: { ...ferme.grid, roofType: 'monopente', slope: 5 }, truss: { ...ferme.truss, type: 'pratt', straightTie: false, nPanels: 8 } }, 3),
    1,
  ),
};

/** Deux réglages qui ne se changent pas seuls. */
const A_DEUX = new Set([
  // Une toiture à la fois : traverse ou ferme.
  'frame.enabled',
  'truss.enabled',
  // Quatre files de boulons demandent un poteau plus large.
  'connections.rafterToColumn.cols',
  // Même hauteur de section que les poteaux courants.
  'frame.columnProfile',
  'frame.gableColumnProfile',
]);

const MOTS: Readonly<Record<string, readonly string[]>> = {
  'grid.roofType': ['bipente', 'monopente'],
  'grid.slopeUnit': ['pourcent', 'degres'],
  'frame.baseFixity': ['articule', 'encastre'],
  'truss.type': ['pratt', 'howe', 'warren'],
  'site.mode': ['manuel', 'eurocode'],
  'site.zoneNeige': ['A1', 'D', 'E'],
  'site.zoneVent': ['1', '4'],
  'site.terrain': ['0', 'IV'],
  'enveloppe.couverture.systeme': systemesPour('couverture').map((s) => s.id),
  'enveloppe.bardage.systeme': systemesPour('bardage').map((s) => s.id),
  'connections.columnBase.concrete': ['C20/25', 'C40/50'],
};

/** Des valeurs assez écartées pour que l'effet, s'il existe, se voie. */
function autresValeurs(chemin: string, v: unknown): unknown[] {
  if (typeof v === 'boolean') return [!v];
  if (chemin.endsWith('.eaveOverhang')) return [0, 1500];
  if (chemin.endsWith('sagBars.diameter')) return [12, 20];
  if (/olt\.d$/.test(chemin)) return [12, 14, 20, 22, 24];
  if (chemin.endsWith('anchorDiameter')) return [16, 20, 27];
  if (chemin.endsWith('anchorCount')) return [2, 4, 6, 8];
  if (chemin.endsWith('.mode') && chemin.startsWith('secondary.')) return [v === 'nombre' ? 'entraxe' : 'nombre'];
  if (typeof v === 'number') return v < 20 && Number.isInteger(v) ? [v + 1, v + 2, v - 1] : [v * 1.3, v * 0.7, v * 1.1];
  if (chemin.endsWith('.bays')) return [[1]];
  if (chemin.endsWith('.shape')) return ['diagonale', 'k'];
  if (chemin.endsWith('soudureSemelles')) return ['pleine-penetration'];
  if (chemin.endsWith('.teinte')) return ['RAL 9010'];
  if (/grade$/.test(chemin)) return ['S355', 'S275'];
  if (/(cls|anchorClass)$/.test(chemin)) return ['4.6', '5.6', '8.8', '10.9'];
  if (/rofile$/.test(chemin)) return ['IPE 300', 'UPN 160', 'IPE 180', 'HEA 200', 'L 80x80x8', 'CHS 76.1x4'];
  return [...(MOTS[chemin] ?? [])];
}

function lire(p: ProjectParams, chemin: string): unknown {
  return chemin.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], p);
}
function poser(p: ProjectParams, chemin: string, v: unknown): ProjectParams {
  const copie = structuredClone(p) as unknown as Record<string, unknown>;
  const cles = chemin.split('.');
  let o = copie;
  for (const k of cles.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[cles[cles.length - 1] as string] = v;
  return copie as unknown as ProjectParams;
}

/** Ce que le bâtiment donne, du plus vite calculé au plus lent. */
function* sorties(p: ProjectParams): Generator<string> {
  const m = buildProject(p);
  yield JSON.stringify([m.members, m.haunches, m.plates, m.welds]);
  yield JSON.stringify(buildBom(p, m));
  yield JSON.stringify({ ...runChecks(p, m), ms: 0 });
}

describe('réglages sans objet', () => {
  for (const [nom, p] of Object.entries(BATIMENTS)) {
    it(`${nom} : ce qui se montre agit, ce qui se cache ne fait rien`, () => {
      const erreurs = (q: ProjectParams): boolean => validateProject(q).some((i) => i.level === 'erreur');
      expect(erreurs(p)).toBe(false);
      const reference = [...sorties(p)];
      const agit = (q: ProjectParams): boolean => {
        let k = 0;
        for (const s of sorties(q)) if (s !== reference[k++]) return true;
        return false;
      };

      const chemins = Object.keys(LIBELLES).filter(
        (c) =>
          !A_DEUX.has(c) &&
          // Le traitement et les listes ne se jugent pas sur la géométrie ; ce que la main a retouché n'est pas un réglage.
          !/^(finition\.|freeMembers|ouvertures\.items|retouches3d)/.test(c) &&
          // Une seule travée : la palée n'a pas d'autre place.
          !(p.grid.nBays === 1 && c.endsWith('.bays')),
      );
      const essais = (q: ProjectParams, c: string): ProjectParams[] =>
        autresValeurs(c, lire(q, c))
          .filter((v) => JSON.stringify(v) !== JSON.stringify(lire(q, c)))
          .map((v) => poser(q, c, v))
          .filter((r) => !erreurs(r));

      const montres = chemins.filter((c) => !sansObjet(c, p));
      const muets = montres.filter((c) => !essais(p, c).some(agit));
      // Les réglages cachés, tous changés à la fois : si rien ne bouge, aucun n'agissait.
      const cachesDuProjet = chemins.filter((c) => sansObjet(c, p));
      const tousChanges = cachesDuProjet.reduce((q, c) => essais(q, c)[0] ?? q, p);
      const caches = agit(tousChanges) ? cachesDuProjet.filter((c) => essais(p, c).slice(0, 1).some(agit)) : [];
      expect({ muets, caches }).toEqual({ muets: [], caches: [] });
    });

    it(`${nom} : une valeur absurde dans un réglage caché ne bloque rien`, () => {
      // ⚠ La fiche ne le montrant pas, l'erreur désignait un champ qu'on ne trouvait nulle part.
      const cachesDuProjet = Object.keys(LIBELLES).filter((c) => sansObjet(c, p));
      const absurdes = (v: unknown): unknown[] => (typeof v === 'number' ? [-1, 0, 1e7] : typeof v === 'string' ? ['ABSENT'] : []);
      const bloquants = cachesDuProjet.flatMap((c) =>
        absurdes(lire(p, c)).flatMap((v) =>
          validateProject(poser(p, c, v))
            .filter((i) => i.level === 'erreur')
            .map((i) => `${c} = ${String(v)} : ${i.path}, ${i.message}`),
        ),
      );
      expect(bloquants).toEqual([]);
      const toutFaux = cachesDuProjet.reduce((q, c) => absurdes(lire(p, c)).slice(-1).reduce<ProjectParams>((r, v) => poser(r, c, v), q), p);
      expect(() => runChecks(toutFaux, buildProject(toutFaux))).not.toThrow();
    });

    it(`${nom} : une valeur absurde se refuse à l'endroit où elle est tapée`, () => {
      // ⚠ Un gousset de 0 mm, un γQ négatif et un scellement de −500 s'appliquaient sans un mot.
      const acceptes = Object.keys(LIBELLES)
        .filter((c) => (typeof lire(p, c) === 'number' || c.endsWith('rofile')) && !sansObjet(c, p))
        .flatMap((c) =>
          (c.endsWith('rofile') ? ['ABSENT'] : [-1e7, 1e7, NaN])
            .filter((v) => !validateProject(poser(p, c, v)).some((i) => i.level === 'erreur' && i.path === c))
            .map((v) => `${c} = ${v}`),
        );
      expect(acceptes).toEqual([]);
    });
  }
});
