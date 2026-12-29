import type { Bilan } from '../../core/comparaison/bilan';
import { LOTS } from '../../core/bom/valorisation';
import { metres, num } from '../format';

/**
 * LES LIGNES DU TABLEAU COMPARATIF.
 *
 * Dans l'ordre où l'on tranche : est-ce que ça tient, combien ça coûte, combien
 * ça pèse — puis ce que la solution impose aux autres : la hauteur sous poutre au
 * client, les efforts au maçon.
 */
export interface LigneDuBilan {
  readonly nom: string;
  readonly valeur: (b: Bilan) => string;
  /** Grandeur dont on donne l'écart avec l'état en cours. */
  readonly mesure?: (b: Bilan) => number;
  /** Le sens favorable, pour colorer l'écart ; absent quand il n'y en a pas. */
  readonly mieux?: 'moins' | 'plus';
  /** Écart en valeur plutôt qu'en pourcentage. */
  readonly ecart?: (d: number) => string;
  /** Dessine une barre proportionnelle : l'œil compare avant de lire. */
  readonly barre?: boolean;
}

export interface GroupeDeLignes {
  readonly titre: string;
  readonly lignes: readonly LigneDuBilan[];
}

const signe = (d: number): string => (d > 0 ? '+' : d < 0 ? '−' : '±');
const euros = (v: number): string => `${num(v, 0)} €`;
const effort = (v: number): string => (v < 0.5 ? '—' : `${num(v, 0)} kN`);

export function groupes(bilans: readonly Bilan[]): GroupeDeLignes[] {
  const lots = LOTS.filter((l) => bilans.filter((b) => b.erreurs.length === 0).some((b) => (b.parLot[l.id] ?? 0) > 0));
  const noms = [...new Set(bilans.flatMap((b) => b.profils.map((x) => x.nom)))];
  return [
    {
      titre: 'Prix',
      lignes: [
        { nom: 'Prix HT', valeur: (b) => euros(b.prix), mesure: (b) => b.prix, mieux: 'moins', barre: true },
        { nom: 'Prix au m² couvert', valeur: (b) => `${num(b.prixParM2, 0)} €/m²` },
        ...(lots.length > 1
          ? lots.map((l) => ({ nom: `dont ${l.titre.toLowerCase()}`, valeur: (b: Bilan) => euros(b.parLot[l.id] ?? 0) }))
          : []),
      ],
    },
    {
      titre: 'Acier',
      lignes: [
        { nom: 'Masse de charpente', valeur: (b) => `${num(b.masseKg / 1000, 2)} t`, mesure: (b) => b.masseKg, mieux: 'moins', barre: true },
        { nom: 'Masse au m² couvert', valeur: (b) => `${num(b.kgParM2, 1)} kg/m²` },
        { nom: 'Pièces', valeur: (b) => `${num(b.pieces)} (${num(b.reperes)} repères)`, mesure: (b) => b.pieces, mieux: 'moins' },
        { nom: 'Boulons', valeur: (b) => num(b.boulons) },
        { nom: 'Soudure', valeur: (b) => `${num(b.soudureM, 0)} m` },
        { nom: 'Surface à traiter', valeur: (b) => (b.traitementM2 > 0 ? `${num(b.traitementM2, 0)} m²` : '—') },
      ],
    },
    {
      titre: 'Ouvrage',
      lignes: [
        { nom: 'Ossature', valeur: (b) => b.ossature },
        { nom: 'Trame', valeur: (b) => b.trame },
        ...noms.map((nom) => ({ nom, valeur: (b: Bilan) => b.profils.find((x) => x.nom === nom)?.valeur ?? '—' })),
        {
          nom: 'Hauteur libre',
          valeur: (b) => `${metres(b.hauteurLibre)} m`,
          mesure: (b) => b.hauteurLibre,
          mieux: 'plus',
          ecart: (d) => `${signe(d)} ${metres(Math.abs(d))} m`,
        },
      ],
    },
    {
      titre: 'À reprendre par les massifs, au pied le plus chargé',
      lignes: [
        { nom: 'Compression', valeur: (b) => effort(b.appuis.compression) },
        { nom: 'Soulèvement', valeur: (b) => effort(b.appuis.soulevement) },
        { nom: 'Effort horizontal', valeur: (b) => effort(b.appuis.horizontal) },
        { nom: 'Moment', valeur: (b) => (b.appuis.moment < 0.5 ? 'aucun' : `${num(b.appuis.moment, 0)} kN·m`) },
      ],
    },
  ];
}

export interface Ecart {
  readonly texte: string;
  readonly ton: 'mieux' | 'moins-bien' | 'neutre';
}

/** Écart d'une variante à l'état en cours, ou `null` quand il ne se verrait pas. */
export function ecart(l: LigneDuBilan, b: Bilan, reference: Bilan): Ecart | null {
  if (!l.mesure) return null;
  const [v, r] = [l.mesure(b), l.mesure(reference)];
  const d = v - r;
  if (l.ecart) return Math.abs(d) < 5 ? null : { texte: l.ecart(d), ton: ton(l, d) };
  const pct = r > 0 ? (d / r) * 100 : 0;
  return Math.abs(pct) < 0.05 ? null : { texte: `${signe(pct)} ${num(Math.abs(pct), 1)} %`, ton: ton(l, d) };
}

function ton(l: LigneDuBilan, d: number): Ecart['ton'] {
  if (!l.mieux) return 'neutre';
  return (l.mieux === 'moins') === d < 0 ? 'mieux' : 'moins-bien';
}

/** Le verdict d'un état, tel qu'on le lit avant tout le reste. */
export function verdict(b: Bilan): { readonly texte: string; readonly ton: 'ok' | 'erreur' | 'neutre' } {
  if (b.erreurs.length > 0) return { texte: 'Ne se construit pas', ton: 'erreur' };
  if (b.tombent > 0) return { texte: b.tombent === 1 ? 'Un portique ne tient pas' : `${b.tombent} portiques ne tiennent pas`, ton: 'erreur' };
  if (b.sansAppui > 0) return { texte: b.sansAppui === 1 ? 'Une barre sans appui' : `${b.sansAppui} barres sans appui`, ton: 'erreur' };
  if (b.horsDomaine) return { texte: 'Hors du domaine de calcul', ton: 'erreur' };
  if (b.enDefaut > 0) return { texte: `${b.enDefaut} en défaut`, ton: 'erreur' };
  if (b.horsCalcul > 0) return { texte: b.horsCalcul === 1 ? 'Un portique non vérifié' : `${b.horsCalcul} portiques non vérifiés`, ton: 'erreur' };
  if (b.sansTaux) return { texte: b.pieces === 0 ? 'Rien à vérifier' : 'Aucune pièce vérifiée', ton: 'neutre' };
  return { texte: `Vérifié, taux ${num(Math.max(b.tauxBarres, b.tauxAssemblages), 2)}`, ton: 'ok' };
}
