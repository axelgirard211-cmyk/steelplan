import { getProfile } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import type { DrilledPart, Hole } from '../../geometry/holes';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import type { Weld } from '../../geometry/weld';
import { weld } from '../../geometry/weld';
import { dansSaParoi } from '../../geometry/parois';
import { add, distance, dot, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { A_LA_MAIN, estAjoutee, placeDansLaTole, placeDuTrou, PREFIXE, type RetoucheDePercages, type RetoucheDeTole, type ToleLibre, type TrouDeBarre } from '../../model/retouches3d';
import { boutDuCote } from '../connections/appuis';
import { enLAir } from '../connections/enLAir';
import { longueurAxe, plateFrame } from '../connections/geom';
import type { Constat, Haunch, Plate, PlateHole } from '../types';
import { retirerLesTrousPerdus } from './trousPerdus';

/**
 * TÔLES, TROUS ET CORDONS CHANGÉS À LA MAIN, une fois les assemblages posés.
 *
 * ⚠ Une tôle déplacée emmène ses BOULONS : les trous percés pour elle dans la
 * pièce d'en face suivent, et les deux perçages restent ceux d'un même boulon.
 * Une tôle effacée rebouche les siens — on ne perce pas une semelle pour une
 * platine qui n'y sera jamais.
 */
export interface TolesRetouchees {
  readonly plates: Plate[];
  readonly effacees: Plate[];
  readonly constats: Constat[];
}

/**
 * Les fiches qui ne trouvent plus leur pièce : une travée en moins, un entraxe
 * changé, et le numéro qu'elles visaient n'existe plus.
 *
 * Rien n'est dit quand c'est la main qui a retiré la pièce porteuse : la retouche
 * de sa platine dort, et revient avec elle.
 */
export function sansObjet(p: ProjectParams, fiches: Readonly<Record<string, unknown>>, connus: ReadonlySet<string>, quoi: string): Constat[] {
  const effacees = Object.entries(p.retouches3d.barres).filter(([, r]) => r.efface).map(([id]) => id);
  return Object.keys(fiches)
    .filter((id) => !connus.has(id) && !effacees.some((e) => id === e || id.startsWith(`${e}-`) || id.startsWith(`${e}~`)))
    .map((id) => ({ piece: id, nature: 'orpheline', message: `${quoi} ${id} n’existe plus dans le modèle : sa retouche n’a plus d’effet.` }));
}

/** `holes` est repris en place : c'est la table que remplissent les assemblages. */
export function retoucherLesToles(
  p: ProjectParams,
  members: readonly Member[],
  plates: readonly Plate[],
  holes: Map<string, Hole[]>,
  changees: ReadonlySet<string>,
): TolesRetouchees {
  const r = p.retouches3d;
  const parId = new Map(members.map((m) => [m.id, m]));
  const ici = new Set(plates.map((pl) => pl.id));
  const constats: Constat[] = [
    ...sansObjet(p, r.toles, ici, 'La tôle'),
    ...sansObjet(p, r.trousDeTole, ici, 'La tôle'),
    ...sansObjet(p, r.trousDeBarre, new Set(parId.keys()), 'La barre'),
  ];
  const otees = plates.filter((pl) => r.toles[pl.id]?.efface);
  const effacees = new Set(otees.map((pl) => pl.id));

  let out = plates.flatMap((pl0): Plate[] => {
    const e = r.toles[pl0.id];
    if (effacees.has(pl0.id)) return [];
    const pl = auBoutDeSaBarre(p, pl0, parId);
    if (!e) return [pl];
    const nouvelle = retoucherTole(pl, e, plates, members, holes);
    if (nouvelle.origin !== pl.origin || e.u) suivreLaTole(pl, nouvelle, parId, holes);
    return [nouvelle];
  });
  if (effacees.size > 0) {
    out = out.map((pl) => (pl.pairedWith && effacees.has(pl.pairedWith) ? { ...pl, pairedWith: null } : pl));
    for (const [id, l] of holes) holes.set(id, l.filter((h) => !effacees.has(h.from)));
  }
  out = out.map((pl) => {
    const t = r.trousDeTole[pl.id];
    return t ? { ...pl, holes: percer(pl.id, pl.holes, t, placeDansLaTole, (x): PlateHole => x, constats, 'cette tôle') } : pl;
  });
  for (const t of r.tolesLibres) {
    const porteur = t.porteur === null ? undefined : parId.get(t.porteur);
    if (t.porteur !== null && !porteur) {
      constats.push({ piece: `${PREFIXE.tole}${t.id}`, nature: 'orpheline', message: `La pièce qui portait la tôle ${t.libelle || t.id} n’existe plus : la tôle n’est plus posée.` });
      continue;
    }
    out.push(toleAjoutee(t, porteur));
  }
  constats.push(...tolesEnLAir(r.toles, out, parId));

  for (const [id, t] of Object.entries(r.trousDeBarre)) {
    const m = parId.get(id);
    if (!m) continue;
    const l = longueurAxe(m);
    holes.set(id, percer(id, holes.get(id) ?? [], t, (h) => placeDuTrou(h, l), (x) => trouAjoute(m, x), constats, 'cette barre'));
  }
  const perces = retirerLesTrousPerdus(p, members, out, holes, changees);
  return { plates: perces.plates, effacees: otees, constats: [...constats, ...perces.constats] };
}

/** Les tôles de la main qui ne touchent plus la barre où elles sont soudées : le dire, avant que l'atelier ne le découvre. */
function tolesEnLAir(retouches: Readonly<Record<string, RetoucheDeTole>>, plates: readonly Plate[], parId: ReadonlyMap<string, Member>): Constat[] {
  return plates.flatMap((pl): Constat[] => {
    const barre = pl.porteur === null ? undefined : parId.get(pl.porteur);
    // Le gousset d'une tête de potelet n'est parfois soudé que sous la platine de faîtage.
    if (!barre || pl.kind === 'gousset-tete' || !(retouches[pl.id] || estAjoutee(pl.id)) || !enLAir(pl, barre)) return [];
    return [{ piece: pl.id, nature: 'volante', message: `La tôle (${pl.position}) ne touche pas la barre où elle est soudée : son cordon ne tient rien.` }];
  });
}

/** Reboucher, puis percer — sans repercer un trou qui y est déjà. */
function percer<H extends { readonly d: number }, T>(
  id: string,
  trous: readonly H[],
  r: RetoucheDePercages<T>,
  place: (h: H) => string,
  fabriquer: (t: T) => H,
  constats: Constat[],
  ou: string,
): H[] {
  const rebouches = new Set(r.rebouches);
  const vus = new Set<string>();
  const restants = trous.filter((h) => {
    const k = place(h);
    if (!rebouches.has(k)) return true;
    vus.add(k);
    return false;
  });
  const perdus = r.rebouches.length - vus.size;
  if (perdus > 0) {
    constats.push({ piece: id, nature: 'orpheline', message: `${perdus} trou${perdus > 1 ? 's rebouchés n’existent' : ' rebouché n’existe'} plus dans ${ou} : l’assemblage a changé depuis.` });
  }
  const presents = new Set(restants.map(place));
  const out = [...restants];
  for (const t of r.ajoutes) {
    const h = fabriquer(t);
    const k = place(h);
    if (presents.has(k)) continue;
    presents.add(k);
    out.push(h);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Tôles                                                               */
/* ------------------------------------------------------------------ */

const EN_BOUT: ReadonlySet<Plate['kind']> = new Set(['platine-about', 'platine-pied', 'plat-tete']);

/**
 * Une platine soudée au bout d'une barre reste contre SA COUPE. La main qui
 * raccourcit la traverse de deux cents millimètres emmène la platine avec elle —
 * laissée contre le poteau, elle n'y serait plus soudée à rien.
 */
function auBoutDeSaBarre(p: ProjectParams, pl: Plate, parId: ReadonlyMap<string, Member>): Plate {
  const r = pl.porteur && EN_BOUT.has(pl.kind) ? p.retouches3d.barres[pl.porteur] : undefined;
  if (!r?.coupeDebut && !r?.coupeFin) return pl;
  const m = parId.get(pl.porteur as string) as Member;
  const f = memberFrame(m);
  const { n } = plateFrame(pl);
  const lelong = dot(n, f.ax);
  if (Math.abs(lelong) < 0.2) return pl;
  const s = dot(sub(pl.origin, m.start), n) / lelong;
  const bout = boutDuCote(m, pl.origin);
  if (!(bout === 'start' ? r.coupeDebut : r.coupeFin)) return pl;
  // De la face soudée au plan de coupe, sur l'axe de la barre.
  const face = s + ((bout === 'start' ? 1 : -1) * pl.thickness) / 2 / Math.abs(lelong);
  const coupe = fibreAbscissa(f, m.start, bout === 'start' ? m.cutStart : m.cutEnd, { y: 0, z: 0 });
  return Math.abs(coupe - face) < 0.01 ? pl : { ...pl, origin: add(pl.origin, scale(f.ax, coupe - face)) };
}

function retoucherTole(pl: Plate, r: RetoucheDeTole, plates: readonly Plate[], members: readonly Member[], holes: ReadonlyMap<string, readonly Hole[]>): Plate {
  const epaisseur = r.epaisseur ?? pl.thickness;
  let origin = pl.origin;
  if (epaisseur !== pl.thickness) {
    // La face boulonnée ne bouge pas : c'est l'autre qui s'éloigne.
    const { n } = plateFrame(pl);
    origin = add(origin, scale(n, (faceBoulonnee(pl, plates, members, holes) * (pl.thickness - epaisseur)) / 2));
  }
  return {
    ...pl,
    origin: r.deplacement ? add(origin, r.deplacement) : origin,
    u: r.u ?? pl.u,
    v: r.v ?? pl.v,
    thickness: epaisseur,
    grade: r.nuance ?? pl.grade,
    outline: r.contour ?? pl.outline,
  };
}

/** Côté de la tôle où se boulonne la pièce d'en face : +1 selon sa normale, −1 à l'opposé, 0 si rien ne s'y boulonne. */
function faceBoulonnee(pl: Plate, plates: readonly Plate[], members: readonly Member[], holes: ReadonlyMap<string, readonly Hole[]>): 1 | 0 | -1 {
  const { u, v, n } = plateFrame(pl);
  const centres = pl.holes.map((h) => add(pl.origin, add(scale(u, h.at.y), scale(v, h.at.z))));
  if (centres.length === 0) return 0;
  const cote = (q: Vec3): number => {
    for (const c of centres) {
      const d = sub(q, c);
      const s = dot(d, n);
      if (Math.abs(s) < pl.thickness + 60 && distance(add(c, scale(n, s)), q) < 1.5 && Math.abs(s) > 0.01) return s;
    }
    return 0;
  };
  for (const x of plates) {
    if (x.id === pl.id) continue;
    const fx = plateFrame(x);
    if (Math.abs(dot(fx.n, n)) < 0.999) continue;
    for (const h of x.holes) {
      const s = cote(add(x.origin, add(scale(fx.u, h.at.y), scale(fx.v, h.at.z))));
      if (s !== 0) return s > 0 ? 1 : -1;
    }
  }
  for (const m of members) {
    const l = holes.get(m.id);
    if (!l || m.id === pl.porteur) continue;
    const f = memberFrame(m);
    for (const h of l) {
      const s = cote(sectionPointAt(f, m.start, h.s, h.at));
      if (s !== 0) return s > 0 ? 1 : -1;
    }
  }
  return 0;
}

/** Les trous percés pour une tôle dans les barres d'en face vont où elle va. */
function suivreLaTole(avant: Plate, apres: Plate, parId: ReadonlyMap<string, Member>, holes: Map<string, Hole[]>): void {
  const [fa, fb] = [plateFrame(avant), plateFrame(apres)];
  for (const [id, l] of holes) {
    const m = parId.get(id);
    if (!m || !l.some((h) => h.from === avant.id)) continue;
    const f = memberFrame(m);
    holes.set(
      id,
      l.map((h) => {
        if (h.from !== avant.id) return h;
        const d = sub(sectionPointAt(f, m.start, h.s, h.at), avant.origin);
        const q = sub(add(apres.origin, add(scale(fb.u, dot(d, fa.u)), add(scale(fb.v, dot(d, fa.v)), scale(fb.n, dot(d, fa.n))))), m.start);
        // Dans l'épaisseur de la paroi, le trou reste où il était : la tôle s'écarte, la semelle non.
        const at = h.through === 'z' ? { y: dot(q, f.ay), z: h.at.z } : { y: h.at.y, z: dot(q, f.az) };
        return { ...h, s: dot(q, f.ax), at };
      }),
    );
  }
}

/** Une tôle ajoutée : dans le repère de la barre qui la porte, elle suit cette barre. */
export function toleAjoutee(t: ToleLibre, porteur: Member | undefined): Plate {
  const f = porteur ? memberFrame(porteur) : null;
  const dir = (d: Vec3): Vec3 => (f ? add(scale(f.ax, d.x), add(scale(f.ay, d.y), scale(f.az, d.z))) : d);
  return {
    id: `${PREFIXE.tole}${t.id}`,
    kind: t.nature,
    grade: t.nuance,
    thickness: t.epaisseur,
    outline: t.contour,
    holes: t.trous,
    pairedWith: null,
    porteur: t.porteur,
    origin: porteur ? add(t.depuis === 'fin' ? porteur.end : porteur.start, dir(t.origine)) : t.origine,
    u: normalize(dir(t.u)),
    v: normalize(dir(t.v)),
    mark: '',
    position: t.libelle || 'tôle ajoutée',
  };
}

/* ------------------------------------------------------------------ */
/* Trous                                                               */
/* ------------------------------------------------------------------ */

/** Un trou percé à la main, tel qu'il se place dans cette barre. ⚠ Si elle a changé de profil depuis, il reste dans sa semelle. */
export function trouAjoute(m: Member, t: TrouDeBarre): Hole {
  const profil = getProfile(m.profileId);
  return {
    s: t.depuis === 'fin' ? longueurAxe(m) - t.s : t.s,
    at: dansSaParoi(profil, t),
    d: t.d,
    through: t.through,
    part: paroiPercee(profil, t),
    from: A_LA_MAIN,
  };
}

/** Ce que traverse un trou, d'après sa place dans la section. */
export function paroiPercee(profil: Profile, t: Pick<Hole, 'at' | 'through'>): DrilledPart {
  if (profil.shape === 'I') return t.through === 'y' ? 'ame' : t.at.z >= 0 ? 'semelle-sup' : 'semelle-inf';
  if (profil.shape === 'U') return t.through === 'y' ? 'ame' : 'aile';
  if (profil.shape === 'Z' || profil.shape === 'C') return t.through === 'y' ? 'ame' : t.at.z >= 0 ? 'semelle-sup' : 'semelle-inf';
  if (profil.shape === 'RECT') return 'plat';
  return profil.shape === 'L' ? 'aile' : 'ame';
}

/* ------------------------------------------------------------------ */
/* Cordons                                                             */
/* ------------------------------------------------------------------ */

export function retoucherLesCordons(p: ProjectParams, welds: readonly Weld[], pieces: ReadonlySet<string>): { readonly welds: Weld[]; readonly effaces: Weld[]; readonly constats: Constat[] } {
  const r = p.retouches3d;
  const constats: Constat[] = sansObjet(p, r.soudures, new Set(welds.map((w) => w.id)), 'Le cordon');
  const out = welds.flatMap((w): Weld[] => {
    const e = r.soudures[w.id];
    if (!e) return [w];
    if (e.efface) return [];
    return [{ ...w, throat: e.gorge ?? w.throat, length: e.longueur ?? w.length, type: e.type ?? w.type, continuous: e.continu ?? w.continuous }];
  });
  for (const s of r.souduresLibres) {
    if (!s.entre.every((id) => pieces.has(id))) {
      constats.push({ piece: `${PREFIXE.soudure}${s.id}`, nature: 'orpheline', message: 'Un cordon ajouté à la main relie une pièce qui n’existe plus : il n’est plus compté.' });
      continue;
    }
    out.push(weld(`${PREFIXE.soudure}${s.id}`, s.type, s.gorge, s.longueur, s.entre, s.at, 'cordon ajouté à la main', { continu: s.continu }));
  }
  return { welds: out, effaces: welds.filter((w) => r.soudures[w.id]?.efface), constats };
}

/** Pièces du modèle qu'un cordon peut relier. */
export const piecesDuModele = (members: readonly Member[], haunches: readonly Haunch[], plates: readonly Plate[]): Set<string> =>
  new Set([...members, ...haunches, ...plates].map((x) => x.id));
