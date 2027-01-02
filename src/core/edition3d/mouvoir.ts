import type { Bout } from '../geometry/coupeDAbout';
import { memberFrame, sectionPointAt, type Member } from '../geometry/member';
import { add, distance, dot, scale, sub, type Vec3 } from '../math/vec3';
import type { FreeMember, ProjectParams } from '../model/project';
import { estAjoutee } from '../model/retouches3d';
import { plateFrame } from '../build/connections/geom';
import type { StructuralModel } from '../build/types';
import { attendre, boutVisible, corriger, ecrireBarre, emmenee, LES_DEUX, mener, noeudsDe, placeDe, poserLibre, reprisParUnNoeud, sansSesNoeuds, type Attendu, type Place, type Tenue } from './barres';
import { auNanometre, Carnet, type Retouche } from './carnet';
import { estLeBatiment, lexique, SUIVEURS, type Lexique } from './lexique';
import { translation, type Mouvement } from './mouvement';
import { enBarreLibre, Recopie, tournee } from './recopie';
import { ancrer, positionLibre } from './toles';

/**
 * DÉPLACER, TOURNER, RETOURNER, ÉTIRER.
 *
 * Les pièces désignées suivent le mouvement ; ce que le générateur assemble sur
 * elles les suit de lui-même. Une pièce qui en suit une autre, désignée avec
 * elle, n'est donc PAS déplacée une seconde fois.
 */

export interface Designation {
  /** Pièces prises entières. */
  readonly pieces: Iterable<string>;
  /** Abouts pris seuls, pour étirer. */
  readonly bouts?: Iterable<AboutDesigne>;
}

export interface AboutDesigne {
  readonly piece: string;
  readonly bout: Bout;
}

export const deplacer = (p: ProjectParams, m: StructuralModel, pieces: Iterable<string>, t: Mouvement): Retouche => mouvoir(p, m, { pieces }, t);

export const etirer = (p: ProjectParams, m: StructuralModel, d: Designation, pas: Vec3): Retouche => mouvoir(p, m, d, translation(pas));

export function mouvoir(p: ProjectParams, m: StructuralModel, d: Designation, t: Mouvement): Retouche {
  const lx = lexique(m);
  const c = new Carnet(p);
  const bouts = new Map<string, ReadonlySet<Bout>>();
  const entieres = new Set<string>();
  for (const id of d.pieces) {
    if (lx.barres.has(id)) bouts.set(id, LES_DEUX);
    else if (lx.jarrets.has(id) || lx.toles.has(id) || lx.cordons.has(id)) entieres.add(id);
  }
  for (const { piece, bout } of d.bouts ?? []) {
    if (lx.barres.has(piece)) bouts.set(piece, new Set([...(bouts.get(piece) ?? []), bout]));
  }
  const prise = (id: string): boolean => bouts.has(id) || entieres.has(id);
  const menee = (id: string): boolean => lx.meneurs(id).some(prise);
  const dUnBloc = (id: string): boolean => entieres.has(id) || bouts.get(id)?.size === 2;

  /*
   * Un autre about, tiré avec celui-ci, part-il du même point ? ⚠ Relevés avant le premier geste :
   * le carnet, lui, a déjà mené les barres qui précèdent.
   */
  const traces = [...bouts].flatMap(([id, pris]) => [...pris].map((bout) => ({ id, q: (c.barres.lire(id) ?? (lx.barres.get(id) as Member))[bout] })));
  const enCoin = (id: string, q: Vec3): boolean => traces.some((x) => x.id !== id && distance(x.q, q) < 1);

  /* Les barres, chacune vers sa place. */
  const places = new Map<string, Place>();
  const attendus: Attendu[] = [];
  const tenues = new Map<string, Tenue>();
  for (const [id, pris] of bouts) {
    const b = lx.barres.get(id) as Member;
    // Partie avec tout ce qui la mène, une pièce garde auprès d'elles la place que la main lui a donnée.
    if (SUIVEURS.has(b.role) && !estAjoutee(id) && bouts.size > 1 && [id, ...lx.meneurs(id)].every(dUnBloc)) {
      const noeuds = noeudsDe(c, m, id);
      tenues.set(id, { place: mener(placeDe(b), t, pris), noeuds: noeuds && [t.point(noeuds[0]), t.point(noeuds[1])] });
    }
    if (menee(id)) continue;
    // Une barre ajoutée part de l'axe que la main a tracé, pas de celui qu'un nœud a repris.
    const libre = c.barres.lire(id);
    const vers = mener(libre ? { ...placeDe(b), ...pointsTires(b, libre, pris, t, enCoin) } : placeDe(b), t, pris);
    if (distance(vers.start, vers.end) < 1) continue;
    places.set(id, vers);
    ecrireBarre(c, p, m, id, libre || pris.size === 1 ? vers : mener(sansSesNoeuds(p, c, m, b, dUnBloc), t, pris), pris);
    if (pris.size === 1) for (const bout of pris) rattacher(c, id, bout);
    if (reprisParUnNoeud(b)) for (const bout of pris) attendus.push(attendre(b, bout, mener(placeDe(b), t, pris), t));
  }
  suivreALaMain(p, c, lx, m, places, bouts);

  /*
   * Jarrets et tôles désignés, que rien ne mène. ⚠ Le bâtiment parti d'un bloc, le générateur l'y suit,
   * et repose là-bas les siens comme ici : détachés de leur traverse, ses jarrets n'en suivaient plus le réglage.
   */
  const entier = estLeBatiment(m, [...bouts.keys()].filter(dUnBloc));
  const reposee = (id: string): boolean => entier && !estAjoutee(id);
  const passees = (id: string): Mouvement | null => (entieres.has(id) && !menee(id) ? t : null);
  for (const h of m.haunches) {
    const x = reposee(h.id) ? null : passees(h.id) ?? soudeSur(lx, places, h.porteur, scale(add(h.root, h.tip), 0.5), h.id);
    if (!x) continue;
    const libre = c.jarrets.lire(h.id);
    const place = { racine: auNanometre(x.point(h.root)), pointe: auNanometre(x.point(h.tip)), bas: x.direction(h.down) };
    if (libre) c.jarrets.poser(h.id, { ...libre, ...place });
    else {
      // Un jarret du générateur n'a pas de place à lui : détaché de sa traverse, il devient une pièce ajoutée.
      c.poser('jarrets', h.id, { efface: true });
      c.jarrets.ajouter({ profil: h.profileId, nuance: h.grade, hauteur: h.rootDepth, libelle: h.position, ...place });
    }
  }
  for (const id of entieres) {
    const pl = lx.toles.get(id);
    if (!pl) continue;
    const libre = c.toles.lire(id);
    if (libre) {
      // Écrite dans le repère de sa barre, elle la suit — que la main mène celle-ci, ou la pièce à laquelle elle tient.
      if (libre.porteur !== null && (places.has(libre.porteur) || menee(libre.porteur))) continue;
      const porteur = libre.porteur === null ? undefined : lx.barres.get(libre.porteur);
      const f = plateFrame(pl);
      c.toles.poser(id, positionLibre(libre, ancrer(porteur, t.point(pl.origin), t.direction(f.u), t.direction(f.v))));
    } else if (!menee(id) && !reposee(id)) {
      const r = c.lire('toles', id) ?? {};
      const f = plateFrame(pl);
      c.completer('toles', id, {
        deplacement: auNanometre(add(r.deplacement ?? NUL, sub(t.point(pl.origin), pl.origin))),
        ...(t.pas ? {} : { u: t.direction(f.u), v: t.direction(f.v) }),
      });
    }
  }
  /*
   * ⚠ Décalée de cinq centimètres vers le nord, puis menée avec un bâtiment qui fait demi-tour, une
   * platine est décalée vers le sud : son écart tourne avec la barre qui la porte.
   */
  for (const [id, r] of Object.entries(p.retouches3d.toles)) {
    const pl = lx.toles.get(id);
    if (!pl || !(r.deplacement || r.u || r.v) || (passees(id) && !reposee(id))) continue;
    const vers = pl.porteur === null ? undefined : places.get(pl.porteur);
    const x = vers ? emmenee(lx.barres.get(pl.porteur as string) as Member, vers, pl.origin) : reposee(id) || (pl.porteur !== null && dUnBloc(pl.porteur)) ? t : null;
    if (x && !x.pas) c.completer('toles', id, tournee(r, x));
  }
  for (const [id, s] of [...c.soudures.toutes()]) {
    const w = lx.cordons.get(id);
    if (w && (prise(id) || w.between.some(prise))) c.soudures.poser(id, { ...s, at: auNanometre(t.point(s.at)) });
  }
  return corriger(p, c, attendus, tenues);
}

const NUL: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * D'où partent les abouts d'une barre ajoutée que l'on mène.
 *
 * ⚠ Arrêté contre l'âme d'une poutre, l'about VISIBLE est en deçà du point tracé, et c'est lui que
 * la main tire le long de la barre : partie du point tracé, une longueur tapée serait fausse du recul.
 * Tiré avec celui d'une autre barre, tracé au même point, il y reste avec lui.
 */
function pointsTires(b: Member, libre: FreeMember, pris: ReadonlySet<Bout>, t: Mouvement, enCoin: (id: string, q: Vec3) => boolean): Pick<Place, 'start' | 'end'> {
  const { ax } = memberFrame(b);
  const tire = (bout: Bout): boolean => pris.size === 1 && pris.has(bout) && t.pas !== null && Math.abs(dot(t.pas, ax)) > 1e-6 && b.arretes?.includes(bout) === true && !enCoin(b.id, libre[bout]);
  return { start: tire('start') ? boutVisible(b, 'start') : libre.start, end: tire('end') ? boutVisible(b, 'end') : libre.end };
}

/** Un about scié que l'on tire ailleurs peut de nouveau s'assembler : la coupe reste, et n'est plus franche. */
function rattacher(c: Carnet, id: string, bout: Bout): void {
  const cle = bout === 'start' ? 'coupeDebut' : 'coupeFin';
  const coupe = c.lire('barres', id)?.[cle];
  if (!coupe?.franche) return;
  const { franche: _, ...reste } = coupe;
  const droite = Math.abs(reste.retrait) < 1e-3 && Math.abs(reste.normale.x) > 1 - 1e-9;
  c.completer('barres', id, { [cle]: droite ? undefined : reste });
}

/** Mouvement d'une pièce soudée sur une barre qui vient de bouger, quand le générateur ne l'emmène pas de lui-même. */
function soudeSur(lx: Lexique, places: ReadonlyMap<string, Place>, porteur: string | null, pres: Vec3, id: string): Mouvement | null {
  const vers = porteur === null || !(estAjoutee(id) || estAjoutee(porteur)) ? undefined : places.get(porteur);
  return vers ? emmenee(lx.barres.get(porteur as string) as Member, vers, pres) : null;
}

/**
 * Ce qui a été AJOUTÉ à la main suit comme ce que pose le générateur : la
 * cornière recopiée part avec sa traverse et glisse sous sa panne, la diagonale
 * et la lierne ajoutées gardent leurs bouts sur les pièces qui les portent.
 *
 * ⚠ Et ce que le générateur avait posé sur une barre AJOUTÉE — l'échantignolle
 * restée sur la moitié d'une traverse coupée — devient ajouté à son tour quand
 * cette barre s'en va : là où il l'avait mise, il n'y a plus rien pour la tenir.
 */
function suivreALaMain(p: ProjectParams, c: Carnet, lx: Lexique, m: StructuralModel, places: ReadonlyMap<string, Place>, bouts: ReadonlyMap<string, ReadonlySet<Bout>>): void {
  if (places.size === 0) return;
  const passage = (id: string, q: Vec3): Mouvement | null => {
    const vers = places.get(id);
    return vers ? emmenee(lx.barres.get(id) as Member, vers, q) : null;
  };
  const ajoutees = new Set([...places.keys()].filter(estAjoutee));
  const suiveuses = [
    ...[...c.barres.toutes()].map(([id]) => id),
    ...(ajoutees.size === 0 ? [] : m.members.filter((b) => !estAjoutee(b.id) && lx.meneurs(b.id).some((x) => ajoutees.has(x))).map((b) => b.id)),
  ];
  const ecrire = (b: Member, nue: FreeMember, vers: Place): void => {
    if (distance(vers.start, nue.start) < 0.01 && distance(vers.end, nue.end) < 0.01) return;
    if (estAjoutee(b.id)) return ecrireBarre(c, p, m, b.id, vers, LES_DEUX);
    const { id: _, ...reste } = poserLibre(nue, vers);
    c.poser('barres', b.id, { efface: true });
    c.barres.ajouter(reste);
  };
  for (const id of suiveuses) {
    if (bouts.has(id)) continue;
    const b = lx.barres.get(id);
    if (!b) continue;
    if (b.role === 'attache' || b.role === 'equerre') {
      const milieu = scale(add(b.start, b.end), 0.5);
      const porteur = b.porteur === null ? null : passage(b.porteur, milieu);
      const portees = lx.percees(id);
      if (!porteur && !portees.some((x) => places.has(x))) continue;
      const t0 = porteur ?? translation(NUL);
      const axe = memberFrame({ ...(lx.barres.get(b.porteur ?? '') ?? b), ...(places.get(b.porteur ?? '') ?? {}) }).ax;
      const mene = sub(t0.point(milieu), milieu);
      // Sous une panne partie seule, la cornière glisse ; entre deux pannes qui se séparent, elle reste.
      const glissements = portees.map((x) => dot(sub(passage(x, milieu)?.point(milieu) ?? milieu, add(milieu, mene)), axe));
      const s = glissements.length > 0 && Math.max(...glissements) - Math.min(...glissements) < 0.5 ? (glissements[0] as number) : 0;
      const pas = scale(axe, s);
      const vers = mener(placeDe(b), t0, LES_DEUX);
      ecrire(b, enBarreLibre(b, { label: b.position }), { ...vers, start: add(vers.start, pas), end: add(vers.end, pas) });
      continue;
    }
    const appuis =
      b.role === 'contreventement'
        ? lx.appuis(id)
        : b.role === 'lierne'
          ? { start: traversee(lx, id, b.start), end: traversee(lx, id, b.end) }
          : null;
    if (!appuis) continue;
    const [start, end] = new Recopie(p, m).tendue(b);
    const libre = c.barres.lire(id) ?? { ...enBarreLibre(b, { label: b.position }), start, end };
    const deplaces = (['start', 'end'] as const).map((bout) => {
      const t = appuis[bout] ? passage(appuis[bout] as string, libre[bout]) : null;
      return t ? t.point(libre[bout]) : libre[bout];
    }) as [Vec3, Vec3];
    if (distance(deplaces[0], deplaces[1]) < 1) continue;
    ecrire(b, libre, mener({ ...placeDe(b), start: deplaces[0], end: deplaces[1] }, translation(NUL), new Set(['start'])));
  }
}

/** La panne que traverse cette lierne, à ce bout. */
function traversee(lx: Lexique, lierne: string, q: Vec3): string | null {
  let mieux: string | null = null;
  let dMin = 100;
  for (const id of lx.percees(lierne)) {
    const x = lx.barres.get(id) as Member;
    const f = memberFrame(x);
    for (const h of x.holes) {
      const d = h.from === lierne ? distance(sectionPointAt(f, x.start, h.s, h.at), q) : Infinity;
      if (d < dMin) [mieux, dMin] = [id, d];
    }
  }
  return mieux;
}
