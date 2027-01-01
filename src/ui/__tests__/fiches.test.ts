import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ROND_DIAMETERS } from '../../core/catalog/index';
import { LIBELLES } from '../../core/comparaison/parametres';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import type { ProjectParams } from '../../core/model/project';
import { getTemplate } from '../../core/model/templates';
import { useAffichage } from '../../state/affichage';
import { useProjectStore } from '../../state/store';
import { AssemblagesFiche } from '../panels/AssemblagesFiche';
import { OuverturesFiche } from '../panels/OuverturesFiche';
import { PortiqueFiche } from '../panels/PortiqueFiche';
import { SecondaireFiche } from '../panels/SecondaireFiche';
import { SiteFiche } from '../panels/SiteFiche';
import { StructureFiche } from '../panels/StructureFiche';
import { TrameDeduite } from '../panels/TrameFiches';

/*
 * UNE FICHE MONTRE CE QUI SE RÈGLE SUR LE BÂTIMENT DÉCRIT, ET RIEN D'AUTRE.
 *
 * ⚠ Une ferme montrait les platines, les raidisseurs et les jarrets de la traverse qu'elle
 * remplace ; le nombre de potelets et le béton des fondations, eux, ne se réglaient nulle part.
 */

const treillis = getTemplate('ferme-treillis')!.build();
const auvent = getTemplate('auvent-monopente')!.build();

// Le modèle attend la première image de l'application : ici, elle est passée.
vi.mock('../premiereImage', () => ({ usePremiereImagePassee: () => true }));

/** La fiche, tous réglages dépliés. Le rendu serveur lit l'état INITIAL des magasins : on le prépare. */
function rendre(fiche: () => JSX.Element, p: ProjectParams): string {
  Object.assign(useProjectStore.getInitialState(), { project: p, issues: [] });
  Object.assign(useAffichage.getInitialState(), { complet: true });
  return renderToStaticMarkup(createElement(fiche));
}

/** Les lignes d'une fiche, « Pannes — liernes » pour une sous-ligne, et ce qui suit leur libellé. */
function lignes(fiche: () => JSX.Element, p: ProjectParams): Map<string, string> {
  const out = new Map<string, string>();
  let rubrique = '';
  for (const m of rendre(fiche, p).matchAll(/<dt[^>]*>(.*?)<\/dt>\s*<dd[^>]*>(.*?)<\/dd>/gs)) {
    const libelle = (m[1] as string).replace(/<[^>]+>/g, '').trim();
    if (!libelle.startsWith('—')) rubrique = libelle;
    out.set(libelle.startsWith('—') ? `${rubrique} ${libelle}` : libelle, m[2] as string);
  }
  return out;
}

const SOURCES = import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true });

// Le champ numérique se recale par un effet de mise en page, que le rendu serveur signale et ignore.
beforeAll(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterAll(() => void vi.restoreAllMocks());

describe('ce qui se règle', () => {
  it('chaque réglage de l’ouvrage se saisit quelque part', () => {
    const ecrans = Object.values(SOURCES).join('\n');
    // « d.frame.haunch.length = v », « d.bracing[cle].shape = v », ou l'objet entier : « d.connections.gusset.bolt = b ».
    const saisi = (chemin: string): boolean => {
      const cles = chemin.split('.');
      const formes = [
        chemin,
        ...cles.map((_, i) => cles.map((c, j) => (i === j ? '[cle]' : c)).join('.').replaceAll('.[', '[')),
      ];
      return formes.some((f) => ecrans.includes(`d.${f} =`) || ecrans.includes(`d.${f}.bolt =`));
    };
    // Les barres libres et les retouches ne se saisissent pas dans une fiche : elles se posent en 3D.
    const parGroupe = /\.bolt\.|^connections\.secondaryBolt\.|^ouvertures\.items|^finition\.couches|^freeMembers|^retouches3d/;
    expect(Object.keys(LIBELLES).filter((c) => !parGroupe.test(c) && !saisi(c))).toEqual([]);
  });

  it('les liernes se choisissent parmi les ronds qui se fabriquent', () => {
    // ⚠ Le diamètre se tapait : un 13, et le dessin se figeait.
    const choix = lignes(SecondaireFiche, DEFAULT_PROJECT).get('Pannes — diamètre du rond') ?? '';
    expect([...choix.matchAll(/<option value="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([...ROND_DIAMETERS]);
    expect(choix).toContain('selected="">16 mm');
  });

  it('les potelets se règlent en nombre ou par entraxe, et l’entraxe obtenu se lit', () => {
    // 20 m de portée. Trois potelets laissent quatre intervalles de 5 m.
    const enNombre = lignes(SecondaireFiche, DEFAULT_PROJECT);
    expect(enNombre.get('Potelets de pignon — nombre par pignon')).toContain('value="3"');
    expect(enNombre.get('Potelets de pignon — entraxe réel obtenu')).toMatch(/^5\s000 mm$/);
    // 4,5 m au plus : cinq intervalles de 4 m.
    const gp = DEFAULT_PROJECT.secondary.gablePosts;
    const parEntraxe = lignes(SecondaireFiche, {
      ...DEFAULT_PROJECT,
      secondary: { ...DEFAULT_PROJECT.secondary, gablePosts: { ...gp, mode: 'entraxe', spacing: 4500 } },
    });
    expect(parEntraxe.has('Potelets de pignon — nombre par pignon')).toBe(false);
    expect(parEntraxe.get('Potelets de pignon — entraxe demandé')).toContain('value="4500"');
    expect(parEntraxe.get('Potelets de pignon — entraxe réel obtenu')).toMatch(/^4\s000 mm$/);
  });
});

describe('grandeurs déduites', () => {
  const deduites = (p: ProjectParams): Map<string, string> => lignes(TrameDeduite, p);

  it('donnent le passage libre, platine du genou comprise', () => {
    const portique = deduites(DEFAULT_PROJECT);
    expect(portique.get('Largeur libre entre poteaux')).toMatch(/^19\s600 mm$/);
    expect(portique.get('Hauteur libre sous jarret')).toMatch(/^5\s460 mm$/);
    expect(deduites(treillis).get('Hauteur libre sous ferme')).toMatch(/^4\s571 mm$/);
  });

  it('ne donnent pas celui du bâtiment d’avant quand la saisie est fausse', () => {
    deduites(DEFAULT_PROJECT);
    const faux = deduites({ ...DEFAULT_PROJECT, frame: { ...DEFAULT_PROJECT.frame, columnProfile: 'IPE 405' } });
    expect(faux.get('Largeur libre entre poteaux')).toBe('—');
    expect(faux.get('Hauteur libre')).toBe('—');
    expect(faux.get('Hauteur au faîtage')).toMatch(/^7\s000 mm$/);
  });

  it('ne parlent ni de faîtage ni de droite et de gauche sous une seule pente', () => {
    const une = deduites(auvent);
    expect(une.get('Hauteur du côté haut')).toMatch(/^4\s960 mm$/);
    expect([...une.keys()]).toContain('Rampant');
    expect([...une.keys()].filter((l) => /faîtage|gauche|droit/.test(l))).toEqual([]);
  });

  it('l’entraxe des pannes se lit versant par versant quand il diffère', () => {
    const entraxe = (p: ProjectParams): string => lignes(SecondaireFiche, p).get('Pannes — entraxe réel obtenu') ?? '';
    expect(entraxe(DEFAULT_PROJECT)).toMatch(/^1\s675 mm$/);
    const deux = { ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, asymmetric: true, slope: 10, slopeRight: 30 } };
    // 15 075 mm en neuf intervalles, 5 220 en trois.
    expect(entraxe(deux)).toMatch(/^1\s675 mm à gauche, 1\s740 mm à droite$/);
  });

  it('le site donne le vent de chaque pièce, sous une ou deux pentes', () => {
    const site = (grid: Partial<ProjectParams['grid']>): Map<string, string> =>
      lignes(SiteFiche, { ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, slopeUnit: 'degres', ...grid }, site: { ...DEFAULT_PROJECT.site, mode: 'eurocode' } });
    // Tableaux 7.4a et 7.3a à 5° : l'égout haut d'un toit à une pente est le plus aspiré de tous.
    expect(site({ slope: 5 }).get('Catégorie de terrain — toiture, succion des angles (F)')).toBe('−1,70');
    expect(site({ slope: 5, roofType: 'monopente' }).get('Catégorie de terrain — toiture, succion des angles (F)')).toBe('−2,30');
    // ⚠ La lisse d'angle prenait la succion des pannes, qui dépend de la pente du toit.
    const cles = [...site({ slope: 30, slopeRight: 30 }).keys()];
    expect(cles).toContain('Succion retenue — lisses d’angle');
    expect(cles).toContain('Dépression retenue — pannes');
  });

  it('le site dit combien de cas de vent reçoivent les portiques', () => {
    const texte = (roofType: 'bipente' | 'monopente'): string =>
      rendre(SiteFiche, { ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, roofType }, site: { ...DEFAULT_PROJECT.site, mode: 'eurocode' } });
    expect(texte('bipente')).toContain('en 10 cas');
    expect(texte('monopente')).toContain('en 7 cas');
  });

  it('donnent chaque versant quand ils diffèrent, et un seul quand ils sont pareils', () => {
    expect([...deduites(DEFAULT_PROJECT).keys()].filter((l) => /Pente|Rampant/.test(l))).toEqual(['Pente', 'Rampant']);
    const deux = deduites({ ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, asymmetric: true, slope: 5, slopeRight: 25 } });
    expect(deux.get('Pente gauche')).toBe('2,86 °');
    expect(deux.get('Pente droite')).toBe('14,04 °');
    // Égouts au même niveau : 5 % sur 16,67 m montent autant que 25 % sur 3,33 m.
    expect(deux.get('Position du faîtage')).toMatch(/^16\s667 mm$/);
    expect(deux.get('Rampant gauche')).toMatch(/^16\s687 mm$/);
    expect(deux.get('Rampant droit')).toMatch(/^3\s436 mm$/);
  });
});

describe('la traverse en deux tronçons', () => {
  const joint = (position: number, p: ProjectParams = DEFAULT_PROJECT): Map<string, string> =>
    lignes(AssemblagesFiche, { ...p, connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true, position } } });

  it('ne montre que son interrupteur tant que la traverse est d’une pièce', () => {
    const cles = [...lignes(AssemblagesFiche, DEFAULT_PROJECT).keys()];
    expect(cles.filter((l) => /tronçon|joint/i.test(l))).toEqual(['Traverse en deux tronçons']);
  });

  it('règle ses platines comme celle du faîtage', () => {
    const l = joint(50);
    const sousLignes = (titre: string): string[] => [...l.keys()].filter((x) => x.startsWith(`${titre} — `)).map((x) => x.slice(titre.length));
    expect(sousLignes('Platines du joint')).toEqual(sousLignes('Platine de faîtage'));
    expect(sousLignes('Platines du joint')).toHaveLength(9);
  });

  it('dit où il se pose vraiment, et la longueur des tronçons à transporter', () => {
    const l = joint(50);
    expect(l.get('Traverse en deux tronçons — place du joint')).toContain('value="50"');
    // Mi-rampant tombe sous une panne : 4 780 mm est la première place où passe la clé.
    expect(l.get('Traverse en deux tronçons — posé à')).toMatch(/^4\s780 mm de l’égout, suivant la pente$/);
    // Entre nus de platines à l'axe, 4 539 et 5 230 mm ; l'about en biais ajoute 18 mm d'une pointe à l'autre.
    expect(l.get('Traverse en deux tronçons — longueurs hors tout')).toMatch(/^4\s557 \+ 5\s248 mm$/);
  });

  it('versant par versant quand ils diffèrent, et une seule fois sous une seule pente', () => {
    const inegaux = { ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, asymmetric: true, slope: 10, slopeRight: 20 } };
    expect(joint(50, inegaux).get('Traverse en deux tronçons — posé à')).toMatch(/^[\d\s]+ mm à gauche, [\d\s]+ mm à droite, de l’égout suivant la pente$/);
    expect(joint(50, inegaux).get('Traverse en deux tronçons — longueurs hors tout')).toMatch(/^[\d\s]+ \+ [\d\s]+ mm à gauche, [\d\s]+ \+ [\d\s]+ mm à droite$/);
    const une = joint(50, auvent);
    expect(une.get('Traverse en deux tronçons — posé à')).toMatch(/^4\s030 mm de l’égout, suivant la pente$/);
    expect(une.get('Traverse en deux tronçons — longueurs hors tout')).toMatch(/^3\s\d{3} \+ 3\s\d{3} mm$/);
  });

  it('prévient quand la clé ne passe nulle part', () => {
    const serrees = { ...DEFAULT_PROJECT, secondary: { ...DEFAULT_PROJECT.secondary, purlins: { ...DEFAULT_PROJECT.secondary.purlins, spacing: 300 } } };
    expect(joint(50, serrees).get('Traverse en deux tronçons — posé à')).toMatch(/aucune place pour la clé/);
  });
});

describe('la longueur des échantignolles', () => {
  const longueur = (panne: string): string => {
    const p = { ...DEFAULT_PROJECT, secondary: { ...DEFAULT_PROJECT.secondary, purlins: { ...DEFAULT_PROJECT.secondary.purlins, profile: panne } } };
    const [, ligne] = [...lignes(AssemblagesFiche, p)].find(([cle]) => cle.endsWith('— longueur') && /attache|panne|chantignol/i.test(cle)) ?? [];
    return ligne ?? '';
  };

  it('dit celle qui est vraiment posée, quand les boulons en demandent plus', () => {
    // ⚠ Un U n'a qu'une file : ses quatre boulons se suivent, et 120 mm ne suffisent plus.
    expect(longueur('UPE 160')).toContain('posée à 170 mm');
    expect(longueur('IPE 160')).toContain('value="120"');
    expect(longueur('IPE 160')).not.toContain('posée à');
  });
});

describe('ce qui ne se règle pas sur ce bâtiment ne se montre pas', () => {
  it('sous une ferme : ni traverse, ni jarrets, ni platines d’about, ni joint', () => {
    const portique = [...lignes(PortiqueFiche, treillis).keys()];
    expect(portique).toContain('Poteaux');
    expect(portique).toContain('Pieds de poteaux');
    expect(portique.filter((l) => /traverse|jarret/i.test(l))).toEqual([]);

    const assemblages = [...lignes(AssemblagesFiche, treillis).keys()];
    expect(assemblages).toContain('Pied de poteau');
    expect(assemblages).toContain('Goussets — marge de tôle');
    expect(assemblages.filter((l) => /traverse|faîtage|raidisseur|jarret|joint/i.test(l))).toEqual([]);

    const potelets = (p: ProjectParams): string[] => [...lignes(SecondaireFiche, p).keys()];
    expect(potelets(treillis)).not.toContain('Potelets de pignon — course des oblongs de tête');
    expect(potelets(DEFAULT_PROJECT)).toContain('Potelets de pignon — course des oblongs de tête');
  });

  it('sous une seule pente : ni second versant, ni faîtage', () => {
    expect([...lignes(StructureFiche, auvent).keys()]).not.toContain('Versants dissymétriques');
    expect([...lignes(PortiqueFiche, auvent).keys()]).not.toContain('Jarret de faîtage');
    expect([...lignes(AssemblagesFiche, auvent).keys()]).not.toContain('Platine de faîtage');
    // Sur deux versants, tout y est.
    expect([...lignes(StructureFiche, DEFAULT_PROJECT).keys()]).toContain('Versants dissymétriques');
    expect([...lignes(PortiqueFiche, DEFAULT_PROJECT).keys()]).toContain('Jarret de faîtage');
    expect([...lignes(AssemblagesFiche, DEFAULT_PROJECT).keys()]).toContain('Platine de faîtage');
  });

  it('d’une seule travée : pas de portique de pignon à distinguer des autres', () => {
    const distinct = { ...DEFAULT_PROJECT, frame: { ...DEFAULT_PROJECT.frame, distinctGableFrame: true } };
    const pignon = (p: ProjectParams): string[] => [...lignes(PortiqueFiche, p).keys()].filter((l) => /pignon/i.test(l));
    expect(pignon(distinct)).toEqual(['Portique de pignon distinct', 'Portique de pignon distinct — poteaux de pignon', 'Portique de pignon distinct — traverses de pignon']);
    expect(pignon({ ...distinct, grid: { ...distinct.grid, nBays: 1 } })).toEqual([]);
  });

  it('sans ouverture posée : ni profil ni nuance de chevêtre', () => {
    const items = [{ id: 'P1', face: 'long-pan-gauche', type: 'porte', position: 1500, largeur: 1200, hauteur: 2100, allege: 0 } as const];
    const reglages = (o: Partial<ProjectParams['ouvertures']>): string[] => [...lignes(OuverturesFiche, { ...DEFAULT_PROJECT, ouvertures: { ...DEFAULT_PROJECT.ouvertures, ...o } }).keys()];
    expect(reglages({ enabled: true, items })).toEqual(['Poser les ouvertures', 'Profil du chevêtre', 'Nuance']);
    expect(reglages({ enabled: false, items })).toEqual(['Poser les ouvertures']);
    // Rien à poser : même l'interrupteur n'y ferait rien.
    expect(reglages({ enabled: true, items: [] })).toEqual([]);
  });

  it('la marge de tôle ne sert qu’aux goussets d’une ferme', () => {
    expect([...lignes(AssemblagesFiche, DEFAULT_PROJECT).keys()]).not.toContain('Goussets — marge de tôle');
  });

  it('la hauteur de ferme au faîtage se saisit dès que l’entrait n’est plus droit', () => {
    const retroussee = { ...treillis, truss: { ...treillis.truss, straightTie: false, heightAtRidge: 2100 } };
    expect(lignes(StructureFiche, treillis).get('Portée par — hauteur au faîtage')).toMatch(/^2\s750 mm$/);
    expect(lignes(StructureFiche, retroussee).get('Portée par — hauteur au faîtage')).toContain('value="2100"');
  });
});
