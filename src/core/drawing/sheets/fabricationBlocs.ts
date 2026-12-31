import { milliers } from '../../math/nombre';
import { haunchMassKg, plateMassKg } from '../../build/buildProject';
import { grouperParRepere } from '../../build/marks';
import { getProfile } from '../../catalog/index';
import { LIBELLE_TOLE, type Haunch } from '../../build/types';
import { jarretCouche } from '../../geometry/jarret';
import { cutLengths, memberMassKg, type Member } from '../../geometry/member';
import { roundMm } from '../../math/tolerance';
import { designationFinition, teinteFinition, type FinitionParams } from '../../model/finition';
import { ligneDeTrace } from '../../model/trusquinage';
import { couperEnLignes } from '../metriques';
import { pt, type Bbox, type DrawScene, type Pt } from '../scene';
import { encombrementTole, tolesDistinctes, type ElementFabrication } from './element';

/**
 * LES BLOCS ÉCRITS DU PLAN D'ASSEMBLAGE.
 *
 * ⚠ Un plan d'atelier n'est pas qu'un dessin. Le dessin dit la FORME ; il ne dit
 * ni ce qu'il faut sortir du stock, ni ce qui vaut pour toute la planche :
 *  - la NOMENCLATURE liste tout ce qui compose la pièce, avec les masses ;
 *  - les NOTES donnent unités, tolérances, soudage, traitement et renvois.
 *
 * Les cordons ont leur bloc à eux (`cordons.ts`), que la gamme et la fiche de
 * contrôle lisent aussi.
 */

const H_TEXTE = 2.0;
const H_TITRE = 2.6;
const PAS_LIGNE = 3.3;

/* ------------------------------------------------------------------ */
/* Nomenclature                                                        */
/* ------------------------------------------------------------------ */

/**
 * Tout ce qui compose la pièce, ligne à ligne, et ce qu'elle pèse.
 *
 * ⚠ La masse est donnée pour UNE pièce finie ET pour le lot. C'est la seule
 * façon de savoir à la fois ce qu'il faut lever à la grue et ce qu'il faut
 * charger sur le camion — deux questions qui se posent le même jour.
 *
 * Renvoie l'ordonnée du bas du tableau : la gamme se pose dessous.
 */
export function dessinerNomenclature(
  s: DrawScene,
  e: ElementFabrication,
  zone: Bbox,
): number {
  const largeur = zone.max.x - zone.min.x;
  const parts = [0.1, 0.37, 0.27, 0.1, 0.05, 0.11];
  const bornes: number[] = [zone.min.x];
  for (const p of parts) bornes.push((bornes[bornes.length - 1] as number) + p * largeur);

  const profil = getProfile(e.membre.profileId);

  const lignes: string[][] = [
    [
      e.membre.mark,
      profil.id,
      `L = ${roundMm(cutLengths(e.membre).horsTout)}`,
      e.membre.grade,
      '1',
      masse(masseBarre(e)),
    ],
  ];
  for (const { pl, nombre } of tolesDistinctes(e)) {
    const d = encombrementTole(pl);
    lignes.push([
      pl.mark,
      LIBELLE_TOLE[pl.kind],
      `${roundMm(d.largeur)} × ${roundMm(d.hauteur)} × ${pl.thickness}`,
      pl.grade,
      `${nombre}`,
      masse(plateMassKg(pl) * nombre),
    ]);
  }
  for (const [mark, jarrets] of grouperParRepere(e.jarrets, (j) => j.mark)) {
    const j = jarrets[0] as Haunch;
    lignes.push([
      mark,
      `Jarret ${getProfile(j.profileId).id}`,
      `L = ${roundMm(jarretCouche(j).longueur)}`,
      j.grade,
      `${jarrets.length}`,
      masse(haunchMassKg(j) * jarrets.length),
    ]);
  }
  /*
   * Pièces soudées — les échantignolles d'une traverse. ⚠ Elles manquaient : la
   * nomenclature de l'élément ne listait que la barre, les tôles et le jarret,
   * et l'assembleur cherchait sur le dessin six cornières dont rien ne disait
   * le repère ni la quantité à sortir du magasin.
   */
  for (const [mark, pieces] of grouperParRepere(e.pieces, (x) => x.mark)) {
    const x = pieces[0] as Member;
    lignes.push([
      mark,
      getProfile(x.profileId).id,
      `L = ${roundMm(cutLengths(x).horsTout)}`,
      x.grade,
      `${pieces.length}`,
      masse(memberMassKg(x) * pieces.length),
    ]);
  }

  let y = zone.max.y - H_TITRE - 1;
  s.texte(pt(zone.min.x, y), 'NOMENCLATURE DE L’ÉLÉMENT', { hauteur: H_TITRE, gras: true });
  y -= 4.6;

  rangee(s, bornes, y, ['Rep.', 'Désignation', 'Dimensions (mm)', 'Nuance', 'Nb', 'kg'], true);
  y -= 1.6;
  s.ligne(pt(zone.min.x, y), pt(zone.max.x, y), 'cotation');
  y -= PAS_LIGNE;

  for (const ligne of lignes) {
    rangee(s, bornes, y, ligne, false);
    y -= PAS_LIGNE;
  }

  y += PAS_LIGNE - 1.6;
  s.ligne(pt(zone.min.x, y), pt(zone.max.x, y), 'cotation');
  y -= PAS_LIGNE + 0.6;

  totalise(s, bornes, y, 'Masse d’une pièce finie', masse(e.masseUnitaire));
  y -= PAS_LIGNE;
  if (e.quantite > 1) {
    totalise(
      s,
      bornes,
      y,
      `Masse du lot — ${e.quantite} pièces`,
      masse(e.masseUnitaire * e.quantite),
    );
    y -= PAS_LIGNE;
  }
  return y;
}

/**
 * Masse de la seule barre. ⚠ Lue sur la barre, et non déduite du total de
 * l'élément moins ses tôles : chaque nouvelle sorte de pièce soudée — les
 * échantignolles — devait être retranchée à son tour, et la barre héritait de
 * leur masse tant qu'on l'oubliait.
 */
function masseBarre(e: ElementFabrication): number {
  return memberMassKg(e.membre);
}

const masse = (kg: number): string => milliers(kg, 1);

function rangee(
  s: DrawScene,
  bornes: readonly number[],
  y: number,
  cellules: readonly string[],
  gras: boolean,
): void {
  for (const [i, c] of cellules.entries()) {
    // Les deux dernières colonnes sont des nombres : alignés à droite, ils se
    // comparent d'un coup d'œil ; alignés à gauche, il faut les lire.
    const droite = i >= cellules.length - 2;
    // Un libellé plus long que sa colonne se resserre au lieu de mordre sur la suivante.
    const place = (bornes[i + 1] as number) - (bornes[i] as number) - 1.2;
    s.texte(pt(droite ? (bornes[i + 1] as number) - 1 : (bornes[i] as number), y), c, {
      hauteur: Math.max(1.4, Math.min(H_TEXTE, place / (Math.max(1, c.length) * 0.6))),
      gras,
      ancrage: droite ? 'droite' : 'gauche',
    });
  }
}

function totalise(
  s: DrawScene,
  bornes: readonly number[],
  y: number,
  libelle: string,
  valeur: string,
): void {
  s.texte(pt(bornes[0] as number, y), libelle, { hauteur: H_TEXTE, gras: true });
  s.texte(pt((bornes[bornes.length - 1] as number) - 1, y), valeur, {
    hauteur: H_TEXTE,
    gras: true,
    ancrage: 'droite',
  });
}

/* ------------------------------------------------------------------ */
/* Notes                                                               */
/* ------------------------------------------------------------------ */

/**
 * NOTES du plan d'assemblage — ce qui vaut pour toute la planche et ne se
 * dessine pas : unités, projection, tolérances, soudage, traitement, renvois.
 */
export function dessinerNotes(s: DrawScene, e: ElementFabrication, f: FinitionParams, zone: Bbox): number {
  const largeur = zone.max.x - zone.min.x;
  let y = zone.max.y - H_TITRE - 1;
  s.texte(pt(zone.min.x, y), 'NOTES', { hauteur: H_TITRE, gras: true });
  y -= 1.6;
  s.ligne(pt(zone.min.x, y), pt(zone.max.x, y), 'cotation');
  y -= 4.2;
  const notes = [
    'Cotes en millimètres. Projection européenne.',
    `Implantations cotées en cumulé depuis l’about d’origine (repère 0) ; coupes cotées depuis ${ligneDeTrace(getProfile(e.membre.profileId)).nom}.`,
    'Tolérances : NF EN 1090-2, tolérances essentielles (annexe B), sauf plan qualité du fabricant.',
    'Soudures : symboles EN ISO 2553, gorge a en mm, cordons continus. Mode opératoire et soudeurs qualifiés (EN ISO 15614 / 9606-1).',
    `TRAITEMENT DE SURFACE : ${designationFinition(f)}${f.type === 'peinture' ? ` — teinte ${teinteFinition(f)}` : ''}.`,
    `Trous et perçages de la barre : plan de pièce ${e.membre.mark}. Tôles : planches « Tôles à plat ». Ordre d’exécution : gamme ${e.repere}.`,
    'Flèches A, B… : vues de bout, dessinées sous l’extrémité qu’elles montrent. Une coupe vaut pour toutes les pièces du même type.',
  ];
  for (const n of notes) {
    for (const [i, l] of couperEnLignes(n, largeur - 4, H_TEXTE).entries()) {
      if (y < zone.min.y + 14) break;
      s.texte(pt(zone.min.x + (i === 0 ? 0 : 3), y), `${i === 0 ? '— ' : ''}${l}`, { hauteur: H_TEXTE });
      y -= PAS_LIGNE;
    }
  }
  const ySymbole = Math.max(zone.min.y + 6, y - 4);
  symboleProjectionEuropeenne(s, pt(zone.max.x - 16, ySymbole));
  return ySymbole - 6;
}

/**
 * Symbole de la projection européenne (ISO 128-30) : le tronc de cône vu de
 * face, et sa vue de gauche placée à DROITE — deux cercles concentriques.
 */
export function symboleProjectionEuropeenne(s: DrawScene, centre: Pt): void {
  const h = 6;
  const x0 = centre.x - 9;
  s.polyligne([pt(x0, centre.y - h / 4), pt(x0 + 9, centre.y - h / 2), pt(x0 + 9, centre.y + h / 2), pt(x0, centre.y + h / 4)], true, 'contour');
  s.cercle(pt(centre.x + 6, centre.y), h / 2, 'contour');
  s.cercle(pt(centre.x + 6, centre.y), h / 4, 'contour');
  s.ligne(pt(x0 - 2, centre.y), pt(centre.x + 6 + h / 2 + 2, centre.y), 'axe');
}
