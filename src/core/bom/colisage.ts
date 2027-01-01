import type { Plate, StructuralModel } from '../build/types';
import { plateMassKg } from '../build/buildProject';
import { compareReperes } from '../build/marks';
import { estUnTroncon } from '../build/raccord';
import { elementsAFabriquer, tolesLibres } from '../drawing/sheets/element';
import { cutLengths, type Member, type MemberRole } from '../geometry/member';
import { estAjoutee } from '../model/retouches3d';

/**
 * COLISAGE — comment l'ouvrage monte sur le camion.
 *
 * ⚠ Deux contraintes physiques décident, et le logiciel les connaissait toutes
 * les deux sans jamais les confronter : la LONGUEUR transportable et la CHARGE
 * utile. Une halle de 30 m sort des pièces de 11,3 m ; un plateau standard fait
 * 13,60 m. Sans colisage, on découvre au chargement qu'une pièce ne rentre pas —
 * et elle est déjà peinte.
 *
 * Le regroupement suit l'ORDRE DE MONTAGE, pas la seule optimisation du
 * remplissage : un camion qui arrive avec les pannes avant les poteaux fait
 * attendre la grue. Remplir au mieux et livrer dans le désordre coûte plus cher
 * qu'un camion à moitié vide.
 */

export interface ContraintesTransport {
  /** Longueur utile du plateau (mm). */
  readonly longueurUtile: number;
  /** Charge utile (kg). */
  readonly chargeUtile: number;
  readonly libelle: string;
}

/** Plateau standard : la remorque la plus courante en charpente. */
export const PLATEAU_STANDARD: ContraintesTransport = {
  longueurUtile: 13_600,
  chargeUtile: 26_000,
  libelle: 'Plateau standard 13,60 m',
};

export interface LigneColis {
  readonly mark: string;
  readonly profileId: string;
  readonly nombre: number;
  readonly longueur: number;
  readonly masse: number;
}

export interface Colis {
  readonly numero: number;
  /** Phase de montage que ce colis alimente. */
  readonly phase: string;
  readonly lignes: readonly LigneColis[];
  readonly masse: number;
  /** Pièce la plus longue du colis : elle décide du véhicule. */
  readonly longueurMax: number;
  /** Pièce la plus lourde : elle décide de l'engin de levage. */
  readonly masseUnitaireMax: number;
}

export interface Colisage {
  readonly colis: readonly Colis[];
  readonly masseTotale: number;
  /**
   * Repères qui NE TIENNENT PAS sur le véhicule choisi.
   *
   * ⚠ Nommés et sortis du colisage, jamais répartis en silence. Une pièce de
   * 15 m qu'on aurait glissée dans un colis « parce qu'il restait de la charge »
   * arrive au portail de l'usine et n'en sort pas.
   */
  readonly horsGabarit: readonly HorsGabarit[];
  readonly transport: ContraintesTransport;
}

export interface HorsGabarit {
  readonly mark: string;
  readonly longueur: number;
  /** Masse du lot écarté : elle manque au camion, elle doit rester comptée. */
  readonly masse: number;
  /** Le réglage qui la raccourcit, s'il y en a un. */
  readonly remede: 'en-deux' | 'en-k' | null;
}

/**
 * Phases de montage, dans l'ordre où la grue les prend. L'ordre de montage du
 * chantier les reprend : un colisage qui en suivrait un autre le ferait mentir.
 *
 * ⚠ Les contreventements viennent AVANT l'ossature secondaire, et ce n'est pas
 * un détail d'ordonnancement : tant qu'une travée n'est pas contreventée, elle
 * ne tient que par la grue. Poser les pannes d'abord revient à charger une
 * structure qui n'est pas encore stable.
 */
export const PHASES: readonly { readonly titre: string; readonly roles: readonly MemberRole[] }[] = [
  { titre: '1 — Poteaux et potelets', roles: ['poteau', 'potelet'] },
  {
    titre: '2 — Traverses et fermes',
    roles: ['traverse', 'console', 'jarret', 'membrure-sup', 'membrure-inf', 'montant', 'diagonale'],
  },
  { titre: '3 — Contreventements', roles: ['contreventement'] },
  // Les chevêtres d'ouverture partent avec les lisses qu'ils reçoivent.
  { titre: '4 — Pannes, lisses et liernes', roles: ['panne', 'lisse', 'chevetre', 'lierne', 'attache', 'equerre'] },
  { titre: '5 — Pièces ajoutées au projet', roles: ['libre'] },
];

/**
 * Les barres qu'une tôle libre accompagne : celles d'une palée pour son gousset,
 * les fermes pour toutes les autres.
 */
export const roleDeLaTole = (pl: Pick<Plate, 'kind'>): MemberRole => (pl.kind === 'gousset-cv' ? 'contreventement' : 'traverse');

export function colisage(
  model: StructuralModel,
  transport: ContraintesTransport = PLATEAU_STANDARD,
): Colisage {
  /*
   * ⚠ On charge des ÉLÉMENTS FINIS, pas des barres nues. Un poteau part de
   * l'atelier avec sa platine de pied et sa platine d'about soudées : 454 kg au
   * lieu de 386. Peser la barre seule sous-estimait le camion de près de deux
   * tonnes sur ce hangar — et c'est le genre d'écart qui se découvre au pont
   * bascule, une fois chargé.
   *
   * `elementsAFabriquer` est la même source que les plans de fabrication et le
   * tableau de montage : les trois annoncent donc la même masse.
   */
  const elements = elementsAFabriquer(model);

  /*
   * Ce qu'on charge : un repère, combien, quelle longueur, quel poids. Les
   * TÔLES LIBRES — les goussets — y entrent comme les éléments : soudées à
   * rien, elles n'appartiennent à aucun, et n'étaient donc chargées sur aucun
   * camion. Sur une halle à fermes treillis, c'étaient deux tonnes et demie de
   * goussets qui ne partaient pas.
   */
  type ACharger = { mark: string; profileId: string; role: MemberRole; quantite: number; longueur: number; unitaire: number; remede: HorsGabarit['remede'] };
  const chargeables: ACharger[] = elements.map((e) => ({
    mark: e.repere,
    profileId: e.membre.profileId,
    role: e.membre.role,
    quantite: e.quantite,
    longueur: cutLengths(e.membre).horsTout,
    unitaire: e.masseUnitaire,
    remede: remedeDe(e.membre),
  }));
  const libres = new Map<string, ACharger>();
  for (const pl of tolesLibres(model)) {
    const ys = pl.outline.map((q) => q.y);
    const zs = pl.outline.map((q) => q.z);
    const existant = libres.get(pl.mark);
    if (existant) {
      existant.quantite += 1;
      continue;
    }
    libres.set(pl.mark, {
      mark: pl.mark,
      profileId: `Tôle ép. ${pl.thickness}`,
      role: roleDeLaTole(pl),
      quantite: 1,
      longueur: Math.max(Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)),
      unitaire: plateMassKg(pl),
      remede: null,
    });
  }
  chargeables.push(...libres.values());

  const horsGabarit: HorsGabarit[] = [];
  const colis: Colis[] = [];
  let numero = 0;

  for (const phase of PHASES) {
    /*
     * Les plus longues d'abord : elles fixent l'encombrement du colis, et les
     * courtes viennent ensuite remplir la charge restante. L'ordre inverse
     * fabriquerait des colis courts à moitié vides. À longueur égale, l'ordre des
     * repères : le bordereau se coche pièce en main, TR1A avant TR1B.
     */
    const aCharger = chargeables
      .filter((e) => phase.roles.includes(e.role))
      .sort((a, b) => Math.round(b.longueur) - Math.round(a.longueur) || compareReperes(a.mark, b.mark));

    let courant: LigneColis[] = [];
    let masse = 0;
    const fermer = (): void => {
      if (courant.length === 0) return;
      numero += 1;
      colis.push({
        numero,
        phase: phase.titre,
        lignes: courant,
        masse,
        longueurMax: Math.max(...courant.map((l) => l.longueur)),
        masseUnitaireMax: Math.max(...courant.map((l) => l.masse / l.nombre)),
      });
      courant = [];
      masse = 0;
    };

    for (const e of aCharger) {
      const n = e.quantite;
      const longueur = e.longueur;
      const unitaire = e.unitaire;
      // ⚠ Trop longue, ou à elle seule plus lourde que la charge : aucun colis ne la prendra jamais.
      if (longueur > transport.longueurUtile || unitaire > transport.chargeUtile) {
        horsGabarit.push({ mark: e.mark, longueur, masse: unitaire * n, remede: e.remede });
        continue;
      }

      /*
       * ⚠ Un repère peut être SCINDÉ entre plusieurs colis : cinquante pannes
       * n'entrent pas dans un camion. On charge ce qui tient, on ferme, on
       * continue. Refuser de scinder ferait déborder le colis ou perdre la pièce.
       */
      let reste = n;
      while (reste > 0) {
        const place = Math.floor((transport.chargeUtile - masse) / Math.max(1, unitaire));
        if (place <= 0) {
          fermer();
          continue;
        }
        const pris = Math.min(reste, place);
        courant.push({
          mark: e.mark,
          profileId: e.profileId,
          nombre: pris,
          longueur,
          masse: unitaire * pris,
        });
        masse += unitaire * pris;
        reste -= pris;
        if (reste > 0) fermer();
      }
    }
    fermer();
  }

  return {
    colis,
    masseTotale: colis.reduce((s, c) => s + c.masse, 0),
    horsGabarit,
    transport,
  };
}

/**
 * Une traverse d'une pièce se livre en deux tronçons ; une diagonale raccourcit en K.
 * Aucun de ces réglages n'agit sur une barre ajoutée à la main.
 */
function remedeDe(m: Member): HorsGabarit['remede'] {
  if (estAjoutee(m.id)) return null;
  if (m.role === 'traverse' && !estUnTroncon(m.id)) return 'en-deux';
  return m.role === 'contreventement' && /-d\d$/.test(m.id) ? 'en-k' : null;
}

/**
 * Que faire des pièces que le véhicule ne reçoit pas : d'abord les réglages qui les raccourcissent.
 *
 * ⚠ L'écran les renvoyait toutes « au bureau d'études », même la traverse, dont le logiciel sait
 * poser le joint et le vérifier.
 */
export function remedesHorsGabarit(c: Colisage): string[] {
  const reste = c.horsGabarit.filter((h) => h.remede === null).map((h) => h.mark);
  return [
    ...(c.horsGabarit.some((h) => h.remede === 'en-deux') ? ['Une traverse peut se livrer en deux tronçons (Concevoir → Paramètres, fiche « Assemblages »).'] : []),
    ...(c.horsGabarit.some((h) => h.remede === 'en-k') ? ['Une diagonale est bien plus courte posée en K (Concevoir → Paramètres, fiche « Contreventements »).'] : []),
    ...(reste.length > 0 ? [`${reste.join(', ')} : convoi exceptionnel, ou joint à prévoir au bureau d’études.`] : []),
  ];
}

/**
 * Camions à réserver, AU MOINS : les colis s'y chargent dans l'ordre du montage,
 * tant que la charge utile le permet.
 *
 * ⚠ À la masse seulement. Des fermes ou des traverses à jarret remplissent un
 * plateau bien avant ses 26 tonnes : le nombre est un plancher, pas une promesse.
 */
export function camionsAuMoins(c: Colisage): number {
  let camions = 0;
  let masse = Infinity;
  for (const colis of c.colis) {
    if (masse + colis.masse > c.transport.chargeUtile) {
      camions += 1;
      masse = 0;
    }
    masse += colis.masse;
  }
  return camions;
}

/** « 2 camions au moins », tel qu'on l'écrit à l'écran et sur le bordereau. */
export function enCamions(n: number): string {
  return `${n} camion${n > 1 ? 's' : ''} au moins`;
}

/**
 * Masse de TOUT ce qui doit partir : colisé plus hors gabarit.
 *
 * ⚠ Elle doit égaler la masse du modèle. Une pièce écartée du colisage reste une
 * pièce à livrer : ne pas la compter ferait croire à un ouvrage plus léger qu'il
 * n'est, et c'est exactement l'écart qui se découvre au pont bascule.
 */
export function masseALivrer(c: Colisage): number {
  return c.masseTotale + c.horsGabarit.reduce((s, h) => s + h.masse, 0);
}
