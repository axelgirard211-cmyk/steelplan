import { getProfile } from '../../catalog/index';
import { v3 } from '../../math/vec3';
import { buildingLength, leftSlopeRad, ridgeY, rightSlopeRad, roofSlopeAt, roofZ } from '../../model/grid';
import type { FaceOuverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { distribute } from '../../model/secondary';
import { basDePlatineDeGenou } from '../buildFrame';
import { tieZ } from '../buildTruss';
import { sousLEntrait } from '../connections/platines';
import { consoleDeDebord } from '../genou';
import { appuisDePignon, equerreDeLisse, teteDePotelet } from './facades';
import { demiLargeur } from './ouvertures';
import { purlinLines, riveDeToiture } from './pannes';

/**
 * NIVEAUX DES LISSES, du soubassement jusqu'en haut de chaque façade.
 *
 * ⚠ Elles s'arrêtaient toutes sous l'égout. Au faîtage du pignon par défaut, le bardage
 * montait encore de 2,7 m sans rien où se visser ; de 2,4 m au long pan haut d'un auvent ; de
 * 2,9 m sous une ferme. Et en long pan même, la dernière portée de tôle dépassait l'entraxe
 * demandé : les lisses se comptaient jusqu'à l'axe de la traverse, quand la tôle monte jusqu'à
 * la panne de rive.
 *
 * Un seul pas pour tout le bâtiment. Là où un mur monte plus haut que l'égout, des rangs de plus,
 * tant que deux appuis les tiennent, et au même niveau pour toutes les travées à compléter : d'une
 * façade à l'autre, les lisses se répondent.
 */

/** Jeu entre une lisse et ce qui coiffe son appui : tête de poteau ou de potelet, platine (mm). */
const JEU_SOUS_TETE = 10;

/** Un mur, ou la part de pignon entre deux appuis : tout ce qui décide de ses lisses. */
interface Mur {
  readonly face: FaceOuverture;
  /** Étendue le long de la façade (mm). */
  readonly a: number;
  readonly b: number;
  /** Altitude la plus haute, au centimètre, où l'axe d'une lisse trouve encore ses deux appuis. */
  readonly plafond: number;
  /** Altitude où la tôle retrouve un appui au-dessus des lisses : les pannes, au plus haut du mur. */
  readonly sommet: number;
}

/** Altitudes des lisses d'un long pan courant, du soubassement vers la panne de rive. */
export function railLevels(p: ProjectParams): number[] {
  return [...repartition(p).courantes];
}

/** Entraxe réel des lisses (mm). */
export function pasDesLisses(p: ProjectParams): number {
  return repartition(p).pas;
}

/** Altitudes des lisses courantes de la travée [a, b] d'une façade ; aucune quand elle n'en a pas. */
export function lissesCourantes(p: ProjectParams, face: FaceOuverture, a: number, b: number): readonly number[] {
  for (const [m, niveaux] of niveauxDesMurs(p)) if (m.face === face && a > m.a - 1 && b < m.b + 1) return niveaux;
  return [];
}

/** Altitude la plus haute où l'axe d'une lisse de ce `profil` trouve ses deux appuis, dans la travée [a, b] (mm). */
export function plafondDesLisses(p: ProjectParams, face: FaceOuverture, a: number, b: number, profil: string): number {
  if (face.startsWith('long-pan')) return sousLaTeteDuPoteau(p, face === 'long-pan-gauche' ? 'gauche' : 'droite') - demiLargeur(profil) - JEU_SOUS_TETE;
  const pignon = face === 'pignon-ouest' ? 0 : 1;
  const estDAngle = (y: number): boolean => y < 1 || y > p.grid.span - 1;
  return Math.min(...[a, b].map((y) => (estDAngle(y) ? plafondDAngle(p, y, pignon, profil) : plafondDePotelet(p, y, pignon, profil))));
}

/**
 * Hauteur maximale du soubassement, quand celle qu'on demande met la première lisse dans la
 * tête des poteaux ; `null` quand elle y a la place (mm).
 */
export function soubassementTropHaut(p: ProjectParams): number | null {
  const limite = Math.min(...mursDe(p).map((m) => m.plafond));
  return p.secondary.rails.sillHeight > limite ? limite : null;
}

/* ------------------------------------------------------------------ */

/** Le pas du bâtiment et les niveaux qu'il donne à un long pan. ⚠ Au centimètre, sans jamais dépasser l'entraxe demandé. */
function repartition(p: ProjectParams): { readonly pas: number; readonly courantes: readonly number[] } {
  const r = p.secondary.rails;
  const { intervals, actualSpacing } = distribute(appuiEnRive(p) - r.sillHeight, r.mode, r.spacing, r.count);
  const rond = Math.ceil(actualSpacing / 10 - 1e-6) * 10;
  const pas = r.mode === 'entraxe' ? Math.min(rond, r.spacing) : rond;
  return { pas, courantes: Array.from({ length: intervals }, (_, k) => r.sillHeight + k * pas) };
}

/** Altitude où la tôle d'un long pan trouve son dernier appui : la panne de rive, ou l'égout quand rien n'y est posé (mm). */
function appuiEnRive(p: ProjectParams): number {
  const g = p.grid;
  if (!p.secondary.purlins.enabled) return g.eaveHeight;
  const basses = [...purlinLines(p)].map(([cote, l]) => l.find((x) => (cote === 'gauche' ? x.station < 1 : x.station > g.span - 1)));
  return Math.min(...basses.map((x) => x?.z ?? g.eaveHeight));
}

const calculs = new WeakMap<ProjectParams, ReadonlyMap<Mur, readonly number[]>>();

/**
 * Les courantes que reçoivent les appuis de chaque mur, puis des rangs de plus tant que la tôle
 * dépasse l'entraxe et qu'il reste, sous les têtes, un demi-pas où poser une lisse.
 */
function niveauxDesMurs(p: ProjectParams): ReadonlyMap<Mur, readonly number[]> {
  const deja = calculs.get(p);
  if (deja) return deja;
  const { pas, courantes } = repartition(p);
  const portee = p.secondary.rails.mode === 'entraxe' ? p.secondary.rails.spacing : pas;
  const murs = courantes.length > 0 ? mursDe(p) : [];
  const niveaux = new Map(murs.map((m) => [m, courantes.filter((z, k) => k === 0 || z <= m.plafond)]));
  const derniere = (m: Mur): number => Math.max(...(niveaux.get(m) ?? []));
  const place = (m: Mur, z: number): boolean => z - derniere(m) >= Math.max(10, pas / 2);
  for (;;) {
    const manque = murs.filter((m) => m.sommet - derniere(m) > portee + 1 && place(m, m.plafond));
    if (manque.length === 0) break;
    const z = Math.min(...manque.map((m) => Math.max(derniere(m) + 10, Math.min(derniere(m) + pas, m.plafond))));
    for (const m of manque) if (place(m, z)) niveaux.get(m)?.push(z);
  }
  calculs.set(p, niveaux);
  return niveaux;
}

function mursDe(p: ProjectParams): Mur[] {
  const g = p.grid;
  const r = p.secondary.rails;
  if (!r.enabled) return [];
  const auDessus = appuiEnRive(p) - g.eaveHeight;
  const mur = (face: FaceOuverture, a: number, b: number, sommet: number): Mur => ({
    face,
    a,
    b,
    plafond: Math.floor(plafondDesLisses(p, face, a, b, r.profile) / 10 + 1e-6) * 10,
    sommet,
  });
  const L = buildingLength(g);
  const murs = [mur('long-pan-gauche', 0, L, roofZ(g, 0) + auDessus), mur('long-pan-droit', 0, L, roofZ(g, g.span) + auDessus)];
  if (!r.onGables) return murs;
  const appuis = appuisDePignon(p);
  for (const face of ['pignon-ouest', 'pignon-est'] as const) {
    for (const [i, b] of appuis.slice(1).entries()) {
      const a = appuis[i] as number;
      const haut = Math.max(...[a, b, Math.min(b, Math.max(a, ridgeY(g)))].map((y) => roofZ(g, y)));
      murs.push(mur(face, a, b, haut + auDessus));
    }
  }
  return murs;
}

/** Tête d'un poteau : sous l'entrait d'une ferme, ou au point de travail de la traverse (mm). */
function teteDePoteau(p: ProjectParams, cote: 'gauche' | 'droite'): number {
  const y = cote === 'gauche' ? 0 : p.grid.span;
  return p.truss.enabled ? tieZ(p.grid, p.truss, y) - sousLEntrait(p) : roofZ(p.grid, y);
}

/** Altitude libre sur la semelle EXTÉRIEURE d'un poteau : jusqu'à sa tête, ou jusqu'à la platine de la console de débord. */
function sousLaTeteDuPoteau(p: ProjectParams, cote: 'gauche' | 'droite'): number {
  const g = p.grid;
  const tete = teteDePoteau(p, cote);
  // Le long pan haut d'un bâtiment à une pente n'a pas de console.
  const haut = g.roofType === 'monopente' && cote === 'droite';
  if (p.truss.enabled || !p.frame.enabled || haut || riveDeToiture(p).porteur <= 0) return tete;
  const pente = cote === 'gauche' ? leftSlopeRad(g) : rightSlopeRad(g);
  const versRive = v3(0, -Math.cos(pente), -Math.sin(pente));
  const { platine } = consoleDeDebord(p, v3(0, 0, tete), versRive, p.frame.columnProfile, p.frame.rafterProfile);
  return platine.centre.z - platine.hauteur / 2;
}

/**
 * Au poteau d'angle, la lisse de pignon se boulonne sur une équerre soudée derrière la semelle
 * intérieure : là même où se serrent les boulons du genou, ou ceux de la platine qui porte une ferme.
 */
function plafondDAngle(p: ProjectParams, y: number, pignon: 0 | 1, profil: string): number {
  const cote = y < 1 ? 'gauche' : 'droite';
  const ecrous = p.truss.enabled ? 1.5 * p.connections.gusset.bolt.d : 0;
  const dessous = basDePlatineDeGenou(p, pignon === 0 ? 0 : p.grid.nBays, cote) ?? teteDePoteau(p, cote) - ecrous;
  const { longueur, milieu } = equerreDeLisse(p, profil, pignon);
  return dessous - JEU_SOUS_TETE - milieu - longueur / 2;
}

/** Au potelet, elle reste sous le bord le plus bas de sa tête, sciée suivant le rampant ou le jarret. */
function plafondDePotelet(p: ProjectParams, y: number, pignon: 0 | 1, profil: string): number {
  const { z, pente } = teteDePotelet(p, y, pignon);
  const rampant = p.truss.enabled ? 0 : Math.tan(roofSlopeAt(p.grid, y));
  const biais = (getProfile(p.secondary.gablePosts.profile).b / 2) * Math.max(rampant, Math.abs(pente));
  return z - biais - demiLargeur(profil) - JEU_SOUS_TETE;
}
