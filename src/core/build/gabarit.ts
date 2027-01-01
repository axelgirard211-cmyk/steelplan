import { getProfile } from '../catalog/index';
import { contourJarret } from '../geometry/jarret';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../geometry/member';
import { sectionOutline } from '../geometry/section';
import { add, scale, type Vec3 } from '../math/vec3';
import { plateFrame } from './connections/geom';
import type { StructuralModel } from './types';

/** Ce que la charpente laisse libre entre ses poteaux (mm). */
export interface GabaritLibre {
  /** De la semelle intérieure d'un poteau à celle d'en face ; 0 quand un côté n'en a plus. */
  readonly largeur: number;
  /** Où sont ces deux semelles, en travers : un poteau déplacé à la main n'est plus à sa file. */
  readonly nus: readonly [gauche: number, droite: number];
  /** Du pied des poteaux au premier acier de ce qui porte la toiture, au millimètre inférieur ; 0 sans toiture. */
  readonly hauteur: number;
  /** Ce qui l'arrête. */
  readonly sous: 'jarret' | 'traverse' | 'ferme';
  /** De quel côté : à droite quand les deux se valent. */
  readonly cote: 'gauche' | 'droite';
}

/** Une pièce est « de la file » à moins d'un demi-mètre d'elle : la suivante en est à un mètre au moins. */
const DE_LA_FILE = 500;

/**
 * LE PASSAGE LIBRE : ce qui dit si le camion entre, et ce qu'un client demande en premier.
 *
 * ⚠ La hauteur à l'égout se mesure au croisement des axes : le jarret en mange un demi-mètre,
 * et une ferme sa hauteur entière. Se lit sur le modèle construit, tel qu'il se fabrique :
 * la platine du genou descend plus bas que le jarret qu'elle termine.
 *
 * `file` : l'abscisse d'une file de poteaux ; tout le bâtiment sinon.
 */
export function gabaritLibre(model: StructuralModel, file?: number): GabaritLibre {
  const ici = (x: number): boolean => file === undefined || Math.abs(x - file) < DE_LA_FILE;
  const membres = model.members.filter((m) => ici(m.start.x));
  const porteurs = membres.filter((m) => m.role === 'traverse' || m.role === 'membrure-inf');
  const ids = new Set(porteurs.map((m) => m.id));

  const barres = porteurs.flatMap(aretes);
  const jarrets = model.haunches.filter((h) => ici(h.root.x)).map((h) => contourJarret(h).bas);
  const toles = model.plates
    .filter((t) => t.porteur !== null && ids.has(t.porteur))
    .flatMap((t) => {
      const { u, v } = plateFrame(t);
      return t.outline.map((q) => add(t.origin, add(scale(u, q.y), scale(v, q.z))));
    });
  const plusBas = (points: readonly Vec3[]): number => Math.min(...points.map((q) => q.z));

  const poteaux = membres.filter((m) => m.role === 'poteau').map((m) => aretes(m).map((q) => q.y));
  const milieu = poteaux.reduce((s, ys) => s + (ys[0] as number), 0) / Math.max(1, poteaux.length);
  const [aGauche, aDroite] = [poteaux.filter((ys) => (ys[0] as number) < milieu), poteaux.filter((ys) => (ys[0] as number) >= milieu)];
  const nus = [Math.max(...aGauche.flat()), Math.min(...aDroite.flat())] as const;

  const tout = [...barres, ...jarrets, ...toles];
  const hauteur = plusBas(tout);
  const entier = (v: number): number => (Number.isFinite(v) ? Math.floor(v + 1e-6) : 0);
  return {
    largeur: entier(nus[1] - nus[0]),
    nus,
    hauteur: entier(hauteur),
    // Un jarret de faîtage est plus haut que les genoux : il n'arrête rien.
    sous: porteurs.some((m) => m.role === 'membrure-inf') ? 'ferme' : plusBas(jarrets) < plusBas(barres) ? 'jarret' : 'traverse',
    cote: tout.some((q) => q.y > milieu && q.z < hauteur + 0.5) ? 'droite' : 'gauche',
  };
}

/** Les arêtes d'une barre à ses deux abouts, là où le métal s'arrête. */
function aretes(m: Member): Vec3[] {
  const f = memberFrame(m);
  return sectionOutline(getProfile(m.profileId), 1).outer.flatMap((q) =>
    [m.cutStart, m.cutEnd].map((c) => sectionPointAt(f, m.start, fibreAbscissa(f, m.start, c, q), q)),
  );
}
