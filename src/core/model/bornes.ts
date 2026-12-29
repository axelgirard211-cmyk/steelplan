import { ROND_DIAMETERS } from '../catalog/index';
import { BOLT_DIAMETERS, DIAMETRES_DE_TIGE } from './connections';
import type { ProjectParams } from './project';

/** Un réglage chiffré, et ce entre quoi il a un sens. */
interface Borne {
  readonly path: string;
  /** Sujet de la phrase, article compris : « L’épaisseur des goussets ». */
  readonly nom: string;
  readonly mini: number;
  readonly maxi: number;
  readonly unite?: string;
  /** Il compte des pièces : 2,5 potelets ne se posent pas. */
  readonly entier?: true;
  /** Ce qu'il faut ajouter pour qui dépasse le maximum. */
  readonly conseil?: (v: number) => string;
}

const mm = (path: string, nom: string, mini: number, maxi: number): Borne => ({ path, nom, mini, maxi, unite: 'mm' });
const pieces = (path: string, nom: string, maxi: number): Borne => ({ path, nom, mini: 1, maxi, entier: true });
const nombre = (path: string, nom: string, mini: number, maxi: number): Borne => ({ path, nom, mini, maxi });

/** Aucune toiture ne porte 2 t/m² ; et une charge se dit en daN/m² sur un chantier. */
const CHARGE_MAXI = 20;
const charge = (cle: string, nom: string): Borne => ({
  path: `loads.loads.${cle}`,
  nom,
  mini: 0,
  maxi: CHARGE_MAXI,
  unite: 'kN/m²',
  conseil: (v) => (v / 100 <= CHARGE_MAXI ? ` : pour ${ecrit(v)} daN/m², écrire ${ecrit(v / 100)}` : ''),
});

const platine = (cle: 'rafterToColumn' | 'ridge' | 'splice', ou: string): Borne[] => [
  mm(`connections.${cle}.thickness`, `L’épaisseur de la platine ${ou}`, 5, 150),
  mm(`connections.${cle}.edgeDistance`, `La pince de la platine ${ou}`, 10, 500),
  mm(`connections.${cle}.gauge`, `L’entraxe des files de boulons ${ou}`, 20, 1000),
  mm(`connections.${cle}.overhang`, `Le débord de la platine ${ou}`, 0, 500),
];

/**
 * BORNES DES RÉGLAGES CHIFFRÉS : au-delà, le nombre n'a pas de sens.
 *
 * ⚠ Les minimums n'étaient écrits que sur les champs, où ils ne retiennent que les flèches du
 * clavier. Un gousset de 0 mm, un γQ négatif, un scellement de −500 s'appliquaient sans un mot ;
 * un débord de toiture de 10 000 000 posait une panne à dix kilomètres. Ces bornes sont larges :
 * ce qui est seulement inhabituel relève d'un avertissement.
 */
const BORNES: readonly Borne[] = [
  mm('frame.haunch.length', 'La longueur du jarret de genou', 100, 20_000),
  mm('frame.haunch.depth', 'La hauteur au genou', 100, 5000),
  mm('frame.ridgeHaunch.length', 'La longueur du jarret de faîtage', 100, 20_000),
  mm('frame.ridgeHaunch.depth', 'La hauteur au faîtage', 100, 5000),
  mm('secondary.purlins.spacing', 'L’entraxe des pannes', 1, 20_000),
  pieces('secondary.purlins.count', 'Le nombre de pannes par versant', 500),
  mm('secondary.purlins.eaveOverhang', 'Le débord à l’égout', 0, 5000),
  pieces('secondary.purlins.sagBars.rows', 'Le nombre de files de liernes', 10),
  { ...nombre('secondary.purlins.raideurPeau', 'Le maintien des pannes par la couverture', 0, 100_000), unite: 'N·m/m/rad' },
  mm('secondary.rails.spacing', 'L’entraxe des lisses', 1, 20_000),
  pieces('secondary.rails.count', 'Le nombre de lisses par façade', 200),
  mm('secondary.rails.sillHeight', 'L’arase du soubassement', 0, 40_000),
  { ...nombre('secondary.rails.raideurPeau', 'Le maintien des lisses par le bardage', 0, 100_000), unite: 'N·m/m/rad' },
  mm('secondary.gablePosts.spacing', 'L’entraxe des potelets', 1, 100_000),
  pieces('secondary.gablePosts.count', 'Le nombre de potelets par pignon', 100),
  mm('secondary.gablePosts.courseTete', 'La course des oblongs de tête', 1, 500),
  ...platine('rafterToColumn', 'de genou'),
  ...platine('ridge', 'de faîtage'),
  ...platine('splice', 'du joint de traverse'),
  { ...nombre('connections.splice.position', 'La place du joint de traverse', 10, 90), unite: '%' },
  mm('connections.columnBase.thickness', 'L’épaisseur de la platine de pied', 5, 250),
  mm('connections.columnBase.width', 'La largeur de la platine de pied', 50, 3000),
  mm('connections.columnBase.length', 'La longueur de la platine de pied', 50, 3000),
  mm('connections.columnBase.anchorEmbedment', 'Le scellement des tiges', 50, 5000),
  mm('connections.columnBase.groutThickness', 'L’épaisseur du calage', 0, 300),
  mm('connections.gusset.thickness', 'L’épaisseur des goussets', 3, 100),
  mm('connections.gusset.edgeMargin', 'La marge de tôle des goussets', 0, 500),
  mm('connections.purlinCleat.length', 'La longueur des échantignolles', 40, 1000),
  {
    ...nombre('site.altitude', 'L’altitude', 0, 2000),
    unite: 'm',
    conseil: () => ' : au-dessus, l’annexe nationale ne donne pas la neige, saisir les charges à la main',
  },
  charge('permanent', 'La charge permanente'),
  charge('exploitation', 'La charge d’entretien'),
  charge('neige', 'La neige'),
  charge('neigeAccidentelle', 'La neige accidentelle'),
  charge('ventPression', 'La pression du vent'),
  charge('ventDepression', 'La dépression du vent'),
  nombre('loads.deflection.rafter', 'Le diviseur de la flèche des traverses', 10, 5000),
  nombre('loads.deflection.purlin', 'Le diviseur de la flèche des pannes', 10, 5000),
  nombre('loads.deflection.rail', 'Le diviseur de la flèche des lisses', 10, 5000),
  nombre('loads.deflection.columnDrift', 'Le diviseur du déplacement en tête', 10, 5000),
  nombre('loads.factors.gammaG', 'Le coefficient γG', 0.5, 3),
  nombre('loads.factors.gammaQ', 'Le coefficient γQ', 0.5, 3),
  nombre('loads.factors.psi0Neige', 'Le coefficient ψ0 de la neige', 0, 1),
  nombre('loads.factors.psi0Vent', 'Le coefficient ψ0 du vent', 0, 1),
  nombre('loads.factors.psi0Exploitation', 'Le coefficient ψ0 de l’entretien', 0, 1),
  { ...nombre('finition.zincMicrons', 'L’épaisseur de zinc', 1, 1000), unite: 'µm' },
  mm('atelier.barreLaminee', 'La longueur des barres laminées', 1000, 40_000),
  mm('atelier.barreTube', 'La longueur des barres de tubes', 1000, 40_000),
  mm('atelier.traitDeScie', 'Le trait de scie', 0, 20),
  mm('atelier.tombee', 'La tombée d’about', 0, 1000),
  mm('atelier.chuteReutilisable', 'La chute réutilisable', 0, 40_000),
  mm('atelier.toleLongueur', 'La longueur des tôles du commerce', 500, 20_000),
  mm('atelier.toleLargeur', 'La largeur des tôles du commerce', 200, 5000),
  mm('atelier.jeuDecoupe', 'Le jeu de découpe', 0, 200),
];

const ecrit = (v: number): string => (Number.isFinite(v) ? String(v).replace('.', ',') : 'illisible');

/** Les réglages chiffrés hors de sens, chacun à son champ. */
export function horsBornes(p: ProjectParams): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  for (const { path, nom, mini, maxi, unite, entier, conseil } of BORNES) {
    const v = lire(p, path);
    if (v >= mini && v <= maxi && (!entier || Number.isInteger(v))) continue;
    const regle = entier ? `est un entier, entre ${mini} et ${maxi}` : `se règle entre ${ecrit(mini)} et ${maxi}${unite ? ` ${unite}` : ''}`;
    out.push({ path, message: `${nom} ${regle} (saisi : ${ecrit(v)})${v > maxi ? (conseil?.(v) ?? '') : ''}.` });
  }

  // Un diamètre ne se choisit que parmi ceux qui se fabriquent.
  const rond = p.secondary.purlins.sagBars.diameter;
  if (!ROND_DIAMETERS.includes(rond)) {
    out.push({ path: 'secondary.purlins.sagBars.diameter', message: `Pas de rond Ø${ecrit(rond)} au catalogue : choisir parmi ${ROND_DIAMETERS.join(', ')} mm.` });
  }
  const c = p.connections;
  for (const [cle, b] of [
    ['rafterToColumn.bolt', c.rafterToColumn.bolt],
    ['ridge.bolt', c.ridge.bolt],
    ['gusset.bolt', c.gusset.bolt],
    ['splice.bolt', c.splice.bolt],
    ['secondaryBolt', c.secondaryBolt],
  ] as const) {
    if (!BOLT_DIAMETERS.includes(b.d)) {
      out.push({ path: `connections.${cle}.d`, message: `Pas de boulon M${ecrit(b.d)} : choisir parmi ${BOLT_DIAMETERS.join(', ')} mm.` });
    }
  }
  const tige = c.columnBase.anchorDiameter;
  if (!DIAMETRES_DE_TIGE.includes(tige)) {
    const voisines = [DIAMETRES_DE_TIGE.filter((d) => d < tige).at(-1), DIAMETRES_DE_TIGE.find((d) => d > tige)].flatMap((d) => (d === undefined ? [] : [`M${d}`]));
    out.push({ path: 'connections.columnBase.anchorDiameter', message: `Pas de tige d’ancrage de ${ecrit(tige)} mm${voisines.length > 0 ? ` : prendre ${voisines.join(' ou ')}` : ''}.` });
  }
  return out;
}

const lire = (p: ProjectParams, path: string): number => path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], p) as number;
