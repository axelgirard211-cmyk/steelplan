import type { ActionIntensities, Combination } from '../analysis/loadCases';
import type { StructuralModel } from '../build/types';
import { arrondi, CPI_NEGATIF } from '../climat/vent';
import { ventDesPannes } from '../climat/ventPannes';
import { decimal } from '../math/nombre';
import { rad2deg } from '../math/tolerance';
import { ridgeY, roofSide } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { versantsDePannes, type VersantDePannes } from '../model/versants';
import type { CheckLine } from './types';

/**
 * CE DONT CHAQUE VERSANT CHARGE SES PANNES ET SES LIERNES.
 *
 * ⚠ Une panne prenait la MOYENNE des deux pentes, l'entraxe du versant gauche et le vent de la
 * pente gauche. Sur un toit dissymétrique elle n'était donc celle d'aucun des deux versants, et
 * le même bâtiment regardé de l'autre bout ne donnait pas les mêmes taux.
 */
export interface VersantCharge extends VersantDePannes {
  /** Dépression de vent sur la panne la plus aspirée (kN/m², perpendiculaire au rampant). */
  readonly succion: number;
  /** Pression DESCENDANTE sur la plus pressée. */
  readonly pression: number;
  /** « , versant gauche (5,7°) » quand les deux diffèrent ; vide sinon. */
  readonly nom: string;
}

/**
 * Pour chaque repère de panne ou de lierne, les versants où il est posé. Un toit symétrique n'en
 * a qu'un : le second donnerait les mêmes nombres.
 *
 * La PRESSION descendante vaut qp × (cpe,10 positif le plus fort des zones G et H − cpi), avec
 * cpi = −0,3 (EN 1991-1-4 § 7.2.9) : la dépression intérieure tire la couverture vers le bas, si
 * bien qu'il y a une pression nette même sur une toiture presque plate (cpe = 0).
 *
 * En saisie manuelle qp n'est pas connue : on la déduit de la pression de façade saisie,
 * qp·(cpe,D − cpi), en prenant cpe,D = 0,7 — la plus petite valeur du tableau 7.1 —, ce qui la
 * MAJORE. Prendre la pression de façade elle-même aurait triplé la pression d'une toiture
 * faiblement pentue. La dépression, elle, est celle qu'on a saisie.
 */
export function versantsDesPannes(p: ProjectParams, model: StructuralModel, q: ActionIntensities): ReadonlyMap<string, readonly VersantCharge[]> {
  const out = new Map<string, readonly VersantCharge[]>();
  if (model.spacings.purlins <= 0) return out;
  const qp = q.qp > 0 ? q.qp : q.wMur / (0.7 - CPI_NEGATIF);
  const vent = ventDesPannes(p);
  const tous = versantsDePannes(p).map((v, i): VersantCharge => ({
    ...v,
    succion: q.qp > 0 ? arrondi(-q.qp * (vent[i]?.succion ?? 0)) : q.wToit,
    pression: qp * (vent[i]?.pression ?? 0),
    nom: '',
  }));
  const [g, d] = tous;
  const deux = g && d && Math.abs(g.alpha - d.alpha) > 1e-9;
  const versants = deux ? tous.map((v) => ({ ...v, nom: `, versant ${v.cote === 'gauche' ? 'gauche' : 'droit'} (${decimal(rad2deg(v.alpha), 1)}°)` })) : tous.slice(0, 1);

  const yr = ridgeY(p.grid);
  const presDuFaitage = Math.min(...tous.map((v) => v.entraxe)) / 4;
  for (const m of model.members) {
    if (m.role !== 'panne' && m.role !== 'lierne') continue;
    const y = (m.start.y + m.end.y) / 2;
    // La faîtière est à cheval sur les deux versants.
    const ici = versants.filter((v) => !deux || roofSide(p.grid, y) === v.cote || (m.role === 'panne' && Math.abs(y - yr) < presDuFaitage));
    const deja = out.get(m.mark) ?? [];
    if (ici.some((v) => !deja.includes(v))) out.set(m.mark, [...new Set([...deja, ...ici])]);
  }
  return out;
}

/** Neige et exploitation d'une panne, données par m² de PROJECTION : la bande horizontale vaut e·cos α (N/mm). */
export function neigeEtExploitation(q: ActionIntensities, comb: Combination, v: VersantCharge, bande = v.bande): number {
  const { Q = 0, S = 0, Sacc = 0 } = comb.factors;
  return ((Q * q.qToit + S * q.sToit + Sacc * q.sAccToit) * bande * Math.cos(v.alpha)) / 1000;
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
