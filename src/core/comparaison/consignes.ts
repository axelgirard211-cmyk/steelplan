import type { Changements } from './changements';
import type { ComparaisonPieces, PieceComparee } from './pieces';

/**
 * CONSIGNES D'ATELIER — la comparaison, rangée par geste.
 *
 * L'atelier ne trie pas par statut : il veut savoir ce qu'il lance, ce qu'il
 * reprend, quelle étiquette il change, et ce qu'il peut mettre de côté. Une même
 * pièce peut demander deux gestes — reprise ET renumérotée — et figure alors
 * dans les deux listes.
 */
export interface Consigne {
  /** Repère à l'arrivée ; pour une pièce en trop, celui qu'elle porte déjà. */
  readonly repere: string;
  readonly designation: string;
  /** « IPE 400 S235, 5 640 mm ». */
  readonly piece: string;
  readonly nombre: number;
  readonly masse: number;
  readonly quoi: string;
}

export interface Etiquette {
  readonly de: string;
  readonly vers: string;
  readonly designation: string;
  readonly nombre: number;
}

export interface Consignes {
  readonly aFabriquer: readonly Consigne[];
  readonly aReprendre: readonly Consigne[];
  readonly aRenumeroter: readonly Etiquette[];
  /** Pièces de l'état de départ qui ne servent plus. */
  readonly enTrop: readonly Consigne[];
  /** Repères auxquels il n'y a rien à faire. */
  readonly inchanges: number;
}

export function consignes(c: ComparaisonPieces): Consignes {
  const aFabriquer: Consigne[] = [];
  const aReprendre: Consigne[] = [];
  const aRenumeroter: Etiquette[] = [];
  const enTrop: Consigne[] = [];
  for (const x of c.pieces) {
    const { avant: a, apres: b, designation } = x;
    const quoi = x.differences.join(' ; ');
    if (b && x.aFabriquer > 0) {
      aFabriquer.push({
        repere: b.repere,
        designation,
        piece: b.description,
        nombre: x.aFabriquer,
        masse: x.masseAFabriquer,
        quoi: a ? quoi : 'pièce nouvelle',
      });
    }
    const gardees = a && b ? conservees(x) : 0;
    if (a && b && x.reprise) {
      aReprendre.push({ repere: b.repere, designation, piece: b.description, nombre: gardees, masse: gardees * b.masseUnitaire, quoi: `${x.reprise} (${quoi})` });
    }
    if (a && b && gardees > 0 && a.repere !== b.repere) {
      aRenumeroter.push({ de: a.repere, vers: b.repere, designation, nombre: gardees });
    }
    const perdues = a ? a.quantite - gardees : 0;
    if (a && perdues > 0) {
      enTrop.push({ repere: a.repere, designation, piece: a.description, nombre: perdues, masse: perdues * a.masseUnitaire, quoi: b ? 'remplacée' : 'supprimée' });
    }
  }
  return { aFabriquer, aReprendre, aRenumeroter, enTrop, inchanges: c.compte.identique };
}

/** Pièces déjà faites qui restent bonnes, reprise comprise. */
function conservees(x: PieceComparee): number {
  const [a, b] = [x.avant?.quantite ?? 0, x.apres?.quantite ?? 0];
  return x.statut === 'modifiee' && !x.reprise ? 0 : Math.min(a, b);
}

/** « 4 repères à fabriquer (12 pièces, 1 240 kg), 2 à reprendre, 1 à renuméroter ; 33 inchangés. » */
export function resumer(c: Changements, k: Consignes): string {
  const n = (v: number, un: string, plusieurs = `${un}s`): string => `${v} ${v > 1 ? plusieurs : un}`;
  if (c.pieces.pieces.every((x) => x.statut === 'identique')) {
    return c.planches.planches.length === 0
      ? 'Rien ne change : ni pièce, ni planche.'
      : `Aucune pièce ne change ; ${n(c.planches.planches.length, 'planche')} à réémettre.`;
  }
  const gestes: string[] = [];
  if (k.aFabriquer.length > 0) {
    const kg = Math.round(c.pieces.masseAFabriquer).toString().replace(/\B(?=(\d{3})+$)/g, ' ');
    gestes.push(`${n(k.aFabriquer.length, 'repère')} à fabriquer (${n(c.pieces.aFabriquer, 'pièce')}, ${kg} kg)`);
  }
  if (k.aReprendre.length > 0) gestes.push(`${n(k.aReprendre.length, 'repère')} à reprendre`);
  if (k.aRenumeroter.length > 0) gestes.push(`${n(k.aRenumeroter.length, 'étiquette')} à changer`);
  if (k.enTrop.length > 0) gestes.push(`${n(k.enTrop.reduce((s, x) => s + x.nombre, 0), 'pièce')} en trop si elles sont déjà faites`);
  return `${gestes.join(', ')} ; ${n(k.inchanges, 'repère inchangé', 'repères inchangés')}. ${n(c.planches.planches.length, 'planche')} à réémettre sur ${c.planches.total}.`;
}
