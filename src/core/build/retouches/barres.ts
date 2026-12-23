import { findProfile, getProfile } from '../../catalog/index';
import { lireCoupe, poserCoupe, type CoupeDAbout } from '../../geometry/coupeDAbout';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, defaultUp, dot, EX, EY, length, normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { frameStations } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import type { RetoucheDeBarre } from '../../model/retouches3d';

/**
 * UNE BARRE CHANGÉE À LA MAIN : déplacée, tournée, d'un autre profil.
 *
 * ⚠ Toujours une NOUVELLE barre. Une pièce changée en place garderait les
 * mesures que le reste du logiciel a déjà prises sur elle.
 */

type Place = Pick<Member, 'start' | 'end' | 'up' | 'mirrored' | 'profileId' | 'grade'>;

/** La même barre à une autre place : ses coupes suivent son repère. */
export function replacer(m: Member, vers: Partial<Place>, coupes: { readonly start?: CoupeDAbout; readonly end?: CoupeDAbout } = {}): Member {
  const debut = coupes.start ?? lireCoupe(m, 'start');
  const fin = coupes.end ?? lireCoupe(m, 'end');
  const nue: Member = { ...m, ...vers };
  const f = memberFrame(nue);
  return { ...nue, cutStart: poserCoupe(f, nue.start, 'start', debut), cutEnd: poserCoupe(f, nue.end, 'end', fin) };
}

/** Translation pure : la barre, ses abouts et ses coupes, d'un même pas. */
export const translater = (m: Member, d: Vec3): Member => ({
  ...m,
  start: add(m.start, d),
  end: add(m.end, d),
  cutStart: { ...m.cutStart, point: add(m.cutStart.point, d) },
  cutEnd: { ...m.cutEnd, point: add(m.cutEnd.point, d) },
});

/**
 * Un point lié à la barre `avant`, retrouvé sur la même barre `apres`.
 *
 * L'abscisse se compte depuis l'about le PLUS PROCHE : rallongée par le haut, une
 * pièce garde en haut ce qui était en haut, et en bas ce qui était en bas.
 */
export function transporter(avant: Member, apres: Member, q: Vec3): Vec3 {
  const fa = memberFrame(avant);
  const fb = memberFrame(apres);
  const d = sub(q, avant.start);
  const s = dot(d, fa.ax);
  const l = length(sub(avant.end, avant.start));
  const [origine, x] = s > l / 2 ? [apres.end, s - l] : [apres.start, s];
  return add(origine, add(scale(fb.ax, x), add(scale(fb.ay, dot(d, fa.ay)), scale(fb.az, dot(d, fa.az)))));
}

/** Une direction liée à la barre `avant`, retrouvée sur la même barre `apres` — retournée si la barre l'a été. */
export function tourner(avant: Member, apres: Member, d: Vec3): Vec3 {
  const [fa, fb] = [memberFrame(avant), memberFrame(apres)];
  return add(scale(fb.ax, dot(d, fa.ax)), add(scale(fb.ay, dot(d, fa.ay)), scale(fb.az, dot(d, fa.az))));
}

/* ------------------------------------------------------------------ */
/* Face d'appui                                                        */
/* ------------------------------------------------------------------ */

/** Face de la section qui ne bouge pas quand le profil change : celle du haut, du bas, ou l'axe. */
export type Face = 'haut' | 'bas' | 'axe';

/**
 * La face par laquelle une barre TIENT AUX AUTRES : on change une panne en
 * gardant son dessous sur l'échantignolle, une traverse en gardant son dessus
 * sous la toiture, un poteau en gardant son nu extérieur contre les lisses.
 *
 * ⚠ Changer le profil en gardant l'axe, comme le ferait un simple remplacement,
 * enfoncerait une panne plus haute dans sa traverse et décollerait une lisse de
 * ses poteaux — sans qu'aucune cote ne le dise.
 */
export function faceDAppui(p: ProjectParams, m: Member): Face {
  const f = memberFrame(m);
  switch (m.role) {
    case 'panne':
      return f.az.z >= 0 ? 'bas' : 'haut';
    case 'traverse':
    case 'console':
      return f.az.z >= 0 ? 'haut' : 'bas';
    // Le dos de l'aile couchée, contre le dessous de la panne : le repère de la cornière est retourné.
    case 'attache':
      return 'bas';
    case 'poteau':
    case 'potelet': {
      const dehors = versLExterieur(p, m, f.az);
      return dehors === 0 ? 'axe' : dehors > 0 ? 'haut' : 'bas';
    }
    case 'lisse':
    case 'chevetre': {
      const dehors = versLExterieur(p, m, f.az);
      return dehors === 0 ? 'axe' : dehors > 0 ? 'bas' : 'haut';
    }
    default:
      return 'axe';
  }
}

/** Au-delà, une pièce verticale n'est plus en façade (mm). */
const EN_FACADE = 1000;

/** +1 si la hauteur de section regarde dehors, −1 si elle regarde dedans, 0 loin de toute façade. */
function versLExterieur(p: ProjectParams, m: Member, az: Vec3): 1 | 0 | -1 {
  const q = scale(add(m.start, m.end), 0.5);
  const l = frameStations(p.grid).at(-1) ?? 0;
  const facades: [number, Vec3][] = [
    [q.y, scale(EY, -1)],
    [p.grid.span - q.y, EY],
    [q.x, scale(EX, -1)],
    [l - q.x, EX],
  ];
  const [d, n] = facades.filter(([, x]) => Math.abs(dot(x, az)) > 0.7).sort((a, b) => a[0] - b[0])[0] ?? [Infinity, EX];
  return d > EN_FACADE ? 0 : dot(n, az) > 0 ? 1 : -1;
}

/** De combien l'axe se déplace, selon la hauteur de section, quand le profil change (mm). */
export function deportDeProfil(avant: string, apres: string, face: Face): number {
  if (face === 'axe' || avant === apres) return 0;
  const [a, b] = [avant, apres].map((id) => sectionOutline(getProfile(id), 1).outer.map((q) => q.z)) as [number[], number[]];
  return face === 'haut' ? Math.max(...a) - Math.max(...b) : Math.min(...a) - Math.min(...b);
}

/** Le même, dans l'espace, pour une barre `nue` du profil `avant` que la main change. */
export function deportALaMain(p: ProjectParams, avant: string, nue: Member, r: Pick<RetoucheDeBarre, 'profil' | 'axe'>): Vec3 {
  const apres = r.profil;
  if (apres === undefined || apres === avant || r.axe || !findProfile(apres)) return NUL;
  return scale(memberFrame(nue).az, deportDeProfil(avant, apres, faceDAppui(p, nue)));
}

const NUL: Vec3 = v3(0, 0, 0);

/* ------------------------------------------------------------------ */
/* La retouche                                                         */
/* ------------------------------------------------------------------ */

/** Plus courte barre que la main puisse laisser (mm). */
export const BARRE_MINI = 1;

/** La hauteur de section qui convient à cet axe : celle de la barre, redressée, tant qu'elle ne lui est pas parallèle. */
export function redresser(up: Vec3, axe: Vec3): Vec3 {
  const x = normalize(axe);
  const reste = sub(up, scale(x, dot(up, x)));
  return length(reste) > 1e-3 ? normalize(reste) : defaultUp(x);
}

/**
 * La barre du générateur, une fois la main passée dessus ; `null` si la retouche
 * la réduirait à rien.
 */
export function retoucherBarre(p: ProjectParams, m: Member, r: RetoucheDeBarre): Member | null {
  const start = r.debut ? add(m.start, r.debut) : m.start;
  const end = r.fin ? add(m.end, r.fin) : m.end;
  if (length(sub(end, start)) < BARRE_MINI) return null;
  const change = r.profil !== undefined && r.profil !== m.profileId && findProfile(r.profil) !== undefined;
  const nue: Member = {
    ...m,
    start,
    end,
    // Rien ne bouge, rien ne se redresse : `up` peut n'être qu'approché, et le rester.
    up: r.haut || r.debut || r.fin ? redresser(r.haut ?? m.up, sub(end, start)) : m.up,
    mirrored: r.miroir ? !m.mirrored : m.mirrored,
    grade: r.nuance ?? m.grade,
  };
  const deport = deportALaMain(p, m.profileId, nue, r);
  return replacer(
    m,
    { ...nue, start: add(start, deport), end: add(end, deport), profileId: change ? (r.profil as string) : m.profileId },
    { ...(r.coupeDebut ? { start: r.coupeDebut } : {}), ...(r.coupeFin ? { end: r.coupeFin } : {}) },
  );
}
