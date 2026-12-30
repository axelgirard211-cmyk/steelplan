import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import { findProfile, getProfile } from '../catalog/index';
import { BOLT_DIAMETERS, CLASSES_TIGE, entraxeSurSemelle, type BoltSpec, type EndPlateParams } from '../model/connections';
import { profilsEmployes } from '../model/frame';
import type { ProjectParams } from '../model/project';
import { teteFermee } from '../model/teteDePoteau';
import { isValid, validateProject } from '../model/validate';
import type { AssemblageCheck } from './assemblages/types';
import { runChecks } from './index';
import { candidats, postesActifs } from './postes';

/**
 * DIMENSIONNEMENT DES ASSEMBLAGES.
 *
 * ⚠ Le dimensionnement des barres rendait un bâtiment « vérifié » dont les pieds
 * de poteaux travaillaient à 3,40 : il ne regardait pas les assemblages, et
 * c'est le premier endroit où un contrôleur technique les regarde, lui.
 *
 * Même démarche qu'au plan : on lit le MODE DE RUINE qui gouverne et on agit
 * sur le réglage qui le corrige — la platine qui plie s'épaissit, la tige qui
 * casse grossit, le moment qui manque prend une rangée de boulons. Un cran à la
 * fois, revérifié, gardé seulement s'il fait baisser le taux sans en faire
 * dépasser un autre. Ce qu'aucun réglage ne corrige est NOMMÉ, avec la voie à
 * suivre : rien n'est laissé à 1,10 en silence.
 */

/** Un réglage modifié, et les assemblages qu'il a servi à faire passer. */
export interface Reglage {
  readonly reglage: string;
  readonly avant: string;
  readonly apres: string;
  readonly assemblages: readonly string[];
  readonly tauxAvant: number;
  readonly tauxApres: number;
}

export interface AssemblageInsoluble {
  readonly assemblage: string;
  readonly gouverne: string;
  readonly ratio: number;
  /** Ce qu'il reste à faire, puisque aucun réglage disponible n'y suffit. */
  readonly conseil: string;
}

export interface PropositionAssemblages {
  readonly projet: ProjectParams;
  readonly reglages: readonly Reglage[];
  readonly insolubles: readonly AssemblageInsoluble[];
  /** Taux maximal des assemblages, après réglages. */
  readonly tauxMax: number;
  readonly evaluations: number;
}

interface Levier {
  readonly nom: string;
  readonly valeur: (p: ProjectParams) => string;
  /** Le projet au cran suivant, ou `null` s'il n'y en a plus. */
  readonly suivant: (p: ProjectParams) => ProjectParams | null;
}

const audessus = (valeurs: readonly number[], v: number): number | null => valeurs.find((x) => x > v + 1e-9) ?? null;

const EP_PLATINE = [12, 15, 18, 20, 25, 30, 35, 40, 45, 50];
const EP_PIED = [15, 20, 25, 30, 35, 40, 45, 50, 60];
const EP_GOUSSET = [6, 8, 10, 12, 15, 20, 25];
const EP_RAIDISSEUR = [10, 12, 15, 20, 25, 30];
const TIGES = [16, 20, 24, 27, 30];
/** Au-delà de M30, en dernier recours : leur platine et leur massif grossissent avec elles. */
const GROSSES_TIGES = [36, 42, 48];

/** Entraxe de files le plus serré que les poteaux du projet laissent à ce boulon. */
function entraxeMiniAuGenou(p: ProjectParams, bolt: BoltSpec): number {
  const poteaux = profilsEmployes(p, 'poteau').map(findProfile).filter((x) => x?.shape === 'I');
  return Math.max(0, ...poteaux.map((po) => entraxeSurSemelle(po as { tw: number; r: number }, bolt)));
}

/** Leviers d'une platine d'about : files, rangées, diamètre, classe, épaisseur. */
function leviersPlatine(cle: 'rafterToColumn' | 'ridge' | 'splice', ou: string): Record<'files' | 'rangees' | 'diametre' | 'classe' | 'epaisseur' | 'soudure', Levier> {
  const ep = (p: ProjectParams): EndPlateParams => p.connections[cle];
  const poser = (p: ProjectParams, e: EndPlateParams): ProjectParams => ({ ...p, connections: { ...p.connections, [cle]: e } });
  return {
    /*
     * Rapprocher les files de l'âme ne coûte rien et raidit tout ce qui plie sous
     * la traction des boulons. Le congé du poteau, où s'assoit la rondelle, borne.
     */
    files: {
      nom: `entraxe des files de boulons — ${ou}`,
      valeur: (p) => `${ep(p).gauge} mm`,
      suivant: (p) => {
        const mini = entraxeMiniAuGenou(p, ep(p).bolt);
        return ep(p).gauge > mini ? poser(p, { ...ep(p), gauge: Math.max(mini, ep(p).gauge - 10) }) : null;
      },
    },
    rangees: {
      nom: `rangées de boulons — ${ou}`,
      valeur: (p) => String(ep(p).rows),
      suivant: (p) => (ep(p).rows < 10 ? poser(p, { ...ep(p), rows: ep(p).rows + 1 }) : null),
    },
    diametre: {
      nom: `diamètre des boulons — ${ou}`,
      valeur: (p) => `M${ep(p).bolt.d}`,
      suivant: (p) => {
        const d = audessus(BOLT_DIAMETERS, ep(p).bolt.d) as EndPlateParams['bolt']['d'] | null;
        if (!d) return null;
        const bolt = { ...ep(p).bolt, d };
        // Une rondelle plus large repousse les files, si elles serraient déjà le congé.
        const gauge = cle === 'rafterToColumn' ? Math.max(ep(p).gauge, entraxeMiniAuGenou(p, bolt)) : ep(p).gauge;
        return poser(p, { ...ep(p), bolt, gauge });
      },
    },
    classe: {
      nom: `classe des boulons — ${ou}`,
      valeur: (p) => ep(p).bolt.cls,
      suivant: (p) => (ep(p).bolt.cls === '8.8' ? poser(p, { ...ep(p), bolt: { ...ep(p).bolt, cls: '10.9' } }) : null),
    },
    soudure: {
      nom: `soudure des semelles — ${ou}`,
      valeur: (p) => (ep(p).soudureSemelles === 'pleine-penetration' ? 'pleine pénétration' : 'cordons d’angle'),
      suivant: (p) => (ep(p).soudureSemelles === 'angle' ? poser(p, { ...ep(p), soudureSemelles: 'pleine-penetration' }) : null),
    },
    epaisseur: {
      nom: `épaisseur de platine — ${ou}`,
      valeur: (p) => `${ep(p).thickness} mm`,
      suivant: (p) => {
        const t = audessus(EP_PLATINE, ep(p).thickness);
        return t ? poser(p, { ...ep(p), thickness: t }) : null;
      },
    },
  };
}

/** Raidisseurs du poteau et plat qui le ferme en tête : les poser, puis les épaissir ensemble. */
const RAIDISSEUR = {
  bas: poserRaidisseur('bas', 'raidisseurs du poteau au droit du jarret', (p) => p.connections.raidisseurs.bas, ['aucun', 'soudés']),
  // Une panne qui se pose sur le poteau l'a déjà fermé.
  haut: poserRaidisseur('haut', 'plat de fermeture en tête du poteau', teteFermee, ['aucun', 'soudé']),
  epaisseur: {
    nom: 'épaisseur des raidisseurs et du plat de fermeture du poteau',
    valeur: (p: ProjectParams) => `${p.connections.raidisseurs.epaisseur} mm`,
    suivant: (p: ProjectParams) => {
      const { raidisseurs } = p.connections;
      const epaisseur = audessus(EP_RAIDISSEUR, raidisseurs.epaisseur);
      return (raidisseurs.bas || teteFermee(p)) && epaisseur
        ? { ...p, connections: { ...p.connections, raidisseurs: { ...raidisseurs, epaisseur } } }
        : null;
    },
  },
} satisfies Record<string, Levier>;

function poserRaidisseur(niveau: 'bas' | 'haut', nom: string, pose: (p: ProjectParams) => boolean, [sans, avec]: readonly [string, string]): Levier {
  return {
    nom,
    valeur: (p) => (pose(p) ? avec : sans),
    suivant: (p) =>
      pose(p) ? null : { ...p, connections: { ...p.connections, raidisseurs: { ...p.connections.raidisseurs, [niveau]: true } } },
  };
}

const pied = (champ: 'thickness' | 'anchorDiameter' | 'anchorCount' | 'length' | 'width', nom: string, valeurs: (v: number) => number | null, unite: string): Levier => ({
  nom,
  valeur: (p) => `${p.connections.columnBase[champ]}${unite}`,
  suivant: (p) => {
    const v = valeurs(p.connections.columnBase[champ]);
    return v === null ? null : { ...p, connections: { ...p.connections, columnBase: { ...p.connections.columnBase, [champ]: v } } };
  },
});

const DIAMETRE_DES_TIGES = 'diamètre des tiges d’ancrage';

const PIED = {
  epaisseur: pied('thickness', 'épaisseur de la platine de pied', (v) => audessus(EP_PIED, v), ' mm'),
  tiges: pied('anchorDiameter', DIAMETRE_DES_TIGES, (v) => audessus(TIGES, v), ' mm'),
  grossesTiges: pied('anchorDiameter', DIAMETRE_DES_TIGES, (v) => audessus(GROSSES_TIGES, v), ' mm'),
  nombre: pied('anchorCount', 'nombre de tiges d’ancrage', (v) => (v < 8 ? v + 2 : null), ''),
  longueur: pied('length', 'longueur de la platine de pied', (v) => (v < 1200 ? v + 50 : null), ' mm'),
  largeur: pied('width', 'largeur de la platine de pied', (v) => (v < 800 ? v + 50 : null), ' mm'),
  /*
   * Classe des tiges : 4.6 → 5.6 → 8.8. Le cran qui reste quand le diamètre est
   * au plus fort. Ajouter des tiges, lui, n'aide pas la traction : une rangée
   * de plus se place au milieu de la platine, que le calcul ne compte pas.
   */
  classe: {
    nom: 'classe des tiges d’ancrage',
    valeur: (p) => p.connections.columnBase.anchorClass,
    suivant: (p) => {
      const i = CLASSES_TIGE.indexOf(p.connections.columnBase.anchorClass);
      const c = i >= 0 ? CLASSES_TIGE[i + 1] : undefined;
      return c ? { ...p, connections: { ...p.connections, columnBase: { ...p.connections.columnBase, anchorClass: c } } } : null;
    },
  } satisfies Levier,
};

const GOUSSET = {
  epaisseur: {
    nom: 'épaisseur des goussets et plats de contreventement',
    valeur: (p: ProjectParams) => `${p.connections.gusset.thickness} mm`,
    suivant: (p: ProjectParams) => {
      const t = audessus(EP_GOUSSET, p.connections.gusset.thickness);
      return t ? { ...p, connections: { ...p.connections, gusset: { ...p.connections.gusset, thickness: t } } } : null;
    },
  },
  diametre: {
    nom: 'diamètre des boulons de goussets',
    valeur: (p: ProjectParams) => `M${p.connections.gusset.bolt.d}`,
    suivant: (p: ProjectParams) => {
      const d = audessus(BOLT_DIAMETERS, p.connections.gusset.bolt.d) as EndPlateParams['bolt']['d'] | null;
      return d ? { ...p, connections: { ...p.connections, gusset: { ...p.connections.gusset, bolt: { ...p.connections.gusset.bolt, d } } } } : null;
    },
  },
  classe: {
    nom: 'classe des boulons de goussets',
    valeur: (p: ProjectParams) => p.connections.gusset.bolt.cls,
    suivant: (p: ProjectParams) =>
      p.connections.gusset.bolt.cls === '8.8'
        ? { ...p, connections: { ...p.connections, gusset: { ...p.connections.gusset, bolt: { ...p.connections.gusset.bolt, cls: '10.9' as const } } } }
        : null,
  },
} satisfies Record<string, Levier>;

const COURSE: Levier = {
  nom: 'course des oblongs de tête de potelet',
  valeur: (p) => `±${p.secondary.gablePosts.courseTete} mm`,
  suivant: (p) => {
    const c = p.secondary.gablePosts.courseTete;
    return c < 100 ? { ...p, secondary: { ...p.secondary, gablePosts: { ...p.secondary.gablePosts, courseTete: c + 10 } } } : null;
  },
};

/** Le profil du tube de contreventement d'un repère, un cran plus fort dans sa famille. */
function leviersTube(p: ProjectParams, model: StructuralModel, repere: string): Levier[] {
  const barre = model.members.find((m) => m.mark === repere);
  const poste = barre ? postesActifs(p).find((x) => x.concerne(barre)) : undefined;
  if (!poste) return [];
  return [
    {
      nom: `profil — ${poste.libelle.toLowerCase()}`,
      valeur: (q) => poste.profil(q),
      suivant: (q) => {
        const actuel = poste.profil(q);
        const famille = getProfile(actuel).family;
        const liste = candidats(poste).filter((id) => getProfile(id).family === famille);
        const suivant = liste[liste.indexOf(actuel) + 1];
        return suivant ? poste.poser(q, suivant) : null;
      },
    },
  ];
}

/** Les platines d'about, par assemblage : le réglage qui les tient, et leur nom. */
const PLATINES: Readonly<Record<string, readonly ['rafterToColumn' | 'ridge' | 'splice', string]>> = {
  genou: ['rafterToColumn', 'genou'],
  faitage: ['ridge', 'faîtage'],
  raccord: ['splice', 'joint de traverse'],
};

/** Les réglages qui corrigent le mode de ruine gouvernant, du plus économique au plus lourd. */
function leviersPour(a: AssemblageCheck, p: ProjectParams, model: StructuralModel): Levier[] {
  const g = a.gouverne;
  const platine = PLATINES[a.id];
  if (platine) {
    const l = leviersPlatine(...platine);
    // Le cordon du plat de fermeture, lui, ne suit pas son épaisseur : une seule passe, par-dessous.
    if (g.includes('raidisseur') || g.startsWith('élancement')) return [RAIDISSEUR.epaisseur];
    // Ce que le poteau ne reprend pas : ses raidisseurs, au niveau qui en manque.
    // Celui des deux qui n'y peut rien ne fait pas baisser le taux, et n'est pas gardé.
    if (g.includes('l’âme du poteau')) return [RAIDISSEUR.bas, RAIDISSEUR.haut, RAIDISSEUR.epaisseur];
    if (g.startsWith('moment')) {
      const duPoteau = g.includes('du poteau');
      return [...(a.id === 'genou' ? [l.files] : []), ...(duPoteau ? [RAIDISSEUR.haut, RAIDISSEUR.bas] : []), l.rangees, l.diametre, l.classe, l.epaisseur];
    }
    if (g.startsWith('compression de la semelle')) return [];
    if (g.includes('platine d’about')) return [l.epaisseur, l.diametre];
    // La gorge suit la plus mince des deux tôles : la platine si elle l'est, sinon
    // la semelle — que seule la pleine pénétration dépasse.
    if (g.startsWith('cordon de semelle')) return [l.epaisseur, l.soudure];
    if (g.startsWith('cordon') || g.startsWith('soudure')) return [];
    return [l.diametre, l.classe, l.rangees];
  }
  if (a.id === 'pied') {
    if (g.startsWith('flexion')) return [PIED.epaisseur];
    if (g.startsWith('pression sur béton')) return [PIED.longueur, PIED.largeur];
    // Traction ou cisaillement des tiges : leur diamètre, leur classe, le bras de levier
    // de la platine, leur nombre (qui soulage le cisaillement), et enfin plus gros que M30.
    return [PIED.tiges, PIED.classe, PIED.longueur, PIED.nombre, PIED.grossesTiges];
  }
  if (a.id.startsWith('cv-')) {
    if (g.startsWith('section nette du tube')) return leviersTube(p, model, a.id.slice(3));
    if (g.startsWith('pression diamétrale') || g.startsWith('cordons')) return [GOUSSET.epaisseur, GOUSSET.diametre];
    return [GOUSSET.diametre, GOUSSET.classe];
  }
  if (a.id.startsWith('tete-')) return g.startsWith('course') ? [COURSE] : [];
  return [];
}

/** La voie à suivre quand aucun réglage ne suffit. */
function conseil(a: AssemblageCheck): string {
  const g = a.gouverne;
  if (g.startsWith('cordon') || g.startsWith('soudure')) {
    return 'soudure limitée par l’épaisseur de la pièce soudée : profil plus fort, ou jarret plus haut';
  }
  if (g.startsWith('cisaillement de l’âme du poteau')) {
    return 'jarret plus haut, ou poteau à l’âme plus épaisse (HEA, HEB) ; une doublure d’âme se calcule à part';
  }
  if (g.startsWith('écrasement de l’âme du poteau')) return 'poteau plus fort, ou jarret plus haut';
  if (g.startsWith('compression de la semelle')) {
    return `${a.id === 'raccord' ? 'déplacer le joint là où la traverse fléchit moins' : 'jarret plus haut'}, ou traverse plus forte : sa semelle comprimée est à bout`;
  }
  if (a.id === 'genou' && g.includes('du poteau')) return 'poteau à semelle plus épaisse, ou jarret plus haut';
  if (a.id.startsWith('tete-')) return 'raidir la traverse de pignon ou revoir l’attache de tête';
  if (a.id === 'pied') return 'massif et ancrage à concevoir avec le bureau d’études béton';
  return 'assemblage à reprendre à la main : aucun réglage disponible ne suffit';
}

export function dimensionnerAssemblages(depart: ProjectParams, cible = 1, maxEssais = 80): PropositionAssemblages {
  let evaluations = 0;
  const evaluer = (p: ProjectParams): { model: StructuralModel; parId: Map<string, AssemblageCheck> } => {
    evaluations += 1;
    const model = buildProject(p);
    return { model, parId: new Map(runChecks(p, model).assemblages.map((a) => [a.id, a])) };
  };

  let projet = depart;
  let etat = evaluer(projet);
  const initial = etat.parId;
  const insolubles = new Map<string, AssemblageCheck>();
  const traces = new Map<string, { levier: Levier; ids: Set<string> }>();

  for (let essai = 0; essai < maxEssais; essai++) {
    const pire = [...etat.parId.values()].filter((a) => a.ratio > cible && !insolubles.has(a.id)).sort((x, y) => y.ratio - x.ratio)[0];
    if (!pire) break;
    let garde = false;
    for (const levier of leviersPour(pire, projet, etat.model)) {
      const candidat = levier.suivant(projet);
      if (!candidat || !isValid(validateProject(candidat))) continue;
      const e = evaluer(candidat);
      const apres = e.parId.get(pire.id);
      if (!apres || apres.ratio >= pire.ratio - 1e-3) continue;
      // Un réglage partagé ne doit faire dépasser aucun autre assemblage.
      const degrade = [...e.parId.values()].some(
        (a) => a.id !== pire.id && a.ratio > cible && a.ratio > (etat.parId.get(a.id)?.ratio ?? 0) + 1e-3,
      );
      if (degrade) continue;
      const t = traces.get(levier.nom) ?? { levier, ids: new Set<string>() };
      t.ids.add(pire.id);
      traces.set(levier.nom, t);
      projet = candidat;
      etat = e;
      garde = true;
      break;
    }
    if (!garde) insolubles.set(pire.id, pire);
  }

  const libelle = (id: string): string => (etat.parId.get(id) ?? initial.get(id))?.libelle ?? id;
  return {
    projet,
    reglages: [...traces.values()].map(({ levier, ids }) => ({
      reglage: levier.nom,
      avant: levier.valeur(depart),
      apres: levier.valeur(projet),
      assemblages: [...ids].map(libelle),
      tauxAvant: Math.max(...[...ids].map((id) => initial.get(id)?.ratio ?? 0)),
      tauxApres: Math.max(...[...ids].map((id) => etat.parId.get(id)?.ratio ?? 0)),
    })),
    insolubles: [...insolubles.values()].map((a) => {
      const fin = etat.parId.get(a.id) ?? a;
      return { assemblage: fin.libelle, gouverne: fin.gouverne, ratio: fin.ratio, conseil: conseil(fin) };
    }),
    tauxMax: Math.max(0, ...[...etat.parId.values()].map((a) => a.ratio)),
    evaluations,
  };
}
