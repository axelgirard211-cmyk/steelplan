import { getProfile } from '../../catalog/index';
import type { FinitionParams } from '../../model/finition';
import { ligneDeTrace } from '../../model/trusquinage';
import { emprise } from '../geometrie2d';
import { coinLibre, dessinerCadre, fenetreDe, type CartoucheData, type SheetFormat } from '../layout';
import { ECHELLES, SANS_ECHELLE } from '../scale';
import { DrawScene, pt, type Bbox } from '../scene';
import type { Sheet } from '../sheet';
import { dessinerCordons } from './cordons';
import { caseDeCoupe, dessinerCoupe, planDeVues, titreDeCoupe, type Coupe } from './coupes';
import { dessinerVue3D } from './vue3d';
import type { ElementFabrication } from './element';
import { dessinerNomenclature, dessinerNotes } from './fabricationBlocs';
import { dessinerVuesAssemblage } from './fabricationVues';

/**
 * PLAN D'ASSEMBLAGE D'ÉLÉMENT — ce que l'assembleur pointe et soude.
 *
 * ⚠ Il devait tout porter sur une feuille — vues, tôles à plat, nomenclature,
 * gamme — et ne montrait plus rien : un poteau de six mètres au 1:100, six
 * centimètres de papier où goussets, platine et équerres se recouvraient, sous
 * un éventail de symboles de soudure. On ne s'y repérait pas à l'atelier.
 *
 * Il est désormais tracé comme un plan d'atelier :
 *  - VUE DE FACE de l'élément, interrompue là où il n'y a rien à souder, à
 *    l'échelle des pièces qu'il reçoit ; VUE DE DESSUS projetée sous elle, sur le
 *    même alignement, quand des pièces se posent sur la semelle (projection
 *    européenne) ;
 *  - BULLES DE REPÈRE rangées au-dessus de la vue, une par repère ;
 *  - un TRAIT DE COUPE à chaque pièce soudée, et la COUPE correspondante en bas
 *    de planche, à grande échelle : profil tranché, pièce à sa place, cotes
 *    depuis sa ligne de trace, symbole de soudure au joint ;
 *  - la NOMENCLATURE, les SOUDURES pièce par pièce, et les NOTES.
 *
 * Les tôles à plat ont leurs planches de découpe ; la gamme a sa fiche. Chacune
 * à sa place, et la vue de l'élément a toute la sienne.
 */

/** Largeur de la colonne écrite, à droite des vues. */
const LARGEUR_TEXTE = 122;
/** Hauteur gardée aux vues de l'élément, et celle que le bas de planche leur laisse d'abord (mm papier). */
const HAUTEUR_VUES = 104;
const BAS_DE_PLANCHE = 72;
/** Titre et marge au-dessus et au-dessous des cases, marge entre elles ; et le blanc sous les vues de l'élément. */
const HORS_DES_CASES = 7;
const ENTRE_CASES = 2;
const SOUS_LES_VUES = 5;
/** Au-delà du 1:10, les boulons d'une platine se confondent avec l'âme qu'elle cache. */
const DES_COUPES = ECHELLES.filter((d) => d >= 10);
/** Ce qui se lit encore à l'atelier : l'élément entier ; une coupe, qui en deçà du 1:20 ne montre plus de quel côté se soude un gousset. */
const VUE_LISIBLE = 100;
const COUPE_LISIBLE = 20;
/** Quand rien ne s'y lit, la planche passe au format suivant. */
const FORMATS_D_ATELIER: readonly SheetFormat[] = ['A3', 'A2', 'A1'];
/** Hauteur sous laquelle la vue 3D n'a pas sa place dans la colonne écrite (mm papier). */
const POUR_LA_VUE_3D = 45;

export interface FabricationOptions {
  readonly format?: SheetFormat;
  readonly page: number;
  readonly total: number;
  readonly meta: CartoucheData['meta'];
  /** Traitement de surface du projet : il figure aux notes. */
  readonly finition: FinitionParams;
  /** Pièces posées ou redessinées à la main : chacune a sa coupe. */
  readonly aLaMain?: ReadonlySet<string>;
}

/** Une case du bas de planche : la coupe qu'elle montre, et son nom. */
interface Case {
  readonly c: Coupe;
  readonly titre: string;
}

interface Partage {
  readonly largeurs: readonly number[];
  readonly hauteur: number;
  /** Celle de la coupe la plus réduite. */
  readonly echelle: number;
}

/**
 * Largeur des cases, et hauteur qu'elles demandent : chaque coupe au 1:10 si la place
 * libre le permet, la plus large réduite la première quand elles ne tiennent pas de front.
 *
 * ⚠ Des cases égales laissaient dix-sept millimètres à la platine de pied d'un HEA 500 :
 * elle sortait au 1:50, à côté d'un raidisseur qui n'emplissait pas la sienne. Et la plus
 * large réduite deux fois y tombait aussi, à côté de trois autres restées au 1:10 :
 * chacune cède un cran avant qu'aucune n'en cède un second.
 */
function partager(e: ElementFabrication, coupes: readonly Case[], largeur: number, hauteur: number): Partage {
  const place = ({ c, titre }: Case, d: number): { largeur: number; hauteur: number } => {
    const k = caseDeCoupe(e, c, d, titre);
    return { largeur: k.largeur + ENTRE_CASES, hauteur: k.hauteur };
  };
  const derniere = DES_COUPES.length - 1;
  const rangs = coupes.map((c) => DES_COUPES.findIndex((d, i) => i === derniere || place(c, d).hauteur <= hauteur));
  const egale = largeur / Math.max(coupes.length, 3);
  for (;;) {
    const places = coupes.map((c, i) => place(c, DES_COUPES[rangs[i] as number] as number));
    const reste = largeur - places.reduce((t, k) => t + k.largeur, 0);
    const cran = Math.min(...rangs);
    const plusLarge = places.reduce((a, k, i) => (rangs[i] === cran && (a < 0 || k.largeur > (places[a] as typeof k).largeur) ? i : a), -1);
    if (reste < 0 && cran < derniere) {
      rangs[plusLarge] = cran + 1;
      continue;
    }
    return {
      largeurs: places.map((k) => (reste < 0 || places.every((x) => x.largeur <= egale) ? egale : k.largeur + reste / Math.max(coupes.length, 3))),
      hauteur: Math.min(hauteur, Math.max(...places.map((k) => k.hauteur))),
      echelle: Math.max(...rangs.map((r) => DES_COUPES[r] as number)),
    };
  }
}

/**
 * ⚠ L'A3 du dossier, sauf quand rien ne s'y lit : une traverse de vingt-cinq mètres y sortait
 * au 1:200, et cinq goussets ajoutés à la main serraient leurs coupes au 1:50.
 */
export function sheetFabrication(e: ElementFabrication, opts: FabricationOptions): Sheet {
  if (opts.format) return tracer(e, opts, opts.format).planche;
  let retenue: Trace | null = null;
  for (const format of FORMATS_D_ATELIER) {
    if (retenue && retenue.reduction <= 1) break;
    const essai = tracer(e, opts, format);
    if (!retenue || essai.reduction < retenue.reduction) retenue = essai;
  }
  return (retenue as Trace).planche;
}

interface Trace {
  readonly planche: Sheet;
  /** De combien la vue ou la coupe la moins lisible passe la limite : 1 ou moins, tout se lit. */
  readonly reduction: number;
}

function tracer(e: ElementFabrication, opts: FabricationOptions, format: SheetFormat): Trace {
  const m = e.membre;
  const profil = getProfile(m.profileId);
  const fenetre = fenetreDe(format);
  const s = new DrawScene();
  const xTexte = fenetre.max.x - LARGEUR_TEXTE;
  const droite = xTexte - 6;

  /*
   * --- En bas : la vue de l'about d'origine à GAUCHE, sous lui ; les coupes
   * nécessaires au milieu ; la vue de l'about d'extrémité à DROITE, sous lui.
   * On regarde sous une extrémité pour voir sa vue de bout.
   */
  const plan = planDeVues(e, opts.aLaMain);
  const cases: Case[] = [
    ...(plan.gauche
      ? [{ c: plan.gauche, titre: `VUE ${plan.gauche.lettre} — ${plan.deuxBouts ? 'aux deux abouts' : 'about d’origine'}` }]
      : []),
    ...plan.coupes.map((c) => ({ c, titre: titreDeCoupe(c) })),
    ...(plan.droite ? [{ c: plan.droite, titre: `VUE ${plan.droite.lettre} — about d’extrémité` }] : []),
  ];
  /*
   * ⚠ Les vues de l'élément d'abord : ce qu'elles laissent libre agrandit celles du
   * bas. Le bas de planche avait une hauteur fixe, et une platine d'un mètre sortait au
   * 1:50, quatorze boulons sur deux centimètres, sous cinq centimètres de blanc.
   */
  const auMoins = cases.length > 0 ? Math.min(BAS_DE_PLANCHE, fenetre.max.y - fenetre.min.y - HAUTEUR_VUES - 4) : 0;
  // Une feuille plus grande laisse voir plus de pièces, pas un poteau au 1:2 : les vues gardent la hauteur d'un A3.
  const a3 = fenetreDe('A3');
  const basDesVues = Math.max(fenetre.min.y + auMoins + 4, fenetre.max.y - (a3.max.y - a3.min.y));
  const { echelle, raccourci } = dessinerVuesAssemblage(s, e, { min: pt(fenetre.min.x, basDesVues), max: pt(droite, fenetre.max.y) }, plan);
  const sousLesVues = emprise(s.entities).min.y;
  let desCoupes = 1;

  const ecrit = s.length;
  const bas = dessinerNomenclature(s, e, { min: pt(xTexte, fenetre.min.y), max: fenetre.max });
  const sousCordons = dessinerCordons(s, e, { min: pt(xTexte, fenetre.min.y), max: pt(fenetre.max.x, bas - 3) });
  const sousNotes = dessinerNotes(s, e, opts.finition, { min: pt(xTexte, fenetre.min.y), max: pt(fenetre.max.x, sousCordons - 3) });
  s.vue(ecrit, SANS_ECHELLE);

  // Le bas de la colonne écrite, et sa vue 3D : à elle, sauf si les coupes prennent toute la largeur.
  let piedDesNotes = fenetre.min.y;
  let zone3D: Bbox | null = sousNotes - fenetre.min.y >= POUR_LA_VUE_3D ? { min: pt(xTexte, fenetre.min.y + 2), max: pt(fenetre.max.x, sousNotes - 2) } : null;
  if (cases.length > 0) {
    const libre = sousLesVues - fenetre.min.y - SOUS_LES_VUES - HORS_DES_CASES;
    let partage = partager(e, cases, droite - fenetre.min.x, libre);
    let hBas = Math.max(auMoins, partage.hauteur + HORS_DES_CASES);
    let xDroite = droite;
    /*
     * ⚠ Cinq coupes ne tiennent pas de front sous les vues : elles tombaient au 1:100, leurs
     * titres l'un sur l'autre. Elles passent alors sous les notes aussi, et la vue 3D, qui
     * ne se mesure pas, leur laisse la place : elle va dans le coin, à côté du cartouche.
     */
    if (partage.echelle > COUPE_LISIBLE) {
      const enTravers = partager(e, cases, fenetre.max.x - fenetre.min.x, Math.min(libre, sousNotes - fenetre.min.y - ENTRE_CASES - HORS_DES_CASES));
      if (enTravers.echelle < partage.echelle) {
        partage = enTravers;
        hBas = enTravers.hauteur + HORS_DES_CASES;
        xDroite = fenetre.max.x;
        piedDesNotes = fenetre.min.y + hBas + 4;
        zone3D = coinLibre(format);
      }
    }
    desCoupes = partage.echelle;
    s.texte(pt(fenetre.min.x, fenetre.min.y + hBas - 2.4), `VUES DE BOUT ET COUPES — cotes depuis ${ligneDeTrace(profil).nom}`, {
      hauteur: 2.4,
      gras: true,
    });
    s.ligne(pt(fenetre.min.x, fenetre.min.y + hBas + 1.5), pt(xDroite, fenetre.min.y + hBas + 1.5), 'cotation');
    let x = fenetre.min.x;
    for (const [i, { c, titre }] of cases.entries()) {
      const largeur = partage.largeurs[i] as number;
      // Une vue de bout seule se place sous SON extrémité, pas au milieu.
      const x0 = c === plan.droite ? xDroite - largeur : x;
      dessinerCoupe(s, e, c, { min: pt(x0 + ENTRE_CASES / 2, fenetre.min.y + 1), max: pt(x0 + largeur - ENTRE_CASES / 2, fenetre.min.y + hBas - 6) }, { titre });
      if (i > 0) s.ligne(pt(x0, fenetre.min.y + 4), pt(x0, fenetre.min.y + hBas - 8), 'contour-fin');
      x += largeur;
    }
  }

  // La pièce en 3D : pour la reconnaître, pas pour la mesurer.
  if (zone3D) dessinerVue3D(s, e, zone3D, raccourci);
  // La colonne écrite est séparée des vues par un filet : sans lui, les titres
  // des blocs se lisent comme des légendes du dessin voisin.
  s.ligne(pt(xTexte - 3, piedDesNotes), pt(xTexte - 3, fenetre.max.y), 'cotation');

  // ⚠ Le repère d'ASSEMBLAGE, celui qu'on peint sur la pièce finie — et non
  // celui de la barre, que partagent la traverse de gauche et celle de droite.
  const titre = `Assemblage ${e.repere} — ${profil.id} (${e.quantite} pièce${e.quantite > 1 ? 's' : ''})`;
  dessinerCadre(s, format, { meta: opts.meta, titre, echelle, page: opts.page, total: opts.total });

  return {
    planche: { id: `fabrication-${e.repere}`, kind: 'fabrication', titre: `Assemblage ${e.repere}`, format, echelle, scene: s },
    reduction: Math.max(echelle / VUE_LISIBLE, desCoupes / COUPE_LISIBLE),
  };
}
