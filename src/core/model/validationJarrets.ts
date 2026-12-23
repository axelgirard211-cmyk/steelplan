import { findProfile } from '../catalog/index';
import { hauteurOfferte, jarretCouche } from '../geometry/jarret';
import { v3 } from '../math/vec3';
import { leftSlopeRad, rafterLength, rightSlopeRad } from './grid';
import type { ProjectParams } from './project';

/** Pas de la hauteur conseillée (mm). */
const PAS = 5;

/**
 * Contrôles des JARRETS : ils tiennent sous la traverse et sur sa longueur, et la
 * traverse a de quoi les donner.
 *
 * ⚠ Seul le jarret de genou de la traverse courante était relu. Celui de faîtage,
 * saisi moins haut que sa traverse, sortait à l'envers ; et un jarret plus haut que
 * le profil où on le découpe partait à l'atelier sans que personne ne le dise.
 */
export function verifierJarrets(
  p: ProjectParams,
  trameValide: boolean,
  err: (path: string, message: string) => void,
  warn: (path: string, message: string) => void,
): void {
  const { haunch, ridgeHaunch, distinctGableFrame, rafterProfile, gableRafterProfile, columnProfile } = p.frame;
  const g = p.grid;
  const bipente = g.roofType !== 'monopente';
  const faitage = bipente && ridgeHaunch.enabled;
  const [gauche, droite] = [leftSlopeRad(g), rightSlopeRad(g)];
  const traverses = [...new Set([rafterProfile, ...(distinctGableFrame ? [gableRafterProfile] : [])])].flatMap((id) => findProfile(id) ?? []);

  /* --- Longueurs, entre les platines où la traverse s'arrête --------- */
  if (trameValide) {
    const recul = (findProfile(columnProfile)?.h ?? 0) / 2 + p.connections.rafterToColumn.thickness;
    const place = bipente
      ? Math.min(
          ...([['gauche', gauche], ['droite', droite]] as const).map(
            ([cote, a]) => rafterLength(g, cote) - (recul + p.connections.ridge.thickness) / Math.cos(a),
          ),
        )
      : rafterLength(g, 'gauche') - (2 * recul) / Math.cos(gauche);
    const tropLong = (longueur: number): string => `Le jarret (${longueur} mm) ne tient pas sur la traverse, longue de ${Math.floor(place)} mm entre platines.`;
    const genouTropLong = haunch.enabled && haunch.length >= place;
    if (genouTropLong) err('frame.haunch.length', tropLong(haunch.length));
    else if (!bipente && haunch.enabled && 2 * haunch.length > place) {
      err('frame.haunch.length', `Les deux jarrets (2 × ${haunch.length} mm) se rejoignent sur la traverse, longue de ${Math.floor(place)} mm entre platines.`);
    }
    if (faitage && ridgeHaunch.length >= place) err('frame.ridgeHaunch.length', tropLong(ridgeHaunch.length));
    else if (faitage && haunch.enabled && !genouTropLong && haunch.length + ridgeHaunch.length > place) {
      err(
        'frame.ridgeHaunch.length',
        `Le jarret de faîtage (${ridgeHaunch.length} mm) rejoint celui de genou (${haunch.length} mm) : la traverse mesure ${Math.floor(place)} mm entre platines.`,
      );
    }
  }

  /* --- Hauteurs ------------------------------------------------------ */
  // Vue depuis la racine du jarret, la traverse monte au genou et descend au faîtage.
  for (const [cle, jarret, lieu, pentes] of [
    ['haunch', haunch, 'genou', bipente ? [gauche, droite] : [gauche, -gauche]],
    ['ridgeHaunch', { ...ridgeHaunch, enabled: faitage }, 'faîtage', [-gauche, -droite]],
  ] as const) {
    if (!jarret.enabled || traverses.length === 0) continue;
    const path = `frame.${cle}.depth`;
    const plusHaute = Math.max(...traverses.map((t) => t.h));
    if (jarret.depth <= plusHaute) {
      err(path, `La hauteur au droit du jarret (${jarret.depth} mm) doit dépasser celle de la traverse (${plusHaute} mm).`);
      continue;
    }
    if (!trameValide || !(jarret.length > 0)) continue;

    /** Hauteur de profil que prend le jarret, couché sur sa semelle, pour `depth` au droit de sa racine. */
    const prise = (t: (typeof traverses)[number], depth: number): number =>
      Math.max(
        ...pentes.map(
          (a) =>
            jarretCouche({
              profileId: t.id,
              root: v3(0, 0, 0),
              tip: v3(0, jarret.length * Math.cos(a), jarret.length * Math.sin(a)),
              down: v3(0, 0, -1),
              rootDepth: depth - t.h,
            }).hauteur,
        ),
      );
    const sort = (t: (typeof traverses)[number], depth: number): boolean => prise(t, depth) <= hauteurOfferte(t.id) + 0.5;
    const refusee = traverses.filter((t) => !sort(t, jarret.depth)).sort((a, b) => a.h - b.h)[0];
    if (!refusee) continue;
    const suite = 'est à reconstituer en tôle, et n’est ni calepiné ni commandé.';
    if (hauteurOfferte(refusee.id) === 0) {
      warn(path, `Un jarret se découpe dans un profil en I ou en H : sous un ${refusee.id}, il ${suite}`);
      continue;
    }
    let limite = Math.floor(jarret.depth / PAS) * PAS;
    while (limite > refusee.h && !sort(refusee, limite)) limite -= PAS;
    warn(
      path,
      `Le jarret de ${lieu} est trop haut pour sortir d’un ${refusee.id} : couché sur sa semelle, il mesure ${Math.round(prise(refusee, jarret.depth))} mm, et le profil en offre ${Math.round(hauteurOfferte(refusee.id))}. ` +
        `Jusqu’à ${limite} mm au ${lieu}, il s’y découpe ; au-delà, il ${suite}`,
    );
  }
}
