import { systemeEnveloppe, type SystemeEnveloppeId } from '../model/enveloppe';
import type { ProjectParams } from '../model/project';
import { FAMILLES_AJOUTEES, FAMILLES_DE_FICHES, type Retouches3d } from '../model/retouches3d';
import { rubriqueDe } from '../model/validate';

/**
 * LES RÉGLAGES QUI DIFFÈRENT entre deux états d'un projet, dits avec les mots de
 * la saisie.
 *
 * C'est la cause, quand la liste des pièces est la conséquence : « entraxe des
 * pannes 1 800 → 1 500 mm » explique à lui seul quarante lignes de nomenclature,
 * et tient dans la colonne « objet » d'un indice.
 */
export interface ParametreModifie {
  readonly chemin: string;
  /** Titre de la fiche où il se règle. */
  readonly rubrique: string;
  readonly libelle: string;
  readonly avant: string;
  readonly apres: string;
}

/** Ce qui ne décrit pas l'ouvrage : cartouche, prix, atelier, états figés. */
const HORS_OUVRAGE: ReadonlySet<string> = new Set([
  'version',
  'meta',
  'atelier',
  'prix',
  'devis',
  'retouches',
  'variante',
  'etats',
]);

export function parametresModifies(avant: ProjectParams, apres: ProjectParams): ParametreModifie[] {
  const out: ParametreModifie[] = [];
  const comparer = (a: unknown, b: unknown, chemin: string): void => {
    if (a === b) return;
    // Les retouches à la main se disent d'un mot : leur détail est dans la liste des pièces.
    if (estObjet(a) && estObjet(b) && chemin !== 'retouches3d') {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (chemin === '' && HORS_OUVRAGE.has(k)) continue;
        comparer(a[k], b[k], chemin ? `${chemin}.${k}` : k);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b)) return;
    if (sansObjet(chemin, avant) && sansObjet(chemin, apres)) return;
    const { libelle, unite } = LIBELLES[chemin] ?? { libelle: chemin, unite: '' };
    out.push({
      chemin,
      rubrique: rubriqueDe(chemin),
      libelle,
      avant: ecrire(a, chemin, unite, avant),
      apres: ecrire(b, chemin, unite, apres),
    });
  };
  comparer(avant, apres, '');
  return out;
}

/** « Poteaux IPE 400 → IPE 450 ; portée 20 000 → 22 000 mm et 3 autres réglages ». */
export function resumerParametres(l: readonly ParametreModifie[], max = 4): string {
  const cites = l.slice(0, max).map((x) => {
    const [a, b] = [x.avant, x.apres];
    // L'unité ne se répète pas : « 1 800 → 1 500 mm ».
    const u = / (mm|%|°|kN\/m²|m|N·m\/m\/rad)$/.exec(a);
    return `${x.libelle} ${u && b.endsWith(u[0]) ? a.slice(0, -u[0].length) : a} → ${b}`;
  });
  const reste = l.length - cites.length;
  return cites.join(' ; ') + (reste > 0 ? ` et ${reste} autre${reste > 1 ? 's' : ''} réglage${reste > 1 ? 's' : ''}` : '');
}

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Réglage d'un organe absent des deux côtés : il ne change rien à l'ouvrage.
 * Dire « membrure L 120 → L 100 » d'un portique à âme pleine serait du bruit.
 */
function sansObjet(chemin: string, p: ProjectParams): boolean {
  const regles: readonly (readonly [string, boolean])[] = [
    ['truss.', p.truss.enabled],
    ['frame.rafterProfile', p.frame.enabled],
    ['frame.haunch.', p.frame.enabled && p.frame.haunch.enabled],
    ['frame.ridgeHaunch.', p.frame.enabled && p.frame.ridgeHaunch.enabled],
    ['frame.gable', p.frame.distinctGableFrame],
    ['secondary.purlins.sagBars.', p.secondary.purlins.enabled && p.secondary.purlins.sagBars.enabled],
    ['secondary.purlins.', p.secondary.purlins.enabled],
    ['secondary.rails.', p.secondary.rails.enabled],
    ['secondary.gablePosts.', p.secondary.gablePosts.enabled],
    ['ouvertures.', p.ouvertures.enabled],
    ['enveloppe.couverture.', p.enveloppe.couverture.enabled],
    ['enveloppe.bardage.', p.enveloppe.bardage.enabled],
    ['bracing.roof.', p.bracing.roof.enabled],
    ['bracing.wall.', p.bracing.wall.enabled],
    ['bracing.gable.', p.bracing.gable.enabled],
    ['connections.splice.', p.connections.splice.enabled],
    ['connections.rafterToColumn.', p.frame.enabled],
    ['connections.ridge.', p.frame.enabled],
  ];
  if (chemin.endsWith('.enabled')) return false;
  if (chemin === 'grid.slopeRight') return !p.grid.asymmetric;
  if (chemin === 'secondary.purlins.count') return p.secondary.purlins.mode !== 'nombre';
  if (chemin === 'secondary.purlins.spacing') return p.secondary.purlins.mode !== 'entraxe';
  return regles.some(([debut, present]) => chemin.startsWith(debut) && !present);
}

/* ------------------------------------------------------------------ */

const MOTS: Readonly<Record<string, string>> = {
  bipente: 'deux versants',
  monopente: 'un versant',
  pourcent: 'pourcent',
  degres: 'degrés',
  articule: 'articulés',
  encastre: 'encastrés',
  warren: 'Warren',
  pratt: 'Pratt',
  howe: 'Howe',
  polonceau: 'Polonceau',
  'pleine-penetration': 'pleine pénétration',
  angle: 'cordons d’angle',
  peinture: 'peinture',
  galvanisation: 'galvanisation',
  brut: 'acier brut',
  entraxe: 'entraxe imposé',
  nombre: 'nombre imposé',
  manuel: 'charges saisies',
  eurocode: 'charges de l’Eurocode',
};

function ecrire(v: unknown, chemin: string, unite: string, p: ProjectParams): string {
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  if (Array.isArray(v)) return v.length === 0 ? (chemin.endsWith('.bays') ? 'travées courantes' : 'aucun') : resumeDeListe(v, chemin);
  if (typeof v === 'number') {
    const u = unite === 'pente' ? (p.grid.slopeUnit === 'degres' ? '°' : '%') : unite;
    const n = v.toLocaleString('fr-FR', { maximumFractionDigits: 3 }).replace(/\u202f/g, ' ');
    return u ? `${n} ${u}` : n;
  }
  if (chemin === 'retouches3d') return ecrireRetouches(p.retouches3d);
  if (typeof v !== 'string') return '—';
  if (chemin.endsWith('.systeme')) return systemeEnveloppe(v as SystemeEnveloppeId).court;
  return MOTS[v] ?? (v || '—');
}

/** « 3 pièces, 2 ajouts » : ce que la main a changé, et ce qu'elle a posé en plus. */
function ecrireRetouches(r: Retouches3d): string {
  const pieces = new Set(FAMILLES_DE_FICHES.flatMap((k) => Object.keys(r[k]))).size;
  const ajouts = FAMILLES_AJOUTEES.reduce((n, k) => n + r[k].length, 0);
  const l = [
    ...(pieces > 0 ? [`${pieces} pièce${pieces > 1 ? 's' : ''}`] : []),
    ...(ajouts > 0 ? [`${ajouts} ajout${ajouts > 1 ? 's' : ''}`] : []),
  ];
  return l.join(', ') || 'aucune';
}

function resumeDeListe(v: readonly unknown[], chemin: string): string {
  if (chemin.endsWith('.bays')) return `travées ${v.map((n) => Number(n) + 1).join(', ')}`;
  return `${v.length}`;
}

/** Libellé et unité de chaque réglage de l'ouvrage. Un test vérifie qu'il n'en manque aucun. */
export const LIBELLES: Readonly<Record<string, { readonly libelle: string; readonly unite: string }>> = Object.fromEntries(
  (
    [
      ['grid.nBays', 'nombre de travées', ''],
      ['grid.baySpacing', 'entraxe des portiques', 'mm'],
      ['grid.span', 'portée', 'mm'],
      ['grid.eaveHeight', 'hauteur à l’égout', 'mm'],
      ['grid.roofType', 'forme de toiture', ''],
      ['grid.slopeUnit', 'unité de pente', ''],
      ['grid.slope', 'pente', 'pente'],
      ['grid.slopeRight', 'pente du versant droit', 'pente'],
      ['grid.asymmetric', 'versants dissymétriques', ''],
      ['frame.enabled', 'traverses à âme pleine', ''],
      ['frame.columnProfile', 'poteaux', ''],
      ['frame.rafterProfile', 'traverses', ''],
      ['frame.grade', 'nuance du portique', ''],
      ['frame.baseFixity', 'pieds de poteaux', ''],
      ['frame.haunch.enabled', 'jarret de genou', ''],
      ['frame.haunch.length', 'longueur du jarret de genou', 'mm'],
      ['frame.haunch.depth', 'hauteur au genou', 'mm'],
      ['frame.ridgeHaunch.enabled', 'jarret de faîtage', ''],
      ['frame.ridgeHaunch.length', 'longueur du jarret de faîtage', 'mm'],
      ['frame.ridgeHaunch.depth', 'hauteur au faîtage', 'mm'],
      ['frame.distinctGableFrame', 'portique de pignon distinct', ''],
      ['frame.gableColumnProfile', 'poteaux de pignon', ''],
      ['frame.gableRafterProfile', 'traverses de pignon', ''],
      ['truss.enabled', 'ferme treillis', ''],
      ['truss.type', 'type de treillis', ''],
      ['truss.nPanels', 'panneaux de la ferme', ''],
      ['truss.heightAtSupport', 'hauteur de ferme à l’appui', 'mm'],
      ['truss.heightAtRidge', 'hauteur de ferme au faîtage', 'mm'],
      ['truss.straightTie', 'entrait droit', ''],
      ['truss.warrenWithPosts', 'montants du Warren', ''],
      ['truss.topChordProfile', 'membrures supérieures', ''],
      ['truss.bottomChordProfile', 'membrures inférieures', ''],
      ['truss.postProfile', 'montants', ''],
      ['truss.diagonalProfile', 'diagonales', ''],
      ['truss.grade', 'nuance de la ferme', ''],
      ['truss.doubleAngles', 'doubles cornières', ''],
      ['secondary.purlins.enabled', 'pannes', ''],
      ['secondary.purlins.profile', 'profil des pannes', ''],
      ['secondary.purlins.grade', 'nuance des pannes', ''],
      ['secondary.purlins.mode', 'répartition des pannes', ''],
      ['secondary.purlins.spacing', 'entraxe des pannes', 'mm'],
      ['secondary.purlins.count', 'pannes par versant', ''],
      ['secondary.purlins.eaveOverhang', 'débord à l’égout', 'mm'],
      ['secondary.purlins.eavePurlin', 'panne sablière', ''],
      ['secondary.purlins.ridgePurlin', 'panne faîtière', ''],
      ['secondary.purlins.sagBars.enabled', 'liernes', ''],
      ['secondary.purlins.sagBars.rows', 'files de liernes', ''],
      ['secondary.purlins.sagBars.diameter', 'diamètre des liernes', 'mm'],
      ['secondary.purlins.raideurPeau', 'maintien des pannes par la couverture', 'N·m/m/rad'],
      ['secondary.rails.enabled', 'lisses', ''],
      ['secondary.rails.profile', 'profil des lisses', ''],
      ['secondary.rails.grade', 'nuance des lisses', ''],
      ['secondary.rails.mode', 'répartition des lisses', ''],
      ['secondary.rails.spacing', 'entraxe des lisses', 'mm'],
      ['secondary.rails.count', 'lisses par façade', ''],
      ['secondary.rails.sillHeight', 'arase du soubassement', 'mm'],
      ['secondary.rails.onGables', 'lisses sur pignons', ''],
      ['secondary.rails.raideurPeau', 'maintien des lisses par le bardage', 'N·m/m/rad'],
      ['secondary.gablePosts.enabled', 'potelets de pignon', ''],
      ['secondary.gablePosts.profile', 'profil des potelets', ''],
      ['secondary.gablePosts.grade', 'nuance des potelets', ''],
      ['secondary.gablePosts.mode', 'répartition des potelets', ''],
      ['secondary.gablePosts.spacing', 'entraxe des potelets', 'mm'],
      ['secondary.gablePosts.count', 'nombre de potelets', ''],
      ['secondary.gablePosts.courseTete', 'course des oblongs de tête', 'mm'],
      ['ouvertures.enabled', 'ouvertures', ''],
      ['ouvertures.profile', 'profil des chevêtres', ''],
      ['ouvertures.grade', 'nuance des chevêtres', ''],
      ['ouvertures.items', 'liste des ouvertures', ''],
      ['enveloppe.couverture.enabled', 'couverture', ''],
      ['enveloppe.couverture.systeme', 'système de couverture', ''],
      ['enveloppe.couverture.teinte', 'teinte de la couverture', ''],
      ['enveloppe.couverture.saillieEgout', 'saillie à l’égout', 'mm'],
      ['enveloppe.couverture.gouttieres', 'gouttières', ''],
      ['enveloppe.bardage.enabled', 'bardage', ''],
      ['enveloppe.bardage.systeme', 'système de bardage', ''],
      ['enveloppe.bardage.teinte', 'teinte du bardage', ''],
      ['enveloppe.bardage.longPanGauche', 'bardage du long pan gauche', ''],
      ['enveloppe.bardage.longPanDroit', 'bardage du long pan droit', ''],
      ['enveloppe.bardage.pignonOuest', 'bardage du pignon ouest', ''],
      ['enveloppe.bardage.pignonEst', 'bardage du pignon est', ''],
      ...(['roof', 'wall', 'gable'] as const).flatMap((k) => {
        const nom = { roof: 'poutre au vent', wall: 'palées de stabilité', gable: 'contreventement de pignon' }[k];
        return [
          [`bracing.${k}.enabled`, nom, ''],
          [`bracing.${k}.shape`, `forme — ${nom}`, ''],
          [`bracing.${k}.profile`, `profil — ${nom}`, ''],
          [`bracing.${k}.bays`, `travées — ${nom}`, ''],
        ] as const;
      }),
      ['bracing.grade', 'nuance des contreventements', ''],
      ...(['rafterToColumn', 'ridge'] as const).flatMap((k) => {
        const ou = k === 'ridge' ? 'au faîtage' : 'au genou';
        return [
          [`connections.${k}.thickness`, `platine ${ou}, épaisseur`, 'mm'],
          [`connections.${k}.bolt.d`, `diamètre des boulons ${ou}`, 'mm'],
          [`connections.${k}.bolt.cls`, `classe des boulons ${ou}`, ''],
          [`connections.${k}.rows`, `rangées de boulons ${ou}`, ''],
          [`connections.${k}.cols`, `files de boulons ${ou}`, ''],
          [`connections.${k}.edgeDistance`, `pince ${ou}`, 'mm'],
          [`connections.${k}.gauge`, `entraxe des files ${ou}`, 'mm'],
          [`connections.${k}.overhang`, `débord de platine ${ou}`, 'mm'],
          [`connections.${k}.soudureSemelles`, `soudure des semelles ${ou}`, ''],
        ] as const;
      }),
      ['connections.raidisseurs.bas', 'raidisseurs au pied du jarret', ''],
      ['connections.raidisseurs.haut', 'raidisseurs en tête', ''],
      ['connections.raidisseurs.epaisseur', 'épaisseur des raidisseurs', 'mm'],
      ['connections.columnBase.thickness', 'platine de pied, épaisseur', 'mm'],
      ['connections.columnBase.width', 'platine de pied, largeur', 'mm'],
      ['connections.columnBase.length', 'platine de pied, longueur', 'mm'],
      ['connections.columnBase.anchorDiameter', 'diamètre des tiges d’ancrage', 'mm'],
      ['connections.columnBase.anchorCount', 'tiges d’ancrage par pied', ''],
      ['connections.columnBase.anchorEmbedment', 'scellement des tiges', 'mm'],
      ['connections.columnBase.groutThickness', 'épaisseur du calage', 'mm'],
      ['connections.columnBase.shearKey', 'bêche', ''],
      ['connections.columnBase.concrete', 'béton des fondations', ''],
      ['connections.columnBase.anchorClass', 'classe des tiges d’ancrage', ''],
      ['connections.gusset.thickness', 'épaisseur des goussets', 'mm'],
      ['connections.gusset.bolt.d', 'boulons de gousset', 'mm'],
      ['connections.gusset.bolt.cls', 'classe des boulons de gousset', ''],
      ['connections.gusset.edgeMargin', 'marge des goussets', 'mm'],
      ['connections.splice.enabled', 'éclisses de traverse', ''],
      ['connections.splice.thickness', 'épaisseur des éclisses', 'mm'],
      ['connections.splice.bolt.d', 'boulons d’éclisse', 'mm'],
      ['connections.splice.bolt.cls', 'classe des boulons d’éclisse', ''],
      ['connections.splice.rows', 'rangées de boulons d’éclisse', ''],
      ['connections.secondaryBolt.d', 'boulons de pannes et lisses', 'mm'],
      ['connections.secondaryBolt.cls', 'classe des boulons de pannes et lisses', ''],
      ['connections.purlinCleat.enabled', 'échantignolles', ''],
      ['connections.purlinCleat.profile', 'profil des échantignolles', ''],
      ['connections.purlinCleat.length', 'longueur des échantignolles', 'mm'],
      ['site.mode', 'origine des charges climatiques', ''],
      ['site.zoneNeige', 'région de neige', ''],
      ['site.zoneVent', 'région de vent', ''],
      ['site.terrain', 'catégorie de terrain', ''],
      ['site.altitude', 'altitude', 'm'],
      ['loads.loads.permanent', 'charge permanente de toiture', 'kN/m²'],
      ['loads.loads.includeSelfWeight', 'poids propre de l’ossature', ''],
      ['loads.loads.exploitation', 'charge d’entretien', 'kN/m²'],
      ['loads.loads.neige', 'neige', 'kN/m²'],
      ['loads.loads.neigeAccidentelle', 'neige accidentelle', 'kN/m²'],
      ['loads.loads.ventPression', 'vent en pression', 'kN/m²'],
      ['loads.loads.ventDepression', 'vent en dépression', 'kN/m²'],
      ['loads.deflection.rafter', 'flèche limite des traverses, L sur', ''],
      ['loads.deflection.purlin', 'flèche limite des pannes, L sur', ''],
      ['loads.deflection.rail', 'flèche limite des lisses, L sur', ''],
      ['loads.deflection.columnDrift', 'déplacement limite en tête, H sur', ''],
      ['loads.factors.gammaG', 'γG', ''],
      ['loads.factors.gammaQ', 'γQ', ''],
      ['loads.factors.psi0Neige', 'ψ0 de la neige', ''],
      ['loads.factors.psi0Vent', 'ψ0 du vent', ''],
      ['loads.factors.psi0Exploitation', 'ψ0 de l’entretien', ''],
      ['finition.type', 'traitement de surface', ''],
      ['finition.preparation', 'préparation de surface', ''],
      ['finition.categorie', 'catégorie de corrosivité', ''],
      ['finition.couches', 'couches de peinture', ''],
      ['finition.zincMicrons', 'épaisseur de zinc', 'µm'],
      ['finition.note', 'note de finition', ''],
      ['freeMembers', 'barres libres', ''],
      ['retouches3d', 'pièces retouchées à la main', ''],
    ] as const
  ).map(([chemin, libelle, unite]) => [chemin, { libelle, unite }]),
);
