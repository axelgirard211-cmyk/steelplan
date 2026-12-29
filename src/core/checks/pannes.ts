import type { ActionIntensities, Combination } from '../analysis/loadCases';
import type { StructuralModel } from '../build/types';
import { arrondi, CPI_NEGATIF } from '../climat/vent';
import { ventDeLaFaitiere, ventDesPannes } from '../climat/ventPannes';
import type { Member } from '../geometry/member';
import { decimal } from '../math/nombre';
import { rad2deg } from '../math/tolerance';
import { ridgeY, roofSide } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { panneFaitiere, versantsDePannes, type VersantDePannes } from '../model/versants';
import type { CheckLine } from './types';

/**
 * CE QUE CHAQUE PANNE ET CHAQUE LIERNE PORTENT, LÀ OÙ ELLES SONT POSÉES.
 *
 * ⚠ Une panne prenait la MOYENNE des deux pentes, l'entraxe du versant gauche et le vent de la
 * pente gauche. Sur un toit dissymétrique elle n'était donc celle d'aucun des deux versants, et
 * le même bâtiment regardé de l'autre bout ne donnait pas les mêmes taux.
 *
 * ⚠ La FAÎTIÈRE se vérifiait comme une panne de versant. Elle est posée suivant la bissectrice
 * des deux versants : sous un toit symétrique son poids et la neige ne la couchent pas, et le vent
 * ne lui donne pas la même chose des deux côtés.
 */
export interface ChargeDePanne {
  /** Versant d'une panne courante ou d'une lierne ; `null` au faîtage. */
  readonly versant: VersantDePannes | null;
  /** Inclinaison de la section sur la verticale (rad). */
  readonly alpha: number;
  /** Couverture portée, suivant le rampant (mm). */
  readonly bande: number;
  /** La même en plan (mm) : neige et exploitation sont données par m² de projection. */
  readonly projection: number;
  /** Vents à examiner l'un après l'autre. */
  readonly vents: readonly VentDePanne[];
  /** Les plus forts soulèvement et enfoncement, ramenés au m² de couverture portée (kN/m²). */
  readonly succion: number;
  readonly pression: number;
  /** « versant gauche (5,7°) » quand les deux diffèrent, « faîtière » ; vide sinon. */
  readonly nom: string;
}

/** Vent sur une panne, sans coefficient (N/mm) : suivant l'axe fort, positif vers l'intérieur, et en travers. */
export interface VentDePanne {
  readonly fort: number;
  readonly faible: number;
}

/** Ce qu'il faut connaître des charges de vent. */
type Vent = Pick<ActionIntensities, 'qp' | 'wMur' | 'wToit'>;

/**
 * Pression de pointe (kN/m²) dont se déduit la poussée sur la toiture.
 *
 * En saisie manuelle elle n'est pas connue : on la déduit de la pression de façade saisie,
 * qp·(cpe,D − cpi), en prenant cpe,D = 0,7 — la plus petite valeur du tableau 7.1 —, ce qui la
 * MAJORE. Prendre la pression de façade elle-même aurait triplé la pression d'une toiture
 * faiblement pentue. La dépression, elle, est celle qu'on a saisie.
 */
const pointe = (q: Vent): number => (q.qp > 0 ? q.qp : q.wMur / (0.7 - CPI_NEGATIF));

/**
 * Pour chaque repère de panne ou de lierne, ce que reçoivent les pièces qui le portent. Un toit
 * symétrique n'a qu'un versant à examiner : le second donnerait les mêmes nombres.
 *
 * La PRESSION descendante vaut qp × (cpe,10 positif de la panne la plus pressée − cpi), avec
 * cpi = −0,3 (EN 1991-1-4 § 7.2.9) : la dépression intérieure tire la couverture vers le bas, si
 * bien qu'il y a une pression nette même sur une toiture presque plate (cpe = 0).
 */
export function chargesDesPannes(p: ProjectParams, model: StructuralModel, q: Vent): ReadonlyMap<string, readonly ChargeDePanne[]> {
  const out = new Map<string, readonly ChargeDePanne[]>();
  if (model.spacings.purlins <= 0) return out;
  const vent = ventDesPannes(p);
  const tous = versantsDePannes(p).map((versant, i): ChargeDePanne => {
    const { alpha, bande } = versant;
    const succion = q.qp > 0 ? arrondi(-q.qp * (vent[i]?.succion ?? 0)) : q.wToit;
    const pression = pointe(q) * (vent[i]?.pression ?? 0);
    const vents = [-succion, pression].map((w) => ({ fort: (w * bande) / 1000, faible: 0 }));
    return { versant, alpha, bande, projection: bande * Math.cos(alpha), vents, succion, pression, nom: '' };
  });
  const [g, d] = tous;
  const deux = g && d && Math.abs(g.alpha - d.alpha) > 1e-9;
  const versants = deux
    ? tous.map((v) => ({ ...v, nom: `versant ${v.versant?.cote === 'gauche' ? 'gauche' : 'droit'} (${decimal(rad2deg(v.alpha), 1)}°)` }))
    : tous.slice(0, 1);
  const faitiere = chargeDeLaFaitiere(p, q);

  const auFaitage = pannesAuFaitage(p);
  for (const m of model.members) {
    if (m.role !== 'panne' && m.role !== 'lierne') continue;
    const y = (m.start.y + m.end.y) / 2;
    const ici =
      faitiere && m.role === 'panne' && auFaitage(m)
        ? [faitiere]
        : versants.filter((v) => !deux || roofSide(p.grid, y) === v.versant?.cote);
    const deja = out.get(m.mark) ?? [];
    if (ici.some((v) => !deja.includes(v))) out.set(m.mark, [...new Set([...deja, ...ici])]);
  }
  return out;
}

/** Une panne à moins d'un quart d'entraxe du sommet tient les deux versants, que la main l'ait déplacée ou non. */
export function pannesAuFaitage(p: ProjectParams): (m: Member) => boolean {
  if (p.grid.roofType === 'monopente') return () => false;
  const [sommet, pres] = [ridgeY(p.grid), Math.min(...versantsDePannes(p).map((v) => v.entraxe)) / 4];
  return (m) => Math.abs((m.start.y + m.end.y) / 2 - sommet) < pres;
}

/**
 * La faîtière : un demi-entraxe de chaque versant, chacun poussé ou tiré suivant sa propre normale.
 *
 * Avec elle, les deux normales font le même angle β, la demi-somme des pentes. Les composantes
 * s'ajoutent sur l'axe fort (cos β) et s'opposent sur l'axe faible (sin β) : le vent qui pousse un
 * versant et tire l'autre la couche.
 */
export function chargeDeLaFaitiere(p: ProjectParams, q: Vent): ChargeDePanne | null {
  const f = panneFaitiere(p);
  if (!f) return null;
  const [g, d] = f.versants;
  const beta = (g.alpha + d.alpha) / 2;
  const composer = (wg: number, wd: number): VentDePanne => ({
    fort: ((wg * g.largeur + wd * d.largeur) * Math.cos(beta)) / 1000,
    faible: ((wg * g.largeur - wd * d.largeur) * Math.sin(beta)) / 1000,
  });
  const cas = ventDeLaFaitiere(p).filter((c) => q.qp > 0 || c.cas.versant === 'pression');
  const vents = [
    // Dépression saisie : la même des deux côtés.
    ...(q.qp > 0 ? [] : [composer(-q.wToit, -q.wToit)]),
    ...cas.map((c) => composer(pointe(q) * c.gauche, pointe(q) * c.droite)),
  ];
  const bande = g.largeur + d.largeur;
  const auM2 = (n: number): number => (n * 1000) / bande;
  return {
    versant: null,
    alpha: f.alpha,
    bande,
    projection: g.largeur * Math.cos(g.alpha) + d.largeur * Math.cos(d.alpha),
    vents,
    succion: auM2(-Math.min(0, ...vents.map((v) => v.fort))),
    pression: auM2(Math.max(0, ...vents.map((v) => v.fort))),
    nom: 'faîtière',
  };
}

/** Neige et exploitation, sur la largeur en plan donnée (N/mm). */
export function neigeEtExploitation(q: ActionIntensities, comb: Combination, projection: number): number {
  const { Q = 0, S = 0, Sacc = 0 } = comb.factors;
  return ((Q * q.qToit + S * q.sToit + Sacc * q.sAccToit) * projection) / 1000;
}

/** Ce que le libellé d'une combinaison ne dit pas : une panne reçoit le vent dans les deux sens. */
export function avecSonVent(l: CheckLine, charges: readonly ChargeDePanne[]): CheckLine {
  const [a, b] = ['dépression ', 'pression descendante '];
  const dit = charges.map(
    (c, i) => `${c.nom ? `${c.nom}, ` : ''}${i === 0 ? a : ''}${decimal(c.succion, 2)} et ${i === 0 ? b : ''}${decimal(c.pression, 2)} kN/m²`,
  );
  return { ...l, avertissements: [...l.avertissements, `Vent examiné dans les deux sens : ${dit.join(' ; ')} (EN 1991-1-4 tab. 7.4a, cpi = −0,3).`] };
}

/**
 * Ce que les liernes tirent en haut du versant, quand rien ne leur répond en face.
 *
 * À deux pentes, les liernes des deux versants se rejoignent sur la faîtière et s'équilibrent. À une
 * seule, elles tirent toutes sur la dernière panne, au milieu de sa portée et dans son sens faible.
 */
export function enTete(p: ProjectParams, l: CheckLine): CheckLine {
  if (p.grid.roofType === 'bipente' && p.secondary.purlins.ridgePurlin) return l;
  const message =
    `Rien n’équilibre les liernes en haut du versant : chaque file y tire la dernière panne de ${decimal(l.nEd, 1)} kN ` +
    'vers le bas de la pente, et la vérification de cette panne ne le compte pas. Renvoyer cet effort aux portiques ' +
    'par deux bracons dans le dernier intervalle.';
  return { ...l, avertissements: [...l.avertissements, message] };
}
