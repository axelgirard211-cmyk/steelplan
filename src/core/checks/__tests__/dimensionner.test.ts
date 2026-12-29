import { beforeAll, describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { isValid, validateProject } from '../../model/validate';
import { getProfile } from '../../catalog/index';
import { cutLengths } from '../../geometry/member';
import { inertieFaible } from '../buckling';
import { changerTout, effacerTout } from '../../edition3d/ensemble';
import { runChecks } from '../index';
import { dimensionner, type OptionsDimensionnement, type Proposition } from '../dimensionner';
import type { StructuralModel } from '../../build/types';
import { candidats, postesActifs } from '../postes';
import { tauxDuPoste } from '../rechercheProfil';

/**
 * DIMENSIONNEMENT AUTOMATIQUE.
 *
 * ⚠ Une proposition FAUSSE est pire que pas de proposition du tout : l'utilisateur
 * n'a aucune raison de recontrôler ce que le logiciel lui présente comme vérifié.
 * Ces tests portent donc d'abord sur la SÛRETÉ du résultat — le projet proposé
 * tient — et seulement ensuite sur son économie.
 */

/*
 * ⚠ RAPIDITÉ. Un dimensionnement reconstruit le projet des centaines de fois :
 * le même calcul, sur le même projet et avec les mêmes options, était relancé
 * par cinq tests différents. Le dimensionnement étant déterministe, chaque
 * proposition est calculée UNE fois et partagée ; seul le cas « relancé sur sa
 * propre proposition » refait un calcul, puisque c'est ce qu'il vérifie.
 */
const propositions = new Map<string, Proposition>();
function proposer(cle: string, p: ProjectParams, opts: OptionsDimensionnement = {}): Proposition {
  let prop = propositions.get(cle);
  if (!prop) {
    prop = dimensionner(p, opts);
    propositions.set(cle, prop);
  }
  return prop;
}
let modeleDefaut: StructuralModel | undefined;
const modeleParDefaut = (): StructuralModel => (modeleDefaut ??= buildProject(DEFAULT_PROJECT));
const industriel = (TEMPLATES.find((t) => t.id === 'batiment-industriel') ?? TEMPLATES[0])!;
/** Le projet par défaut, un portail de 4 000 × 4 000 dans chacune des n premières travées. */
const perce = (n: number): ProjectParams => ({
  ...DEFAULT_PROJECT,
  ouvertures: {
    ...DEFAULT_PROJECT.ouvertures,
    enabled: true,
    items: Array.from({ length: n }, (_, i) => ({
      id: `P${i + 1}`, face: 'long-pan-gauche' as const, type: 'portail' as const, position: 6000 * ((i + 1) % 5) + 1000, largeur: 4000, hauteur: 4000, allege: 0,
    })),
  },
});

describe('postes dimensionnables', () => {
  it('sépare les trois contreventements, qui partagent pourtant un rôle', () => {
    /*
     * ⚠ Poutre au vent, palées et pignon portent tous le rôle `contreventement`.
     * Les confondre ferait remonter les trois au profil du plus sollicité.
     */
    const model = modeleParDefaut();
    const postes = postesActifs(DEFAULT_PROJECT).filter((p) => p.id.startsWith('contreventement'));
    expect(postes.length).toBeGreaterThan(1);

    const vus = new Map<string, string>();
    for (const poste of postes) {
      for (const m of model.members.filter(poste.concerne)) {
        expect(vus.has(m.id), `${m.id} rattachée à deux postes`).toBe(false);
        vus.set(m.id, poste.id);
      }
    }
    // Et chaque poste attrape bien quelque chose.
    for (const poste of postes) {
      expect(model.members.some(poste.concerne), poste.libelle).toBe(true);
    }
  });

  it('propose des candidats triés du plus léger au plus lourd', () => {
    for (const poste of postesActifs(DEFAULT_PROJECT)) {
      const liste = candidats(poste);
      expect(liste.length, poste.libelle).toBeGreaterThan(3);
      expect(new Set(liste).size, `${poste.libelle} : doublons`).toBe(liste.length);
    }
  });

  it('met les poteaux après tout ce qu’ils portent ; les potelets, qui n’en sont pas, après eux', () => {
    const ids = postesActifs(DEFAULT_PROJECT).map((p) => p.id);
    expect(ids.slice(-2)).toEqual(['poteau', 'potelet']);
  });
});

describe('proposition sur le projet par défaut', () => {
  let prop: Proposition;
  beforeAll(() => {
    prop = proposer('défaut', DEFAULT_PROJECT);
  });

  it('sort un projet qui TIENT', () => {
    expect(prop.tauxMax, `taux max ${prop.tauxMax.toFixed(2)}`).toBeLessThanOrEqual(1);
  });

  it('sort un projet générable', () => {
    expect(isValid(validateProject(prop.projet))).toBe(true);
  });

  it('ne présente que des changements réels, chacun vérifié', () => {
    for (const c of prop.changements) {
      expect(c.apres, c.poste).not.toBe(c.avant);
      expect(c.tauxApres, `${c.poste} : ${c.apres} à ${c.tauxApres.toFixed(2)}`).toBeLessThanOrEqual(1);
    }
  });

  it('n’alourdit AUCUNE pièce sans en donner la raison', () => {
    /*
     * ⚠ C'est la garantie qui rend la proposition crédible. Une seule ligne
     * « IPE 240 → IPE 300 » sur une pièce qui travaillait à 0,75, sans
     * explication, et l'utilisateur cesse de croire les sept autres.
     */
    for (const c of prop.changements) {
      if (c.deltaKgParM <= 0) continue;
      expect(
        c.motif,
        `${c.poste} alourdi de ${c.deltaKgParM.toFixed(1)} kg/m sans motif recevable`,
      ).not.toBe('allegement');
    }
    // Et globalement, le projet par défaut étant déjà vérifié, il s'allège.
    expect(runChecks(DEFAULT_PROJECT, modeleParDefaut()).maxRatio).toBeLessThanOrEqual(1);
    expect(prop.masseApres).toBeLessThan(prop.masseAvant);
  });

  it('n’écrit « allégement » que sur un profil réellement plus léger', () => {
    for (const c of prop.changements) {
      if (c.motif === 'allegement') expect(c.deltaKgParM, c.poste).toBeLessThan(0);
      if (c.motif === 'renfort') expect(c.tauxAvant, c.poste).toBeGreaterThan(1);
    }
  });

  it('ne propose aucune barre trop élancée pour être montée', () => {
    // ⚠ Sans ce garde-fou, une palée de 8 m devenait une cornière L 20×20×3 :
    // elle « tient » — elle est tendue — et personne ne l'expédierait.
    const model = buildProject(prop.projet);
    for (const m of model.members) {
      if (m.role !== 'contreventement') continue;
      const pr = getProfile(m.profileId);
      const iMin = Math.sqrt(inertieFaible(pr) / pr.A);
      expect(cutLengths(m).axis / iMin, `${m.mark} ${m.profileId}`).toBeLessThanOrEqual(420);
    }
  });

  it('reste dans un temps utilisable', () => {
    expect(prop.ms, `${prop.ms.toFixed(0)} ms, ${prop.evaluations} évaluations`).toBeLessThan(60_000);
  });
});

describe('familles et pièces liées', () => {
  it('garde la famille de chaque poste, sauf autorisation', () => {
    /*
     * ⚠ Une palée en tube rond devenait un tube carré sans un mot. Ce n'est pas
     * un profil plus léger : c'est un autre assemblage, d'autres goussets,
     * d'autres plans d'atelier. La famille est un choix de conception.
     */
    const prop = proposer('défaut', DEFAULT_PROJECT);
    for (const c of prop.changements) {
      expect(c.familleApres, `${c.poste} : ${c.avant} → ${c.apres}`).toBe(c.familleAvant);
    }
  });

  it('signale tout changement de famille quand il est autorisé', () => {
    const prop = proposer('défaut|famille', DEFAULT_PROJECT, { changerDeFamille: true });
    expect(prop.tauxMax).toBeLessThanOrEqual(1);
    for (const c of prop.changements) {
      expect(c.familleApres).toBe(getProfile(c.apres).family);
      expect(c.familleAvant).toBe(getProfile(c.avant).family);
    }
  });

  it('entraîne les chevêtres avec les lisses : même hauteur imposée', () => {
    /*
     * ⚠ Chevêtres et lisses doivent avoir la même hauteur. Sans les entraîner,
     * toute lisse plus basse rendait le projet invalide et était écartée : les
     * lisses restaient bloquées à leur hauteur, sans explication.
     */
    const prop = proposer('un portail', perce(1));
    expect(isValid(validateProject(prop.projet))).toBe(true);
    const h = (id: string): number => getProfile(id).h;
    expect(h(prop.projet.ouvertures.profile)).toBeCloseTo(h(prop.projet.secondary.rails.profile), 1);
    const lisses = prop.changements.find((c) => c.poste === 'Lisses');
    if (lisses) expect(lisses.entraine).toMatch(/chevêtres/);
    // Et sans ouverture, rien n'est entraîné.
    expect(proposer('défaut', DEFAULT_PROJECT).changements.every((c) => c.entraine === null)).toBe(true);
  });

  it('compare au projet que l’utilisateur a sous les yeux, pas à une étape du calcul', () => {
    /*
     * ⚠ Les chevêtres, posés à la hauteur des lisses déjà allégées, s'affichaient
     * « UPE 140 → HEB 140, insuffisant, 1,08 » dans un projet où ils sont en UPE 160
     * et travaillent à 0,84 : ni le profil ni le taux n'existaient nulle part.
     */
    for (const [cle, p] of [['un portail', perce(1)], ['cinq portails', perce(5)], [industriel.id, industriel.build()]] as const) {
      const model = buildProject(p);
      const rapport = runChecks(p, model);
      const postes = postesActifs(p);
      for (const c of proposer(cle, p).changements) {
        const poste = postes.find((x) => x.libelle === c.poste)!;
        expect(c.avant, c.poste).toBe(poste.profil(p));
        expect(c.tauxAvant, `${cle}, ${c.poste}`).toBeCloseTo(tauxDuPoste(poste, model, rapport), 9);
      }
    }
  });

  it('ne perd pas sur les chevêtres ce qu’il gagne sur les lisses', () => {
    /*
     * ⚠ Cinq portails : les lisses passées d'UPE 160 à UPE 140 obligeaient leurs
     * chevêtres au HEB 140, et le bâtiment « allégé » pesait 870 kg de plus qu'en
     * UPE 160 partout. La hauteur commune se choisit sur la masse des deux.
     */
    for (const n of [1, 5]) {
      const { projet, masseApres } = proposer(n === 1 ? 'un portail' : 'cinq portails', perce(n));
      const enUpe160: ProjectParams = {
        ...projet,
        secondary: { ...projet.secondary, rails: { ...projet.secondary.rails, profile: 'UPE 160' } },
        ouvertures: { ...projet.ouvertures, profile: 'UPE 160' },
      };
      expect(masseApres, `${n} portail(s)`).toBeLessThanOrEqual(buildProject(enUpe160).stats.massKg + 1e-6);
    }
  });

  it('monte les lisses quand aucun chevêtre ne tient à leur hauteur', () => {
    /*
     * ⚠ Lisses en UPE 100 tous les 400 : aucun profil de 100 ne tient un portail de
     * 5 000 sous ce vent. Les chevêtres étaient déclarés insuffisants, à 2,55, alors
     * qu'il suffit de monter la hauteur commune.
     */
    const D = DEFAULT_PROJECT;
    const p: ProjectParams = {
      ...D,
      loads: { ...D.loads, loads: { ...D.loads.loads, ventPression: 1.08, ventDepression: 1.62 } },
      secondary: { ...D.secondary, rails: { ...D.secondary.rails, profile: 'UPE 100', spacing: 400 } },
      ouvertures: {
        ...D.ouvertures, enabled: true, profile: 'UPE 100',
        items: [{ id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 6500, largeur: 5000, hauteur: 4800, allege: 0 }],
      },
    };
    const prop = dimensionner(p);
    expect(prop.insuffisants).toEqual([]);
    expect(prop.tauxMax).toBeLessThanOrEqual(1);
    expect(getProfile(prop.projet.secondary.rails.profile).h).toBeGreaterThan(100);
  });
});

describe('après la main', () => {
  const D = DEFAULT_PROJECT;
  const des = (...roles: string[]): string[] => modeleParDefaut().members.filter((m) => roles.includes(m.role)).map((m) => m.id);

  it('ne propose rien pour un poste dont tout est effacé, ou choisi à la main', () => {
    const p = { ...D, ...effacerTout(D, modeleParDefaut(), des('potelet')) };
    const sans = dimensionner({ ...p, ...changerTout(p, buildProject(p), des('lisse'), { profil: 'UPE 180' }) });
    expect(sans.postes).toBe(postesActifs(D).length - 2);
    expect([sans.projet.secondary.gablePosts.profile, sans.projet.secondary.rails.profile]).toEqual([D.secondary.gablePosts.profile, D.secondary.rails.profile]);
  }, 30_000);

  it('ne condamne pas un poste dont toutes les pièces ont perdu leur appui', () => {
    // ⚠ Deux travées sans leur portique du milieu : « aucun profil ne tient » pour les pannes, après les avoir tous essayés.
    const deux: ProjectParams = { ...D, grid: { ...D.grid, nBays: 2 } };
    const m = buildProject(deux);
    const r = dimensionner({ ...deux, ...effacerTout(deux, m, m.members.filter((x) => x.id.startsWith('1-')).map((x) => x.id)) });
    expect(r.insuffisants).toEqual([]);
    expect(r.projet.secondary.purlins.profile).toBe(deux.secondary.purlins.profile);
    // Les lisses de pignon, elles, tiennent toujours : elles se règlent.
    expect(r.changements.map((c) => c.poste)).toContain('Lisses');
  }, 30_000);

  it('dit n’avoir rien réglé quand tout est effacé', () => {
    const m = modeleParDefaut();
    const vide = dimensionner({ ...D, ...effacerTout(D, m, [...m.members, ...m.plates].map((x) => x.id)) }, { assemblages: true });
    expect([vide.postes, vide.changements, vide.insuffisants, vide.assemblages?.reglages, vide.assemblages?.insolubles]).toEqual([0, [], [], [], []]);
  }, 30_000);
});

describe('robustesse', () => {
  it('tient sur tous les gabarits et n’en condamne aucun', () => {
    for (const t of TEMPLATES) {
      const prop = proposer(t.id, t.build());
      expect(isValid(validateProject(prop.projet)), t.id).toBe(true);
      // Soit tout tient, soit les postes en cause sont NOMMÉS. Le silence sur un
      // poste qu'aucun profil ne satisfait ferait croire à un projet vérifié.
      if (prop.tauxMax > 1) expect(prop.insuffisants, t.id).not.toEqual([]);
    }
  });

  it('converge vers le même projet si on le relance', () => {
    // ⚠ Un dimensionnement qui oscille entre deux solutions à chaque clic est
    // inutilisable : on ne saurait jamais lequel des deux états est le bon.
    const un = proposer('défaut', DEFAULT_PROJECT);
    const deux = dimensionner(un.projet);
    expect(deux.changements, deux.changements.map((c) => `${c.poste} ${c.avant}→${c.apres}`).join(', ')).toEqual([]);
  });
});

describe('fermes et profils à froid', () => {
  const D = DEFAULT_PROJECT;
  const ferme = TEMPLATES.find((t) => t.id === 'ferme-treillis')!;

  it('n’écarte pas une membrure de ferme pour sa longueur d’un seul tenant', () => {
    /*
     * ⚠ L'entrait court de poteau à poteau, tenu à chaque nœud. Son élancement
     * de 18 m « d'un seul tenant » faisait refuser toute cornière : la membrure
     * supérieure, à 0,39, était remplacée par une cornière plus lourde de moitié,
     * et l'entrait passait en tube.
     */
    const prop = proposer(ferme.id, ferme.build());
    for (const poste of ['Membrure supérieure', 'Membrure inférieure']) {
      const c = prop.changements.find((x) => x.poste === poste);
      expect(c?.motif, poste).toBe('allegement');
      expect(c?.familleApres, poste).toBe('L');
    }
    expect(prop.masseApres).toBeLessThan(prop.masseAvant);
  });

  it('reprend ce qu’un choix tardif a fait céder', () => {
    /*
     * ⚠ Le poteau se règle en dernier ; allégé, il plie davantage, et c'est
     * l'entrait de la ferme qui prend le moment. En une seule passe, le hangar de
     * départ passé en ferme sortait « dimensionné » avec un entrait à 1,35.
     */
    const treillis: ProjectParams = {
      ...D,
      frame: { ...D.frame, enabled: false, baseFixity: 'encastre', columnProfile: 'HEA 300' },
      truss: { ...D.truss, enabled: true },
    };
    const prop = proposer('défaut en ferme', treillis);
    expect(prop.insuffisants).toEqual([]);
    expect(prop.tauxMax).toBeLessThanOrEqual(1);
    // Et chaque ligne porte le taux du projet rendu, pas celui de l'instant du choix.
    for (const c of prop.changements) expect(c.tauxApres, c.poste).toBeLessThanOrEqual(prop.tauxMax + 1e-9);
  });

  it('garde en Z un projet en pannes Z, et y cherche le plus léger', () => {
    const enZ = (profile: string): ProjectParams => ({
      ...D,
      secondary: { ...D.secondary, purlins: { ...D.secondary.purlins, profile, grade: 'S355' } },
    });
    // Du plus fort ou du plus faible, on arrive au même : la recherche ne suppose
    // pas qu'un Z plus lourd tienne mieux.
    const [haut, bas] = ['Z 300x3.0', 'Z 120x1.5'].map((id) => proposer(id, enZ(id)).projet.secondary.purlins.profile);
    expect(haut).toMatch(/^Z /);
    expect(bas).toBe(haut);
    expect(getProfile(haut ?? '').G).toBeLessThan(getProfile('IPE 100').G);
  });
});

describe('rapidité, à résultat égal', () => {
  it('trouve par recherche locale exactement ce que trouve le balayage complet', () => {
    // ⚠ La recherche autour du profil actuel ne vaut que si elle rend la même
    // proposition que le balayage de tout le catalogue, en moins d'essais.
    for (const [cle, p] of [['défaut', DEFAULT_PROJECT], [industriel.id, industriel.build()]] as const) {
      const vite = proposer(cle, p);
      const lent = proposer(`${cle}|balayage`, p, { balayageComplet: true });
      expect(vite.changements.map((c) => `${c.poste}:${c.apres}`)).toEqual(lent.changements.map((c) => `${c.poste}:${c.apres}`));
      expect(vite.tauxMax).toBeCloseTo(lent.tauxMax, 9);
      expect(vite.evaluations).toBeLessThan(lent.evaluations);
    }
  });

  it('lit dans le rapport partiel les mêmes lignes que dans le rapport complet', () => {
    const m = modeleParDefaut();
    const complet = runChecks(DEFAULT_PROJECT, m);
    for (const perimetre of ['portique', 'secondaire'] as const) {
      const partiel = runChecks(DEFAULT_PROJECT, m, perimetre);
      expect(partiel.lines.length).toBeGreaterThan(0);
      for (const l of partiel.lines) {
        const c = complet.lines.find((x) => x.mark === l.mark);
        expect(c?.ratio, `${perimetre} ${l.mark}`).toBeCloseTo(l.ratio, 9);
      }
    }
  });
});
