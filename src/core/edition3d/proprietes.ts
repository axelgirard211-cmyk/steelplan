import { findProfile } from '../catalog/index';
import type { SteelGradeId } from '../catalog/types';
import { donneUnJarret } from '../geometry/jarret';
import { memberFrame, type Member, type MemberRole } from '../geometry/member';
import type { WeldType } from '../geometry/weld';
import { add, dot, normalize, scale, sub, v3 } from '../math/vec3';
import type { FreeMember, ProjectParams } from '../model/project';
import type { Face } from '../model/retouches3d';
import { longueurAxe, plateFrame } from '../build/connections/geom';
import { deportDeProfil, faceDAppui } from '../build/retouches/barres';
import type { Haunch, Plate, StructuralModel } from '../build/types';
import { demi } from './ajuster';
import { blocDeplace } from './bloc';
import { auNanometre, Carnet, type Retouche } from './carnet';
import { lexique } from './lexique';

/**
 * CHANGER LES PROPRIÉTÉS d'une pièce, ou de cent à la fois.
 *
 * Chaque champ s'applique aux pièces qui l'ont : une nuance vaut pour toutes, une
 * épaisseur pour les tôles, une gorge pour les cordons. Rendue à la valeur du
 * générateur, une propriété cesse d'être une retouche.
 */
export interface Proprietes {
  readonly profil?: string;
  readonly nuance?: SteelGradeId;
  readonly libelle?: string;
  /** Ce que la barre EST pour le générateur, qui l'assemble en conséquence ; barres ajoutées seulement. */
  readonly role?: MemberRole;
  readonly epaisseur?: number;
  /** Longueur d'un jarret ou d'un cordon (mm). */
  readonly longueur?: number;
  readonly hauteur?: number;
  readonly gorge?: number;
  readonly type?: WeldType;
  readonly continu?: boolean;
}

export function changer(p: ProjectParams, m: StructuralModel, pieces: Iterable<string>, x: Proprietes): Retouche {
  const lx = lexique(m);
  const c = new Carnet(p);
  if (x.profil !== undefined && !findProfile(x.profil)) return c.rendre();
  for (const id of pieces) {
    const b = lx.barres.get(id);
    const h = lx.jarrets.get(id);
    const pl = lx.toles.get(id);
    if (b) changerBarre(p, m, c, b, x);
    else if (h) changerJarret(c, h, x);
    else if (pl) changerTole(c, pl, m, x);
    else if (lx.cordons.has(id)) changerCordon(c, id, x);
  }
  return c.rendre();
}

/** La face par laquelle une barre tient aux autres, lue sur ses files : le bâtiment déplacé d'un bloc a emporté ses façades. */
function faceTenue(p: ProjectParams, m: StructuralModel, b: Member, role = b.role): Face {
  const bloc = blocDeplace(p, m);
  return faceDAppui(p, { ...((bloc && lexique(bloc.modele).barres.get(b.id)) ?? b), role });
}

function changerBarre(p: ProjectParams, m: StructuralModel, c: Carnet, b: Member, x: Proprietes): void {
  const libre = c.barres.lire(b.id);
  if (!libre) {
    const deja = c.lire('barres', b.id);
    // Ce qu'en fait le générateur : l'écrire dans la retouche la ferait survivre à un réglage qui la change.
    const o = m.origines.get(b.id) ?? (deja ? null : b);
    const rendu = x.profil === o?.profileId;
    c.completer('barres', b.id, {
      ...(x.profil === undefined ? {} : { profil: rendu ? undefined : x.profil, face: rendu ? undefined : (deja?.face ?? faceTenue(p, m, b)) }),
      ...(x.nuance === undefined ? {} : { nuance: x.nuance === o?.grade ? undefined : x.nuance }),
    });
    return;
  }
  const { role: ancien, ...sansRole } = libre;
  const role = x.role ?? ancien ?? 'libre';
  const profil = x.profil ?? libre.profile;
  // Comme une barre du générateur, elle garde la face par laquelle elle tient aux autres.
  const pas = profil === libre.profile ? v3(0, 0, 0) : scale(memberFrame(b).az, deportDeProfil(libre.profile, profil, faceTenue(p, m, b, role)));
  const neuve: FreeMember = {
    ...sansRole,
    profile: profil,
    grade: x.nuance ?? libre.grade,
    label: x.libelle ?? libre.label,
    start: auNanometre(add(libre.start, pas)),
    end: auNanometre(add(libre.end, pas)),
    ...(role === 'libre' ? {} : { role }),
  };
  c.barres.poser(b.id, neuve);
}

/** ⚠ On copie sur lui les propriétés d'une cornière : il en prend la nuance, et garde le I où il se taille. */
function changerJarret(c: Carnet, h: Haunch, x: Proprietes): void {
  const profil = x.profil !== undefined && donneUnJarret(x.profil) ? x.profil : undefined;
  const libre = c.jarrets.lire(h.id);
  if (libre) {
    const vers = normalize(sub(libre.pointe, libre.racine));
    c.jarrets.poser(h.id, {
      ...libre,
      profil: profil ?? libre.profil,
      nuance: x.nuance ?? libre.nuance,
      hauteur: x.hauteur ?? libre.hauteur,
      libelle: x.libelle ?? libre.libelle,
      ...(x.longueur === undefined ? {} : { pointe: auNanometre(add(libre.racine, scale(vers, x.longueur))) }),
    });
    return;
  }
  c.completer('jarrets', h.id, {
    ...(profil === undefined ? {} : { profil }),
    ...(x.nuance === undefined ? {} : { nuance: x.nuance }),
    ...(x.longueur === undefined ? {} : { longueur: x.longueur }),
    ...(x.hauteur === undefined ? {} : { hauteur: x.hauteur }),
  });
}

function changerTole(c: Carnet, pl: Plate, m: StructuralModel, x: Proprietes): void {
  const libre = c.toles.lire(pl.id);
  if (!libre) {
    c.completer('toles', pl.id, {
      ...(x.epaisseur === undefined ? {} : { epaisseur: x.epaisseur }),
      ...(x.nuance === undefined ? {} : { nuance: x.nuance }),
    });
    return;
  }
  const epaisseur = x.epaisseur ?? libre.epaisseur;
  const pas = (contact(pl, m) * (libre.epaisseur - epaisseur)) / 2;
  // Les axes d'une tôle ajoutée sont écrits dans le repère de sa barre, et leur produit y donne la normale.
  const { u, v } = libre;
  const n = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
  c.toles.poser(pl.id, {
    ...libre,
    epaisseur,
    nuance: x.nuance ?? libre.nuance,
    libelle: x.libelle ?? libre.libelle,
    origine: pas === 0 ? libre.origine : auNanometre(add(libre.origine, scale(normalize(n), pas))),
  });
}

/** Côté par lequel une tôle ajoutée touche sa barre porteuse : c'est l'autre face qui bouge quand elle épaissit. */
function contact(pl: Plate, m: StructuralModel): 1 | 0 | -1 {
  const b = m.members.find((x) => x.id === pl.porteur);
  if (!b) return 0;
  const { n } = plateFrame(pl);
  const { ax } = memberFrame(b);
  const d = sub(pl.origin, b.start);
  const s = dot(d, ax);
  // Contre un about, ou contre une face.
  const [ecart, corps] = Math.abs(dot(n, ax)) > 0.999 ? [s < longueurAxe(b) / 2 ? -s : longueurAxe(b) - s, 0] : [-dot(sub(d, scale(ax, s)), n), demi(b, n)];
  const cote = Math.sign(Math.abs(dot(n, ax)) > 0.999 ? ecart * dot(n, ax) : ecart);
  return Math.abs(Math.abs(ecart) - corps - pl.thickness / 2) < 1 ? (cote as 1 | 0 | -1) : 0;
}

function changerCordon(c: Carnet, id: string, x: Proprietes): void {
  const libre = c.soudures.lire(id);
  const champs = {
    ...(x.gorge === undefined ? {} : { gorge: x.gorge }),
    ...(x.longueur === undefined ? {} : { longueur: x.longueur }),
    ...(x.type === undefined ? {} : { type: x.type }),
    ...(x.continu === undefined ? {} : { continu: x.continu }),
  };
  if (libre) c.soudures.poser(id, { ...libre, ...champs });
  else c.completer('soudures', id, champs);
}
