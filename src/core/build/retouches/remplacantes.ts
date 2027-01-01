import { memberFrame, type Member } from '../../geometry/member';
import { add, dot, scale, sub, type Vec3 } from '../../math/vec3';
import { getProfile } from '../../catalog/index';
import { longueurAxe } from '../connections/geom';
import { replacer, tourner, transporter } from './barres';
import type { Temoin } from './deUnBloc';

/**
 * UNE BARRE EFFACÉE, REMPLACÉE SUR PLACE.
 *
 * Coupée en deux, soudée à sa voisine, redessinée dans un autre profil : la main
 * a retiré la barre du générateur, mais il y a toujours du métal à cet endroit.
 * Ce qui y tenait — échantignolle, jarret, nœud de contreventement — y tient
 * encore. Sans cela, couper une traverse en deux lui arrachait ses pannes.
 *
 * ⚠ À cet endroit DANS SON BÂTIMENT, où qu'il ait été mené. Cherchée sur ses files, la traverse
 * coupée d'un bâtiment déplacé de douze mètres n'y trouvait plus personne ; et celle d'un bâtiment
 * retourné sur lui-même prenait pour sa remplaçante la voisine venue se poser là.
 */
export type Remplacante = (effacee: Member, q: Vec3) => Member | null;

/** Au-delà d'un about, jusqu'où une barre passe encore pour couvrir un point (mm). */
const DEBORD = 60;

export function remplacantes(barres: readonly Member[], bloc: Temoin | null): Remplacante {
  const sur = bloc ? (m: Member): Member => mener(m, bloc) : (m: Member): Member => m;
  return (generee, duProjet) => {
    const effacee = sur(generee);
    const q = bloc ? transporter(bloc[0], bloc[1], duProjet) : duProjet;
    const f = memberFrame(effacee);
    for (const m of barres) {
      if (m.role !== effacee.role) continue;
      const g = memberFrame(m);
      if (Math.abs(dot(f.ax, g.ax)) < 0.9999 || dot(f.az, g.az) < 0.999) continue;
      const s = dot(sub(q, m.start), g.ax);
      if (s < -DEBORD || s > longueurAxe(m) + DEBORD) continue;
      const d = sub(add(m.start, scale(g.ax, s)), add(effacee.start, scale(f.ax, dot(sub(q, effacee.start), f.ax))));
      const haut = dot(d, f.az);
      if (Math.abs(dot(d, f.ay)) > 2 || Math.abs(haut) > getProfile(effacee.profileId).h / 2) continue;
      // La même barre, de la même longueur, dans le métal qui la remplace.
      const pas = scale(f.az, haut);
      return { ...effacee, profileId: m.profileId, grade: m.grade, start: add(effacee.start, pas), end: add(effacee.end, pas) };
    }
    return null;
  };
}

/** Cette barre du générateur, là où le bâtiment entier l'a emmenée. */
const mener = (m: Member, [avant, apres]: Temoin): Member =>
  replacer(m, { start: transporter(avant, apres, m.start), end: transporter(avant, apres, m.end), up: tourner(avant, apres, m.up), mirrored: avant.mirrored === apres.mirrored ? m.mirrored : !m.mirrored });
