import { buildEnveloppe, hauteurDuPan, nuDeFacade, type IdPan, type PanneauEnveloppe } from '../core/build/enveloppe';
import type { StructuralModel } from '../core/build/types';
import { blocDeplace } from '../core/edition3d/bloc';
import type { Pt2 } from '../core/geometry/section';
import { add, cross, dot, scale, v3, type Vec3 } from '../core/math/vec3';
import { couleurDeTeinte, systemeEnveloppe, type EmploiEnveloppe, type SystemeEnveloppe } from '../core/model/enveloppe';
import type { FaceOuverture } from '../core/model/ouvertures';
import type { ProjectParams } from '../core/model/project';
import { idDePan } from './affichage';
import { creteDe, formeDePan } from './geometrie/enveloppe';
import { formeDeTuyau, formePliee } from './geometrie/faconne';
import { mener, type Forme, type Pose } from './geometrie/forme';
import { droit, type Bout } from './geometrie/prisme';
import { MOTIF, type Surface } from './gpu/table';
import { mate, piece, type PieceVue } from './pieces';

/**
 * HABILLAGE — la couverture et le bardage, tels qu'on les commande.
 *
 * Les pans viennent de la même géométrie que la nomenclature et la planche de
 * calepinage. S'y ajoutent les façonnés qu'elle compte au mètre : sans faîtière ni
 * rives, un bâtiment couvert reste un assemblage de plaques.
 *
 * ⚠ Rien de cela n'est dans le modèle de charpente : ni dans les débits, ni dans la
 * masse d'acier, ni dans la maquette IFC.
 */

/** Jeu qui garde un façonné devant la crête qu'il couvre (mm). */
const JEU = 3;

/** Enveloppe masquée. ⚠ Toujours la MÊME liste : une vue ne se refait que si on lui en donne une autre. */
export const SANS_HABILLAGE: readonly PieceVue[] = [];

/** @param model la charpente : celle que la main a déplacée d'un bloc emporte sa couverture et son bardage. */
export function piecesDHabillage(p: ProjectParams, model: StructuralModel | null = null): PieceVue[] {
  const t = model && blocDeplace(p, model)?.mouvement;
  const l = surLesFiles(p);
  return t ? l.map((x) => ({ ...x, pose: mener(x.pose, t) })) : l;
}

function surLesFiles(p: ProjectParams): PieceVue[] {
  const pans = buildEnveloppe(p);
  const e = p.enveloppe;
  const systeme = (n: EmploiEnveloppe): SystemeEnveloppe => systemeEnveloppe(e[n].systeme);
  const laque = (n: EmploiEnveloppe, motif: number): PieceVue['aspect'] => {
    const surface: Surface = { ...mate(parseInt(couleurDeTeinte(e[n].teinte).slice(1), 16)), motif };
    return () => surface;
  };

  const versants = pans.filter((x) => x.nature === 'couverture');
  const facades = pans.filter((x) => x.nature === 'bardage');
  const crete = { couverture: 0, bardage: 0 };
  for (const x of pans) crete[x.nature] = creteDe(x, systeme(x.nature));

  const faconnes = (n: EmploiEnveloppe, l: readonly Faconne[]): PieceVue[] =>
    l.map((f) => piece('', 'enveloppe', f.forme, laque(n, MOTIF.faconne), f.suit.map(idDePan)));
  return [
    ...pans.map((x) => piece(idDePan(x.id), 'enveloppe', formeDePan(x, systeme(x.nature)), laque(x.nature, MOTIF.bac))),
    ...faconnes('couverture', [...faitiere(versants, crete.couverture), ...rives(versants, crete.couverture), ...eauxPluviales(p, versants, facades, crete.bardage)]),
    ...faconnes('bardage', [...angles(facades, versants, crete.bardage), ...facades.flatMap((f) => [...bavette(f, crete.bardage), ...encadrements(f, crete.bardage)])]),
  ];
}

/** Un façonné, et les pans avec lesquels il se montre et se cache. */
interface Faconne {
  readonly forme: Forme;
  readonly suit: readonly IdPan[];
}

const X = v3(1, 0, 0);
const Y = v3(0, 1, 0);
const Z = v3(0, 0, 1);

/** Point d'un pan : abscisse de pose, cote suivant les ondes, hauteur au-dessus des appuis. */
const surPan = (pan: PanneauEnveloppe, s: number, v: number, h: number): Vec3 =>
  add(add(pan.origine, scale(pan.pose, s)), add(scale(pan.ondes, v), scale(pan.normale, h)));

/* ------------------------------------------------------------------ */
/* Toiture                                                             */
/* ------------------------------------------------------------------ */

/** Aile d'un façonné posé sur les crêtes de la couverture, et son pli de bord (mm). */
const AILE = { faitiere: 250, rive: 170, bord: 14 } as const;

/** Faîtière double pente, ou de rive haute quand il n'y a qu'un versant. */
function faitiere(versants: readonly PanneauEnveloppe[], crete: number): Faconne[] {
  const [a, b] = versants;
  if (!a) return [];
  const h = crete + 2 * JEU;
  const [sommet, autre] = [surPan(a, 0, hauteurDuPan(a, 0), h), b && surPan(b, 0, hauteurDuPan(b, 0), h)];
  // Les crêtes des deux versants se rejoignent au-dessus du faîtage.
  const det = b ? a.ondes.y * b.ondes.z - a.ondes.z * b.ondes.y : 0;
  const t = b && autre ? ((autre.y - sommet.y) * b.ondes.z - (autre.z - sommet.z) * b.ondes.y) / det : 15;
  const o = add(sommet, scale(a.ondes, t));
  const aile = (pan: PanneauEnveloppe): Pt2[] => [
    { y: -AILE.faitiere * pan.ondes.y - AILE.bord * pan.normale.y, z: -AILE.faitiere * pan.ondes.z - AILE.bord * pan.normale.z },
    { y: -AILE.faitiere * pan.ondes.y, z: -AILE.faitiere * pan.ondes.z },
  ];
  const retombee: Pt2[] = [{ y: 0, z: -(crete + 130) }];
  const ligne = [...aile(a), { y: 0, z: 0 }, ...(b ? aile(b).reverse() : retombee)];
  return [{ forme: formePliee(ligne, droit(-12), droit(a.largeur + 12), { x: X, y: Y, z: Z, o }), suit: versants.map((x) => x.id) }];
}

/** Rives de pignon : une aile sur les crêtes, une retombée devant le bardage. */
function rives(versants: readonly PanneauEnveloppe[], crete: number): Faconne[] {
  return versants.flatMap((pan) => {
    const y = cross(pan.normale, pan.ondes);
    // Coupes d'aplomb : les rives des deux versants se rejoignent au faîtage.
    const aplomb = -pan.normale.y / pan.ondes.y;
    return [0, pan.largeur].map((s) => {
      const dehors = dot(y, pan.pose) * (s === 0 ? -1 : 1);
      const ligne = ([[-AILE.rive, crete - AILE.bord], [-AILE.rive, crete + JEU], [8, crete + JEU], [8, -150], [18, -162]] as const)
        .map(([d, z]) => ({ y: d * dehors, z }));
      const pose: Pose = { x: pan.ondes, y, z: pan.normale, o: surPan(pan, s, 0, 0) };
      return { forme: formePliee(ligne, { x: 0, py: 0, pz: aplomb }, { x: hauteurDuPan(pan, s), py: 0, pz: aplomb }, pose), suit: [pan.id] };
    });
  });
}

/** Rayon de la gouttière et de la descente (mm). */
const GOUTTIERE = 75;
const DESCENTE = 50;
/** Une descente dessert vingt mètres de gouttière au plus, comme dans la nomenclature. */
const PAR_DESCENTE = 20_000;

/** Gouttière demi-ronde sous chaque égout, et ses descentes le long du bardage. */
function eauxPluviales(p: ProjectParams, versants: readonly PanneauEnveloppe[], facades: readonly PanneauEnveloppe[], crete: number): Faconne[] {
  if (!p.enveloppe.couverture.gouttieres) return [];
  return versants.flatMap((pan) => {
    const vers = -Math.sign(pan.ondes.y);
    const face: FaceOuverture = vers < 0 ? 'long-pan-gauche' : 'long-pan-droit';
    const facade = facades.find((f) => f.id === face);
    const o = add(pan.origine, v3(0, vers * 30, -10));
    const demiRond = Array.from({ length: 9 }, (_, k) => {
      const a = Math.PI * (1 + k / 8);
      return { y: GOUTTIERE * Math.cos(a), z: GOUTTIERE * Math.sin(a) };
    });
    const gouttiere = formePliee(demiRond, droit(0), droit(pan.largeur), { x: X, y: Y, z: Z, o }, true);

    // Le tuyau part du fond de la gouttière, revient contre la façade et descend au sol.
    const fond = o.z - GOUTTIERE;
    const axe = p.grid.span * (vers < 0 ? 0 : 1) + vers * (nuDeFacade(p, face) + (facade ? crete : 0) + 30 + DESCENTE);
    const recul = axe - o.y;
    const [coude, pied] = [fond - 90, 120 - fond];
    const chemin = [v3(4, 0, 0), v3(-90, 0, 0), v3(coude - Math.abs(recul) * 0.7 - fond, 0, recul), v3(pied, 0, recul), v3(pied - 70, 0, recul + vers * 90)];
    const n = Math.max(1, Math.ceil(pan.largeur / PAR_DESCENTE));
    const descentes = Array.from({ length: n }, (_, k) => {
      const s = 300 + (n > 1 ? (k * (pan.largeur - 600)) / (n - 1) : 0);
      const x = degager(pan.origine.x + s, facade);
      return formeDeTuyau(chemin, DESCENTE, { x: Z, y: X, z: Y, o: v3(x, o.y, fond) });
    });
    return [gouttiere, ...descentes].map((forme) => ({ forme, suit: [pan.id] }));
  });
}

/** Écarte une descente de la porte devant laquelle elle tomberait. */
function degager(x: number, facade: PanneauEnveloppe | undefined): number {
  const genee = facade?.percements.find((t) => x > facade.origine.x + t.s0 - 200 && x < facade.origine.x + t.s1 + 200);
  if (!facade || !genee) return x;
  const [a, b] = [facade.origine.x + genee.s0 - 200, facade.origine.x + genee.s1 + 200];
  return x - a < b - x ? a : b;
}

/* ------------------------------------------------------------------ */
/* Façades                                                             */
/* ------------------------------------------------------------------ */

/** Repère d'un façonné filé à l'horizontale : y vers l'extérieur, z vers le haut. */
function auLong(f: PanneauEnveloppe, s0: number, s1: number, v: number): { pose: Pose; debut: Bout; fin: Bout } {
  const x = cross(f.normale, f.ondes);
  const l = [s0, s1].map((s) => s * dot(x, f.pose)) as [number, number];
  return { pose: { x, y: f.normale, z: f.ondes, o: surPan(f, 0, v, 0) }, debut: droit(Math.min(...l)), fin: droit(Math.max(...l)) };
}

/** Bavette au pied du bardage, interrompue au droit des portes. */
function bavette(f: PanneauEnveloppe, crete: number): Faconne[] {
  const portes = f.percements.filter((t) => t.v0 <= 1).flatMap((t) => [t.s0, t.s1]);
  const bords = [0, ...portes, f.largeur];
  const ligne = [{ y: -2, z: 40 }, { y: -2, z: -3 }, { y: crete + 22, z: -12 }, { y: crete + 22, z: -45 }];
  return bords.flatMap((s0, i): Faconne[] => {
    const s1 = bords[i + 1];
    if (i % 2 === 1 || s1 === undefined || s1 - s0 < 1) return [];
    const { pose, debut, fin } = auLong(f, s0, s1, 0);
    return [{ forme: formePliee(ligne, debut, fin, pose), suit: [f.id] }];
  });
}

/** Aile d'encadrement sur le bardage, et retour dans l'ouverture (mm). */
const CADRE = { aile: 70, retour: 60 } as const;

function encadrements(f: PanneauEnveloppe, crete: number): Faconne[] {
  const pli = (d: number, h: number): readonly (readonly [number, number])[] => [[d, crete - 10], [d, h], [0, h], [0, -CADRE.retour]];
  const h = crete + JEU;
  return f.percements.flatMap((t) => {
    const traverse = (v: number, sens: 1 | -1): Forme => {
      const { pose, debut, fin } = auLong(f, t.s0 - CADRE.aile, t.s1 + CADRE.aile, v);
      return formePliee(pli(CADRE.aile, h).map(([d, y]) => ({ y, z: d * sens })), debut, fin, pose);
    };
    const y = cross(f.normale, f.ondes);
    const montant = (s: number, vers: 1 | -1): Forme => {
      const dehors = dot(y, f.pose) * vers;
      return formePliee(pli(CADRE.aile, h).map(([d, z]) => ({ y: d * dehors, z })), droit(t.v0), droit(t.v1), { x: f.ondes, y, z: f.normale, o: surPan(f, s, 0, 0) });
    };
    return [montant(t.s0, -1), montant(t.s1, 1), traverse(t.v1, 1), ...(t.v0 > 1 ? [traverse(t.v0, -1)] : [])].map((forme) => ({ forme, suit: [f.id] }));
  });
}

/** Angles sortants, là où deux façades bardées se rejoignent. */
function angles(facades: readonly PanneauEnveloppe[], versants: readonly PanneauEnveloppe[], crete: number): Faconne[] {
  const h = crete + JEU;
  const [longs, pignons] = [facades.filter((f) => f.normale.x === 0), facades.filter((f) => f.normale.y === 0)];
  return longs.flatMap((lp) =>
    pignons.map((pi) => {
      const [ox, oy] = [pi.normale.x, lp.normale.y];
      const o = v3(pi.origine.x + ox * h, lp.origine.y + oy * h, lp.origine.z);
      const ligne = [{ y: -120 * ox, z: -13 * oy }, { y: -120 * ox, z: 0 }, { y: 0, z: 0 }, { y: 0, z: -120 * oy }, { y: -13 * ox, z: -120 * oy }];
      // Il s'arrête sous la couverture, dont il suit la pente.
      const v = versants.find((x) => (oy < 0) === (x.ondes.y > 0)) ?? versants[0];
      const pente = v ? v.ondes.z / v.ondes.y : 0;
      const haut = v ? v.origine.z + (o.y - v.origine.y) * pente - o.z : hauteurDuPan(lp, 0);
      const pose: Pose = { x: Z, y: X, z: Y, o };
      return { forme: formePliee(ligne, droit(0), { x: haut, py: 0, pz: pente }, pose), suit: [lp.id, pi.id] };
    }),
  );
}
