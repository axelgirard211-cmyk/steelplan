import { getGrade, getProfile } from '../../catalog/index';
import { semellesDuRaccord } from '../../build/connections/raccords';
import { cordonsDePlatine } from '../../geometry/weld';
import type { ProjectParams } from '../../model/project';
import { GAMMA_M0 } from '../section';
import { tauxCordon } from '../soudures';
import type { EffortsDeRaccord } from './efforts';
import type { CasDePlatine, ContextePlatine, VerificateurDePlatine } from './platineAbout';
import { assembler, verif, type AssemblageCheck, type VerifAssemblage } from './types';

/**
 * JOINT DE CONTINUITÉ d'une traverse livrée en deux tronçons.
 *
 * C'est la platine du faîtage, d'équerre : même méthode par composants, mêmes boulons. S'y
 * ajoute ce que la norme demande d'un joint en pleine barre, dont les abouts ne se touchent pas
 * par contact usiné (EN 1993-1-8 § 6.2.7.1 (13)) : tenir au moins le quart du moment résistant
 * de la section, autour de ses DEUX axes, et 2,5 % de son effort normal résistant en tranchant.
 *
 * ⚠ Sans ce minimum, un joint placé où le moment s'annule se justifierait avec deux boulons, et
 * la traverse que l'on calcule d'un seul tenant aurait une rotule au milieu.
 */

const PART_DU_MOMENT = 0.25;
const PART_DE_L_EFFORT_NORMAL = 0.025;

export function contexteDuRaccord(p: ProjectParams, profilTraverse: string): ContextePlatine {
  const { h, b } = getProfile(profilTraverse);
  return {
    id: 'raccord',
    libelle: 'Joint de continuité de la traverse',
    ep: p.connections.splice,
    hauteurAssemblage: h,
    largeurPorteur: b,
    profilBarre: profilTraverse,
    nuance: p.frame.grade,
    semelles: semellesDuRaccord(profilTraverse),
    axe: h / 2,
    cosinus: { haut: 1, bas: 1 },
    jarret: false,
  };
}

/** Le joint sous une combinaison : ses efforts, relevés au minimum de la norme, dans chaque sens où il joue. */
export function verifierRaccord(p: ProjectParams, platine: VerificateurDePlatine, e: EffortsDeRaccord): AssemblageCheck[] {
  const { Wply, A } = getProfile(e.profilTraverse);
  const { fy } = getGrade(p.frame.grade);
  const mMin = (PART_DU_MOMENT * Wply * fy) / GAMMA_M0;
  const vMin = (PART_DE_L_EFFORT_NORMAL * A * fy) / GAMMA_M0;
  const v = Math.max(e.v, vMin);
  const calcule = e.v < vMin ? { v: e.v } : {};
  const axeFaible = flexionDAxeFaible(p, platine, e.profilTraverse);
  // Au-dessous du minimum, le signe du moment ne dit plus rien : le joint le tient dans les deux sens.
  const cas: CasDePlatine[] =
    Math.abs(e.m) >= mMin ? [{ ...e, v, calcule }] : [mMin, -mMin].map((m) => ({ ...e, m, v, calcule: { ...calcule, m: e.m } }));
  return cas.map((c) => {
    const { ratio: _r, gouverne: _g, ...base } = platine.verifier(c);
    return assembler({ ...base, verifs: [...base.verifs, ...axeFaible] });
  });
}

/**
 * Le quart du moment d'AXE FAIBLE.
 *
 * Une seule file de boulons tire, près des semelles : entre elles, l'âme ne porte rien autour de
 * cet axe et les rangées du milieu ne servent pas. La compression se fait au bout des semelles,
 * de l'autre côté.
 */
function flexionDAxeFaible(p: ProjectParams, platine: VerificateurDePlatine, profil: string): VerifAssemblage[] {
  const barre = getProfile(profil);
  if (barre.shape !== 'I') return [];
  const { splice: sp } = p.connections;
  const { fy } = getGrade(p.frame.grade);
  const mz = (PART_DU_MOMENT * barre.Wplz * fy) / GAMMA_M0;

  // La moitié d'une rangée de deux boulons, à chacune des deux semelles.
  const traction = (platine.rangeesDeRive[0] + platine.rangeesDeRive[1]) / 2;
  const bande = traction / ((2 * barre.tf * fy) / GAMMA_M0);
  const bras = ((sp.cols - 1) * sp.gauge) / 2 + barre.b / 2 - bande / 2;

  // Chaque semelle prend la moitié du moment ; son cordon le plus tendu est à son bout.
  const cordon = cordonsDePlatine(sp.thickness, barre.tf, barre.tw, sp.soudureSemelles).semelle;
  const parUnite = (3 * (mz / 2)) / barre.b ** 2;
  return [
    verif('moment d’axe faible, minimum de la norme', mz / 1e6, (traction * Math.max(0, bras)) / 1e6, 'kN·m'),
    ...(cordon.type === 'bout-a-bout'
      ? []
      : [verif(`cordon de semelle a${cordon.gorge} sous le moment d’axe faible`, tauxCordon(parUnite, 1, cordon.gorge, p.frame.grade), 1, '—')]),
  ];
}
