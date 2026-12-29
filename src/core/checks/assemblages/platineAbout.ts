import { decimal } from '../../math/nombre';
import { getGrade, getProfile } from '../../catalog/index';
import type { IProfile, SteelGradeId } from '../../catalog/types';
import { grilleDePlatine } from '../../geometry/holes';
import { hauteurDroite, type RaidisseurDeNiveau } from '../../geometry/raidisseur';
import { cordonsDePlatine, gorgeUsuelle } from '../../geometry/weld';
import { minEdgeDistance, type EndPlateParams } from '../../model/connections';
import { designationBoulon, fbRd, fvRd } from '../boulons';
import { GAMMA_M0 } from '../section';
import { tauxCordon } from '../soudures';
import {
  ameComprimee,
  ameTendue,
  apportDuRaidisseur,
  contactDuRaidisseur,
  elancementDuRaidisseur,
  panneauCisaille,
  semelleComprimee,
  type AppuiComprime,
} from './composantes';
import type { EffortsAssemblage } from './efforts';
import {
  longueursDuGroupe,
  momentDesRangees,
  rangeesMobilisees,
  rangeesTendues,
  toleFlechie,
  type ComposantTendu,
  type LongueursEfficaces,
  type Rangee,
} from './rangees';
import { assembler, verif, type AssemblageCheck, type VerifAssemblage } from './types';

/**
 * PLATINE D'ABOUT BOULONNÉE — genou traverse-poteau, faîtage.
 *
 * ⚠ La géométrie n'est pas redécrite ici : elle est RELUE du même générateur qui
 * dessine la platine et perce le poteau (`grilleDePlatine`, `raidisseurDuPoteau`,
 * `platDeFermeture`).
 * Recalculer les positions de boulons à côté aurait laissé le calcul et le plan
 * diverger au premier changement de pince — et c'est le plan qui part en atelier.
 *
 * La méthode est celle des composants (EN 1993-1-8 § 6.2) : des rangées de
 * boulons tendues équilibrent une semelle comprimée. Au genou, tout l'effort
 * passe ensuite dans le poteau : sa semelle fléchie, son âme tirée, écrasée et
 * cisaillée sont vérifiées avec la platine, et non plus laissées au lecteur.
 *
 * ⚠ Le SIGNE du moment compte. Sous la neige, le haut de la platine est tendu et
 * le jarret comprimé ; sous un vent de soulèvement c'est l'inverse, et la
 * compression arrive en tête d'un poteau qui s'arrête là. Les deux sens ont
 * chacun leurs rangées, leur centre de compression et leurs résistances.
 */

export interface PoteauDuGenou {
  readonly profil: IProfile;
  readonly nuance: SteelGradeId;
  /** Le plat qui le ferme en tête. */
  readonly haut?: RaidisseurDeNiveau;
  /** Ses raidisseurs en pied de genou. */
  readonly bas?: RaidisseurDeNiveau;
}

export interface ContextePlatine {
  readonly id: string;
  readonly libelle: string;
  readonly ep: EndPlateParams;
  /** Hauteur VERTICALE entre le dessus et le dessous des semelles assemblées (mm). */
  readonly hauteurAssemblage: number;
  /** Largeur de la semelle qui reçoit la platine : elle en fixe la largeur (mm). */
  readonly largeurPorteur: number;
  /** Profil de la barre qui porte la platine soudée. */
  readonly profilBarre: string;
  readonly nuance: SteelGradeId;
  /** Semelles derrière la platine, depuis le haut (voir `semellesDerrierePlatine`). */
  readonly semelles: readonly (readonly [number, number])[];
  /** Profondeur mini de la première rangée, sous le plat qui ferme le poteau (mm). */
  readonly premiereRangee?: number;
  /** Profondeur de l'axe de la barre sous le haut de l'assemblage (mm). */
  readonly axe: number;
  /** Cosinus de l'inclinaison des semelles extrêmes : la traverse en haut, son jarret en bas. */
  readonly cosinus: { readonly haut: number; readonly bas: number };
  /** La semelle basse est-elle celle d'un jarret ? */
  readonly jarret: boolean;
  /** Le poteau, au genou ; absent au faîtage, où deux platines se font face. */
  readonly poteau?: PoteauDuGenou;
}

/** Ce que tient l'assemblage dans UN sens de flexion : tout ce qui ne dépend pas des efforts. */
interface Sens {
  readonly rangees: readonly Rangee[];
  readonly mRd: number;
  /** Bras de levier de l'axe de la barre jusqu'au centre de compression (mm). */
  readonly brasAxe: number;
  readonly semelle: number;
  readonly panneau: number | null;
  readonly appui: AppuiComprime;
  readonly raidisseur: RaidisseurDeNiveau | undefined;
}

/** Les efforts d'une combinaison, et ce qu'il faut en dire. */
export interface CasDePlatine extends EffortsAssemblage {
  readonly lieu?: string;
  readonly poteau?: { readonly n: number; readonly m: number };
  /** Ce que le calcul donnait, quand un minimum de la norme prend sa place (N·mm, N). */
  readonly calcule?: { readonly m?: number; readonly v?: number };
}

/** Vérificateur d'une platine : ses résistances sont établies une fois pour toutes les combinaisons. */
export interface VerificateurDePlatine {
  readonly verifier: (e: CasDePlatine) => AssemblageCheck;
  /** Traction que tient, seule, la rangée voisine de chacune des deux semelles extrêmes (N). */
  readonly rangeesDeRive: readonly [haut: number, bas: number];
}

export function platineAbout(c: ContextePlatine): VerificateurDePlatine {
  const barre = getProfile(c.profilBarre);
  const enI = barre.shape === 'I' || barre.shape === 'U';
  const tw = enI ? barre.tw : barre.h / 10;
  const tf = enI ? barre.tf : barre.h / 10;
  const cordons = cordonsDePlatine(c.ep.thickness, tf, tw, c.ep.soudureSemelles);
  const grille = grilleDePlatine({ ...c.ep, hauteurUtile: c.hauteurAssemblage, semelles: c.semelles, premiere: c.premiereRangee ?? 0 });
  const profondeurs = [...new Set(grille.map((g) => c.hauteurAssemblage / 2 - g.z))].sort((a, b) => a - b);
  const haut = resistances(c, 'haut', profondeurs, tw, tf, cordons.semelle);
  const bas = resistances(c, 'bas', profondeurs, tw, tf, cordons.semelle);
  return {
    verifier: (e) => lignes(c, e, e.m >= 0 ? haut : bas, e.m >= 0 ? 'haut' : 'bas', profondeurs, { tf, cordons }),
    rangeesDeRive: [haut.rangees[0]?.ftRd ?? 0, bas.rangees[0]?.ftRd ?? 0],
  };
}

/* ------------------------------------------------------------------ */
/* Résistances                                                         */
/* ------------------------------------------------------------------ */

/**
 * Résistances quand le `tendu` est en traction. Les rangées sont rangées à partir
 * du côté tendu, la plus éloignée de la compression en premier.
 */
function resistances(
  c: ContextePlatine,
  tendu: 'haut' | 'bas',
  profondeurs: readonly number[],
  tw: number,
  tf: number,
  semelle: { readonly type: string; readonly gorge: number },
): Sens {
  const { ep, poteau } = c;
  const H = c.hauteurAssemblage;
  const [premiere, derniere] = [c.semelles[0] ?? [0, 0], c.semelles[c.semelles.length - 1] ?? [H, H]];
  // Centre de compression : à mi-épaisseur de la semelle comprimée (§ 6.2.7.1).
  const comprimee = tendu === 'haut' ? derniere : premiere;
  const centre = (comprimee[0] + comprimee[1]) / 2;
  const d = tendu === 'haut' ? [...profondeurs] : [...profondeurs].reverse();
  const entraxes = (a: number, b: number): number[] => d.slice(a + 1, b + 1).map((x, i) => Math.abs(x - (d[a + i] as number)));
  // Une semelle entre deux rangées les sépare : la platine n'y plastifie pas d'un seul tenant.
  const separe = (i: number): boolean => {
    const [x, y] = [Math.min(d[i] as number, d[i + 1] as number), Math.max(d[i] as number, d[i + 1] as number)];
    return c.semelles.some(([a, b]) => a >= x && b <= y);
  };

  /* --- La platine et l'âme de la barre --------------------------------- */
  const largeur = c.largeurPorteur + 2 * ep.overhang;
  const m = ep.gauge / 2 - tw / 2 - 0.8 * Math.SQRT2 * gorgeUsuelle(ep.thickness, tw);
  const e = largeur / 2 - ep.gauge / 2;
  const eSemelle = poteau ? poteau.profil.b / 2 - ep.gauge / 2 : e;
  const eMini = Math.max(1, Math.min(e, eSemelle));
  const longueurs = (a: number, b: number): LongueursEfficaces => longueursDuGroupe(m, e, entraxes(a, b));
  const fy = getGrade(c.nuance).fy;
  const composants: ComposantTendu[] = [
    toleFlechie({ nom: 'la platine d’about', tp: ep.thickness, nuance: c.nuance, boulon: ep.bolt, m, e, eMini, longueurs, separe }),
    {
      nom: 'l’âme de la traverse',
      groupe: (a, b) => {
        const l = longueurs(a, b);
        return (Math.min(l.circulaire, l.nonCirculaire) * tw * fy) / GAMMA_M0;
      },
      separe,
    },
  ];

  /* --- La semelle et l'âme du poteau ----------------------------------- */
  const raidiHaut = poteau?.haut;
  if (poteau) {
    const po = poteau.profil;
    const mp = ep.gauge / 2 - po.tw / 2 - 0.8 * po.r;
    const dernier = d.length - 1;
    // Tête ouverte, la semelle du poteau s'arrête au ras de la platine : un bord libre.
    const about = (a: number, b: number): number[] => {
      if (raidiHaut) return [];
      const libre = profondeurs[0] as number;
      return [tendu === 'haut' && a === 0 ? libre : Infinity, tendu === 'bas' && b === dernier ? libre : Infinity];
    };
    const duPoteau = (a: number, b: number): LongueursEfficaces => longueursDuGroupe(mp, eSemelle, entraxes(a, b), about(a, b));
    const voisin = tendu === 'haut' ? poteau.haut : poteau.bas;
    composants.push(
      toleFlechie({ nom: 'la semelle du poteau', tp: po.tf, nuance: poteau.nuance, boulon: ep.bolt, m: mp, e: eSemelle, eMini, longueurs: duPoteau }),
      {
        nom: 'l’âme tendue du poteau',
        groupe: (a, b) => {
          const l = duPoteau(a, b);
          return ameTendue(po, poteau.nuance, Math.min(l.circulaire, l.nonCirculaire), a === 0 ? voisin : undefined);
        },
      },
    );
  }

  const rangees = rangeesTendues(
    d.map((x) => (tendu === 'haut' ? centre - x : x - centre)),
    composants,
    ep.bolt,
  );

  /* --- La compression --------------------------------------------------- */
  const cosinus = tendu === 'haut' ? c.cosinus.bas : c.cosinus.haut;
  const barre = getProfile(c.profilBarre);
  const raidisseurs = [poteau?.haut, poteau?.bas].filter((r): r is RaidisseurDeNiveau => r !== undefined);
  return {
    rangees,
    mRd: momentDesRangees(rangees),
    brasAxe: Math.abs(centre - c.axe),
    semelle: barre.shape === 'I' ? semelleComprimee(barre, c.nuance, H, cosinus) : (barre.b * tf * fy * cosinus) / GAMMA_M0,
    panneau: poteau
      ? panneauCisaille(poteau.profil, poteau.nuance, {
          entraxe: Math.abs((derniere[0] + derniere[1] - premiere[0] - premiere[1]) / 2),
          raidisseurs,
        })
      : null,
    appui: {
      tfb: comprimee[1] - comprimee[0],
      gorge: semelle.type === 'bout-a-bout' ? 0 : semelle.gorge,
      epPlatine: ep.thickness,
      // La platine affleure en tête et déborde en pied.
      debord: tendu === 'haut' ? ep.overhang : 0,
      ...(tendu === 'bas' ? { about: centre } : {}),
    },
    raidisseur: tendu === 'haut' ? poteau?.bas : poteau?.haut,
  };
}

/* ------------------------------------------------------------------ */
/* Vérifications sous une combinaison                                   */
/* ------------------------------------------------------------------ */

function lignes(
  c: ContextePlatine,
  e: CasDePlatine,
  s: Sens,
  tendu: 'haut' | 'bas',
  profondeurs: readonly number[],
  soudure: { readonly tf: number; readonly cordons: ReturnType<typeof cordonsDePlatine> },
): AssemblageCheck {
  const { ep, poteau } = c;
  const barre = getProfile(c.profilBarre);
  const nBoulons = profondeurs.length * ep.cols;
  const verifs: VerifAssemblage[] = [];

  /*
   * Équilibre autour du centre de compression : l'effort normal passe par l'axe
   * de la barre, à distance de ce centre. Une compression soulage les boulons et
   * charge d'autant la semelle comprimée ; une traction fait l'inverse.
   */
  const moment = Math.max(0, Math.abs(e.m) + e.n * s.brasAxe);
  const traction = rangeesMobilisees(s.rangees, moment);
  const compression = Math.max(0, traction.somme - e.n);

  const faible = s.rangees[0]?.composant ?? 'la platine d’about';
  verifs.push(verif(`moment, effort normal compris — limité par ${faible}`, moment / 1e6, s.mRd / 1e6, 'kN·m'));

  /* --- Boulons ----------------------------------------------------------- */
  /*
   * ⚠ Un boulon tendu cisaille moins (tableau 3.4) : chaque rangée n'apporte que
   * ce que sa traction lui laisse. Répartir le tranchant sur tous les boulons
   * sans regarder lesquels tirent laisserait passer la platine où chacune des
   * deux vérifications est à 80 %.
   */
  const fv = fvRd(ep.bolt);
  const vRd = s.rangees.reduce((somme, r, i) => {
    const taux = r.ftRd > 0 ? Math.min(1, (traction.efforts[i] ?? 0) / r.ftRd) : 0;
    return somme + ep.cols * fv * (1 - taux / 1.4);
  }, 0);
  verifs.push(verif('cisaillement des boulons, traction déduite', Math.abs(e.v) / 1000, vRd / 1000, 'kN'));
  if (e.n > 0) {
    const nRd = s.rangees.reduce((somme, r) => somme + r.ftRd, 0);
    verifs.push(verif('traction des boulons', e.n / 1000, nRd / 1000, 'kN'));
  }

  /*
   * ⚠ Pression diamétrale sur les DEUX tôles traversées, chacune avec SA pince :
   * la semelle du poteau est plus étroite que la platine, et souvent plus mince —
   * 13,5 mm sur un IPE 400 pour une platine de 20.
   */
  const entraxes = profondeurs.slice(1).map((x, i) => x - (profondeurs[i] as number));
  const pinces = { e1: Math.max(ep.edgeDistance, minEdgeDistance(ep.bolt)), p1: entraxes.length > 0 ? Math.min(...entraxes) : 0, p2: ep.gauge };
  const dernierBoulon = ((ep.cols - 1) * ep.gauge) / 2;
  const tolesTraversees: [string, number, number, SteelGradeId][] = [
    ['platine d’about', ep.thickness, c.largeurPorteur / 2 + ep.overhang - dernierBoulon, c.nuance],
  ];
  if (poteau) tolesTraversees.push(['semelle du poteau', poteau.profil.tf, poteau.profil.b / 2 - dernierBoulon, poteau.nuance]);
  for (const [nom, epaisseur, e2, nuance] of tolesTraversees) {
    verifs.push(
      verif(`pression diamétrale — ${nom}`, Math.abs(e.v) / Math.max(1, nBoulons) / 1000, fbRd(ep.bolt, epaisseur, nuance, { ...pinces, e2 }) / 1000, 'kN'),
    );
  }

  /* --- Compression et poteau ---------------------------------------------- */
  const semelleComprimeeNom = tendu === 'haut' && c.jarret ? 'du jarret' : 'de la traverse';
  verifs.push(verif(`compression de la semelle ${semelleComprimeeNom}`, compression / 1000, s.semelle / 1000, 'kN'));
  if (poteau && s.panneau !== null) verifs.push(...duPoteau(poteau, s, e, tendu, traction.somme, compression));

  /* --- Cordons de la platine ---------------------------------------------- */
  verifs.push(...cordonsDeLaPlatine(c, e, tendu, soudure));

  return assembler({
    id: c.id,
    libelle: c.libelle,
    boulon: `${ep.rows} × ${ep.cols} ${designationBoulon(ep.bolt)}`,
    sollicitations: [
      `M = ${dixieme(Math.abs(e.m) / 1e6)} kN·m${tendu === 'bas' ? ' (fibre basse tendue)' : ''}${auLieuDe(e.calcule?.m, 1e6)}`,
      `V = ${dixieme(Math.abs(e.v) / 1000)} kN${auLieuDe(e.calcule?.v, 1e3)}`,
      `N = ${dixieme(e.n / 1000)} kN`,
      ...(e.lieu ? [e.lieu] : []),
    ].join(' · '),
    combinaison: e.combinaison,
    verifs,
    nonCouvert: [
      ...(c.id === 'genou' && !poteau ? ['semelle et âme du poteau : la méthode ne couvre que les profils en I'] : []),
      ...(c.jarret ? [`déviation de l’effort à la pointe du jarret, dans l’âme de ${barre.id}`] : []),
      ...(ep.cols > 2 ? ['files de boulons extérieures, négligées en traction'] : []),
      'rigidité de l’assemblage : le portique est calculé à nœuds rigides (EN 1993-1-8 § 5.2)',
    ],
  });
}

const dixieme = (v: number): string => decimal(v, 1);

const auLieuDe = (calcule: number | undefined, unite: number): string =>
  calcule === undefined ? '' : `, minimum de la norme (calculé : ${dixieme(Math.abs(calcule) / unite)})`;

/** Panneau d'âme, écrasement de l'âme, raidisseur ou plat de tête du poteau. */
function duPoteau(
  poteau: PoteauDuGenou,
  s: Sens,
  e: { readonly poteau?: { readonly n: number; readonly m: number } },
  tendu: 'haut' | 'bas',
  traction: number,
  compression: number,
): VerifAssemblage[] {
  const po = poteau.profil;
  const out: VerifAssemblage[] = [];
  /*
   * Rien au-dessus du genou : tout l'effort horizontal appliqué en tête descend
   * par l'âme jusqu'à l'autre niveau. C'est la traction des boulons quand le haut
   * est tendu, la compression de la semelle quand il est comprimé.
   */
  const cisaillement = tendu === 'haut' ? traction : compression;
  out.push(verif('cisaillement de l’âme du poteau', cisaillement / 1000, (s.panneau ?? 0) / 1000, 'kN'));

  // Compression longitudinale à la racine du congé, là où l'âme s'écrase. En
  // tête, le poteau s'arrête : il n'y a rien à cumuler.
  const sigma =
    tendu === 'haut' && e.poteau
      ? Math.max(0, -e.poteau.n) / po.A + (Math.abs(e.poteau.m) * hauteurDroite(po)) / 2 / po.Iy
      : 0;
  const ame = ameComprimee(po, poteau.nuance, s.appui, sigma, s.raidisseur);
  out.push(verif(`écrasement de l’âme du poteau${s.raidisseur ? ', raidie' : ''}`, compression / 1000, ame.rd / 1000, 'kN'));

  const r = s.raidisseur;
  if (r) {
    const nom = r.cordons < 2 ? 'du plat de fermeture' : 'du raidisseur';
    const el = elancementDuRaidisseur(r);
    out.push(verif(`élancement ${nom}`, el.ed, el.rd, '—'));
    // Part de l'effort que prend la tôle, au prorata de ce qu'elle peut recevoir au contact.
    const nr = apportDuRaidisseur(r);
    const part = compression * (nr / (nr + ame.ameSeule));
    out.push(verif(`cordons ${nom} a${r.gorge}`, tauxCordon(part, r.cordons * contactDuRaidisseur(r), r.gorge, r.nuance), 1, '—'));
  }
  return out;
}

/**
 * Cordons des semelles et de l'âme sur la platine.
 *
 * ⚠ Le bras de levier est la hauteur de l'ASSEMBLAGE, jarret compris : la semelle
 * haute de la traverse et la semelle basse du jarret. Le prendre sur la seule
 * traverse doublait presque l'effort de semelle d'un genou à jarret — et
 * condamnait son cordon à 1,10 quand il travaillait à 0,55.
 */
function cordonsDeLaPlatine(
  c: ContextePlatine,
  e: EffortsAssemblage,
  tendu: 'haut' | 'bas',
  { tf, cordons }: { readonly tf: number; readonly cordons: ReturnType<typeof cordonsDePlatine> },
): VerifAssemblage[] {
  const barre = getProfile(c.profilBarre);
  const z = Math.max(1, c.hauteurAssemblage - tf);
  const signe = tendu === 'haut' ? 1 : -1;
  const enHaut = (Math.abs(e.m) / z + (signe * e.n) / 2) / c.cosinus.haut;
  const enBas = (Math.abs(e.m) / z - (signe * e.n) / 2) / c.cosinus.bas;
  const bouts: [string, number][] = c.jarret
    ? [['', enHaut], [' du jarret', enBas]]
    : [['', Math.max(enHaut, enBas)]];

  const out: VerifAssemblage[] = [];
  for (const [ou, effort] of bouts) {
    if (cordons.semelle.type === 'bout-a-bout') {
      // Pleine pénétration : la soudure résiste comme la semelle elle-même.
      const nRd = (barre.b * tf * getGrade(c.nuance).fy) / GAMMA_M0;
      out.push(verif(`soudure de semelle${ou} à pleine pénétration`, effort / 1000, nRd / 1000, 'kN'));
    } else {
      out.push(
        verif(`cordon de semelle${ou} a${cordons.semelle.gorge}`, tauxCordon(effort, 2 * barre.b, cordons.semelle.gorge, c.nuance), 1, '—'),
      );
    }
  }
  out.push(
    verif(
      `cordon d’âme a${cordons.ame.gorge}`,
      // Le long de l'âme de la traverse seule : le jarret a ses propres cordons.
      tauxCordon(Math.abs(e.v), 2 * Math.max(1, barre.h - 2 * tf), cordons.ame.gorge, c.nuance),
      1,
      '—',
    ),
  );
  return out;
}
