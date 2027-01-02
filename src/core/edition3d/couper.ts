import { BOUTS, coupeDroite, sortant, type Bout, type CoupeDAbout } from '../geometry/coupeDAbout';
import { memberFrame, type Member } from '../geometry/member';
import { add, distance, dot, length, scale, sub, type Vec3 } from '../math/vec3';
import type { FreeMember, ProjectParams } from '../model/project';
import { A_LA_MAIN, estAjoutee, grugeage, placeDuTrou, trouALaPlace, type Entaille } from '../model/retouches3d';
import type { Hole } from '../geometry/holes';
import { buildProject } from '../build/buildProject';
import { fenteDuPlat } from '../build/connections/contreventement';
import { longueurAxe, plateFrame } from '../build/connections/geom';
import type { StructuralModel } from '../build/types';
import { boutVisible, placeDe, poserLibre } from './barres';
import { dansLeBloc } from './bloc';
import { sansOrphelines } from './effacer';
import { entailleDe } from './gruger';
import { translation } from './mouvement';
import { enBarreLibre, Recopie, type Creation } from './recopie';
import { ancrer, positionLibre } from './toles';

/**
 * COUPER une barre en deux, et JOINDRE deux barres bout à bout.
 *
 * Les barres d'origine s'effacent, d'autres prennent leur place. Ce qui tenait
 * aux premières tient aux secondes : le générateur repose échantignolles, jarrets
 * et goussets sur le métal qu'il trouve là, et ce que la main avait ajouté —
 * tôles, trous, cordons — passe sur le tronçon qui se trouve dessous.
 */

/** Plus court tronçon que l'on laisse (mm). */
export const TRONCON_MINI = 20;

/** Pourquoi une coupe n'est pas faite : trop près d'un bout, ou dans la longueur d'un jarret. */
export type RefusDeCoupe = 'bout' | 'jarret';

/** Retire la barre entre les abscisses `s0` et `s1` de son axe ; égales, elles la coupent d'un trait de scie. */
export function couper(p: ProjectParams, m: StructuralModel, id: string, s0: number, s1 = s0): Creation | RefusDeCoupe {
  const b = m.members.find((x) => x.id === id);
  if (!b) return 'bout';
  const [a, z] = [abscisse(b, boutVisible(b, 'start')), abscisse(b, boutVisible(b, 'end'))];
  const [debut, fin] = [Math.min(s0, s1), Math.max(s0, s1)];
  if (debut < a + tenue(m, b, 'start') || fin > z - tenue(m, b, 'end')) return 'bout';
  // Un jarret est soudé d'un bout à l'autre sous sa traverse : on ne scie pas l'une sans l'autre.
  for (const h of m.haunches) {
    if (h.porteur !== id) continue;
    const [x, y] = [abscisse(b, h.root), abscisse(b, h.tip)];
    if (fin > Math.min(x, y) && debut < Math.max(x, y)) return 'jarret';
  }
  /*
   * ⚠ Une barre peut dépasser son point de travail : un poteau monte jusqu'au-dessus de sa
   * traverse, une membrure de ferme traverse le poteau. Sciée au-delà, sa chute n'aurait plus
   * d'axe, ou un axe retourné : elle repart de son bout visible.
   */
  const [start, end] = noeudsDe(p, m, b);
  const [duNoeud, auNoeud] = [abscisse(b, start) < debut - TRONCON_MINI, abscisse(b, end) > fin + TRONCON_MINI];
  return remplacer(p, m, [b], [
    { de: b, start: duNoeud ? start : aLAbscisse(b, a), end: aLAbscisse(b, debut), coupes: { start: duNoeud ? 'gardee' : 'rase', end: 'droite' } },
    { de: b, start: aLAbscisse(b, fin), end: auNoeud ? end : aLAbscisse(b, z), coupes: { start: 'droite', end: auNoeud ? 'gardee' : 'rase' } },
  ]);
}

/** Ce qu'un tronçon doit garder à cet about (mm) : la fente entière du plat, si c'est le tube d'une diagonale. */
function tenue(m: StructuralModel, b: Member, bout: Bout): number {
  const fentes = m.plates.filter((pl) => pl.kind === 'plat-tube' && pl.porteur === b.id).map((pl) => fenteDuPlat(b, pl));
  return TRONCON_MINI + Math.max(0, ...fentes.filter((f) => (f.about === 'origine') === (bout === 'start')).map((f) => f.longueur));
}

/** D'où à où va une barre : ses points de travail, et pour une diagonale ceux de ses nœuds. */
const noeudsDe = (p: ProjectParams, m: StructuralModel, b: Member): readonly [Vec3, Vec3] =>
  b.role === 'contreventement' ? new Recopie(p, m).tendue(b) : [b.start, b.end];

/** Pourquoi deux barres ne se joignent pas. */
export type Refus = 'profil' | 'axe' | 'nombre';

/**
 * Une seule barre, d'un bout à l'autre de celles-ci. Elles doivent être du même
 * profil et dans le prolongement l'une de l'autre ; le vide entre elles se comble.
 *
 * ⚠ Menée sur ses files : la barre du générateur que ces deux moitiés rétablissent est celle de là-bas.
 */
export const joindre = (p: ProjectParams, m: StructuralModel, ids: readonly string[]): Creation | Refus =>
  dansLeBloc<Creation, Refus>(p, m, (q, n) => joindreSurSesFiles(q, n, ids));

function joindreSurSesFiles(p: ProjectParams, m: StructuralModel, ids: readonly string[]): Creation | Refus {
  const barres = ids.map((id) => m.members.find((x) => x.id === id)).filter((x) => x !== undefined);
  const [premiere] = barres;
  if (!premiere || barres.length < 2) return 'nombre';
  const { ax, az } = memberFrame(premiere);
  // Les deux moitiés d'une diagonale tiennent chacune à son nœud : leurs tubes s'écartent un peu l'un de l'autre.
  const [cos, ecart] = premiere.role === 'contreventement' ? [0.998, 100] : [0.99999, 1];
  for (const b of barres) {
    if (b.profileId !== premiere.profileId || b.role !== premiere.role || b.grade !== premiere.grade) return 'profil';
    const f = memberFrame(b);
    if (Math.abs(dot(f.ax, ax)) < cos || dot(f.az, az) < cos || Math.max(horsDeLAxe(premiere, b.start), horsDeLAxe(premiere, b.end)) > ecart) return 'axe';
  }
  const abouts = barres
    .flatMap((b) => noeudsDe(p, m, b).map((q, i) => ({ b, bout: BOUTS[i] as Bout, q, s: abscisse(premiere, q) })))
    .sort((x, y) => x.s - y.s);
  const [un, autre] = [abouts[0], abouts.at(-1)] as [(typeof abouts)[0], (typeof abouts)[0]];
  /*
   * Les deux moitiés d'une barre du générateur que l'on avait coupée : c'est
   * elle que l'on retrouve, et non une barre ajoutée qui lui ressemble.
   */
  const la = (b: Member, bout: Bout, noeud: Vec3, q: Vec3): boolean => Math.min(distance(noeud, q), distance(boutVisible(b, bout), q)) < 1;
  const rendue = effacees(p, m, premiere.role).find(
    ({ b, noeuds }) => b.role === premiere.role && b.profileId === premiere.profileId && la(b, 'start', noeuds[0], un.q) && la(b, 'end', noeuds[1], autre.q),
  )?.b;
  return remplacer(p, m, barres, [{ de: premiere, start: un.q, end: autre.q, coupes: { start: [un.b, un.bout], end: [autre.b, autre.bout] }, rendue }]);
}

/** Les barres que la main a effacées, telles que le générateur les poserait. */
function effacees(p: ProjectParams, m: StructuralModel, role: Member['role']): { readonly b: Member; readonly noeuds: readonly [Vec3, Vec3] }[] {
  const { barres } = p.retouches3d;
  if (role !== 'contreventement') return [...m.origines.values()].filter((o) => barres[o.id]?.efface).map((b) => ({ b, noeuds: [b.start, b.end] }));
  // Les diagonales se posent après l'ossature : il faut les refaire pour les revoir.
  const absentes = new Set(Object.keys(barres).filter((id) => barres[id]?.efface && !m.origines.has(id)));
  if (absentes.size === 0) return [];
  const sans = Object.fromEntries(Object.entries(barres).filter(([id]) => !absentes.has(id)));
  // Sans celles que la main a ajoutées : elles occuperaient les mêmes nœuds.
  const q = { ...p, freeMembers: p.freeMembers.filter((x) => x.role !== role), retouches3d: { ...p.retouches3d, barres: sans } };
  const n = buildProject(q);
  return n.members.filter((x) => absentes.has(x.id)).map((b) => ({ b, noeuds: noeudsDe(q, n, b) }));
}

/** D'où vient la coupe d'un about : de la barre d'origine — au ras du bout, s'il part de là —, d'une autre, ou d'équerre. */
type Provenance = 'gardee' | 'rase' | 'droite' | readonly [Member, Bout];

interface Troncon {
  readonly de: Member;
  readonly start: Vec3;
  readonly end: Vec3;
  readonly coupes: { readonly start: Provenance; readonly end: Provenance };
  /** Barre du générateur que ce tronçon rétablit. */
  readonly rendue?: Member | undefined;
}

function remplacer(p: ProjectParams, m: StructuralModel, anciennes: readonly Member[], troncons: readonly Troncon[]): Creation {
  const r = new Recopie(p, m);
  const { lx, c } = r;
  const retouches = p.retouches3d;
  for (const { id } of anciennes) {
    if (estAjoutee(id)) {
      c.barres.retirer(id);
      c.poser('barres', id, null);
    } else c.poser('barres', id, { efface: true });
    c.poser('trousDeBarre', id, null);
  }

  const posees = troncons.map((t) => {
    const nue: Member = { ...t.de, start: t.start, end: t.end };
    const l = longueurAxe(nue);
    const noms = r.serie(translation({ x: 0, y: 0, z: 0 }), true);
    const trous: Hole[] = [];
    const rebouches: string[] = [];
    const entailles: Entaille[] = [];
    for (const b of anciennes) {
      const pas = abscisse(nue, b.start);
      const sens = dot(memberFrame(b).ax, memberFrame(nue).ax) > 0 ? 1 : -1;
      const la = <H extends Pick<Hole, 's' | 'at'>>(h: H): H => ({ ...h, s: pas + sens * h.s, at: { y: sens * h.at.y, z: h.at.z } });
      const dedans = (h: { readonly s: number }): boolean => h.s > 0 && h.s < l;
      trous.push(...b.holes.filter((h) => h.from === A_LA_MAIN).map(la).filter(dedans));
      for (const x of retouches.trousDeBarre[b.id]?.rebouches ?? []) {
        const h = trouALaPlace(x, longueurAxe(b));
        if (h && dedans(la(h))) rebouches.push(placeDuTrou(la(h), l));
      }
      for (const e of retouches.barres[b.id]?.entailles ?? []) {
        const { s0, s1 } = grugeage(e, longueurAxe(b));
        const [x, y] = [pas + sens * s0, pas + sens * s1].sort((u, v) => u - v) as [number, number];
        if (y < 1 || x > l - 1) continue;
        // Entamée par le trait de scie, elle continue de l'autre côté : chaque tronçon en garde sa part.
        const cote = sens > 0 || e.side === 'sup' || e.side === 'inf' ? e.side : e.side === 'gauche' ? 'droite' : 'gauche';
        entailles.push(entailleDe({ s0: x, s1: y, depth: e.depth, side: cote }, l));
      }
    }
    const taillee = entailles.length > 0 ? entailles : undefined;
    const coupe = (bout: Bout): { readonly du: CoupeDAbout; readonly aLaMain: CoupeDAbout | undefined } => {
      const x = t.coupes[bout];
      if (x === 'droite') return { du: coupeDroite(bout), aLaMain: { ...coupeDroite(bout), franche: true } };
      const [b, autreBout] = typeof x === 'string' ? [t.de, bout] : x;
      const lue = enBarreLibre(b, {})[autreBout === 'start' ? 'coupeDebut' : 'coupeFin'] ?? coupeDroite(autreBout);
      const fiche = retouches.barres[b.id]?.[autreBout === 'start' ? 'coupeDebut' : 'coupeFin'];
      const tournee = ({ retrait, ...q }: CoupeDAbout): CoupeDAbout => ({
        ...q,
        retrait: x === 'rase' ? 0 : retrait,
        ...(autreBout === bout ? {} : { normale: { x: -q.normale.x, y: -q.normale.y, z: q.normale.z } }),
      });
      // Une barre rendue repart de son nœud, et non du bout visible d'où partait son tronçon.
      const depasse = t.rendue ? sortant(bout) * dot(sub(t[bout], t.rendue[bout]), memberFrame(nue).ax) : 0;
      const duNoeud = (q: CoupeDAbout): CoupeDAbout => (Math.abs(depasse) < 1 ? q : { ...q, retrait: q.retrait - depasse });
      return { du: tournee(lue), aLaMain: fiche && duNoeud(tournee(fiche)) };
    };
    const [d, f] = [coupe('start'), coupe('end')];
    let id = t.rendue?.id;
    if (id !== undefined) {
      r.rendue(id, trous, rebouches);
      c.poser('barres', id, { nuance: t.rendue?.grade === t.de.grade ? undefined : t.de.grade, coupeDebut: d.aLaMain, coupeFin: f.aLaMain, entailles: taillee });
    } else {
      const { id: _, ...neuve } = poserLibre(enBarreLibre(t.de, { label: t.de.position, coupeDebut: d.du, coupeFin: f.du }), { ...placeDe(t.de), start: t.start, end: t.end }) as FreeMember;
      id = r.neuve(neuve, trous, rebouches, { coupeDebut: d.aLaMain, coupeFin: f.aLaMain, entailles: taillee, sansGrugeage: retouches.barres[t.de.id]?.sansGrugeage });
    }
    for (const b of anciennes) noms.set(b.id, id);
    return { id, nue };
  });

  // Ce que la main avait soudé dessus : au tronçon qui se trouve en face.
  const dAnciennes = new Set(anciennes.map((b) => b.id));
  const face = (q: Vec3): (typeof posees)[0] =>
    posees.map((x) => ({ x, d: horsDuTroncon(x.nue, q) })).sort((a, b) => a.d - b.d)[0]?.x as (typeof posees)[0];
  for (const [id, t] of [...c.toles.toutes()]) {
    const pl = lx.toles.get(id);
    if (!pl || t.porteur === null || !dAnciennes.has(t.porteur)) continue;
    const vers = face(pl.origin);
    const { u, v } = plateFrame(pl);
    c.toles.poser(id, { ...positionLibre(t, ancrer(vers.nue, pl.origin, u, v)), porteur: vers.id });
  }
  for (const [id, s] of [...c.soudures.toutes()]) {
    if (!s.entre.some((x) => dAnciennes.has(x))) continue;
    const [a, b] = s.entre.map((x) => (dAnciennes.has(x) ? face(s.at).id : x)) as [string, string];
    if (a === b) c.soudures.retirer(id); // le cordon qui joignait les deux barres n'en fait plus qu'une
    else c.soudures.poser(id, { ...s, entre: [a, b] });
  }
  const { crees, doubles, ...fait } = r.rendre();
  return { ...sansOrphelines(p, m, fait), crees, doubles };
}

/* ------------------------------------------------------------------ */

const abscisse = (b: Member, q: Vec3): number => dot(sub(q, b.start), memberFrame(b).ax);
const aLAbscisse = (b: Member, s: number): Vec3 => add(b.start, scale(memberFrame(b).ax, s));

function horsDeLAxe(b: Member, q: Vec3): number {
  const s = abscisse(b, q);
  return length(sub(q, aLAbscisse(b, s)));
}

/** De combien un point dépasse les bouts d'un tronçon, le long de son axe. */
function horsDuTroncon(b: Member, q: Vec3): number {
  const s = abscisse(b, q);
  return Math.max(0, -s, s - longueurAxe(b));
}
