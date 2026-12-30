import { getProfile } from '../../catalog/index';
import { grilleDePlatine, hole, semellesDerrierePlatine, type Hole } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, cross, dot, normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { holeDiameter, minEdgeDistance, positionsDesAncrages, tigeDAncrage } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { premiereRangeeSousLePlat } from '../../model/teteDePoteau';
import type { Plate, PlateHole } from '../types';
import { consoleDeDebord, genou } from '../genou';
import { releveDuPortique } from '../buildFrame';
import { ridgeAngle, ridgeHeight } from '../../model/grid';
import { rectangle, surLAxe } from './geom';
import { trusquinage } from './goussets';

/**
 * Platines : pieds de poteaux, genoux traverse-poteau, faîtages.
 *
 * Une platine est SOUDÉE sur la pièce qu'elle termine et BOULONNÉE sur ce qui
 * lui fait face. C'est ce partage qui décide, pour chaque assemblage, laquelle
 * des deux pièces part percée en atelier — et cette décision est prise ici, une
 * seule fois, pour la tôle et pour la barre.
 */

/* ------------------------------------------------------------------ */
/* Pieds de poteaux                                                    */
/* ------------------------------------------------------------------ */

/**
 * Platine de pied soudée sous le poteau, avec ses tiges d'ancrage.
 * Le poteau lui-même n'est pas percé : la platine est soudée.
 */
export function piedsDePoteaux(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
): void {
  const cb = p.connections.columnBase;
  const { dTrou } = tigeDAncrage(cb);
  const trous: PlateHole[] = positionsDesAncrages(cb).map((at) => ({ at, d: dTrou }));

  for (const po of members.filter((m) => m.role === 'poteau')) {
    const f = memberFrame(po);
    // Repère de la tôle : elle est horizontale, sous le pied du poteau.
    // u suit la largeur de platine (X), v sa longueur (Y).
    const u = f.ay;
    const vAxe = f.az;

    plates.push({
      id: `${po.id}-PLP`,
      kind: 'platine-pied',
      grade: po.grade,
      thickness: cb.thickness,
      outline: rectangle(cb.width, cb.length),
      holes: trous,
      pairedWith: null,
      porteur: po.id,
      // La platine est sous le pied, sa face supérieure au contact de l'about.
      origin: add(po.start, scale(f.ax, -cb.thickness / 2)),
      u,
      v: vAxe,
      mark: '',
      position: `pied de poteau — ${po.position}`,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Têtes de poteaux sous ferme                                          */
/* ------------------------------------------------------------------ */

/** Épaisseur de la platine de tête d'un poteau qui reçoit une ferme (mm). */
export const EPAISSEUR_PLATINE_DE_TETE = 15;

/**
 * Distance de l'axe de l'entrait au dessus du poteau qui le porte : le dessous
 * de l'entrait, puis la platine de tête.
 *
 * ⚠ Le poteau montait jusqu'à l'axe de l'entrait, à travers son aile couchée.
 */
export function sousLEntrait(p: ProjectParams): number {
  const dessous = -Math.min(...sectionOutline(getProfile(p.truss.bottomChordProfile), 1).outer.map((q) => q.z));
  return dessous + EPAISSEUR_PLATINE_DE_TETE;
}

/**
 * Platine de tête soudée sur le poteau, boulonnée sous les ailes couchées des
 * cornières d'entrait — quatre boulons, deux par cornière, entre les semelles
 * du poteau où se serrent les écrous.
 */
export function tetesDePoteauxSousFerme(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  const bolt = p.connections.gusset.bolt;
  const d0 = holeDiameter(bolt);
  const cle = (0.75 * bolt.d) / Math.cos(Math.PI / 6);
  const entraits = members.filter((m) => m.role === 'membrure-inf');
  for (const po of members.filter((m) => m.role === 'poteau')) {
    const pr = getProfile(po.profileId);
    if (pr.shape !== 'I') continue;
    const f = memberFrame(po);
    const tete = add(po.end, scale(f.ax, -(sousLEntrait(p) - EPAISSEUR_PLATINE_DE_TETE / 2)));
    // Entre les semelles, l'écrou dégagé de la semelle et de son congé.
    const yb = Math.floor((pr.h / 2 - pr.tf - cle - 5) / 5) * 5;
    const trous: PlateHole[] = [];
    for (const c of entraits) {
      const fc = memberFrame(c);
      const prc = getProfile(c.profileId);
      if (prc.shape !== 'L' || Math.abs(c.start.x - po.end.x) > pr.b / 2) continue;
      const q = sub(v3(c.start.x, po.end.y, po.end.z), c.start);
      const sNoeud = dot(q, fc.ax);
      const ecart = sub(q, scale(fc.ax, sNoeud));
      if (Math.hypot(ecart.x, ecart.y, ecart.z) > 1) continue;
      // Ligne de trusquinage de l'aile couchée, comptée depuis le dos de la grande aile.
      const fibre = { y: -prc.cy + trusquinage({ a: prc.a2, t: prc.t, r: prc.r }, bolt), z: -prc.cz + prc.t / 2 };
      const abscisses = [sNoeud - yb / Math.abs(fc.ax.y || 1), sNoeud + yb / Math.abs(fc.ax.y || 1)];
      ajouter(c.id, abscisses.map((s) => hole(s, fibre, bolt, 'z', 'semelle-inf', `${po.id}-PLT`)));
      for (const s of abscisses) {
        const r = sub(add(c.start, add(scale(fc.ax, s), scale(fc.ay, fibre.y))), tete);
        trous.push({ at: { y: dot(r, f.ay), z: dot(r, f.az) }, d: d0 });
      }
    }
    if (trous.length === 0) continue;
    // ⚠ Aussi large qu'il le faut aux boulons : au nu d'un IPE 240, ceux d'un entrait en L 100
    // étaient sur la rive même de la platine.
    const largeur = Math.max(pr.b, 10 * Math.ceil((Math.max(...trous.map((t) => Math.abs(t.at.y))) + minEdgeDistance(bolt)) / 5));
    plates.push({
      id: `${po.id}-PLT`,
      kind: 'platine-about',
      grade: po.grade,
      thickness: EPAISSEUR_PLATINE_DE_TETE,
      outline: rectangle(largeur, pr.h),
      holes: trous,
      pairedWith: null,
      porteur: po.id,
      origin: tete,
      u: f.ay,
      v: f.az,
      mark: '',
      position: `platine de tête — appui de ferme — ${po.position}`,
    });
  }
}

/** Épaisseur d'une platine de pied de potelet (mm) : articulée, elle ne fléchit pas. */
export const EPAISSEUR_PIED_POTELET = 15;

/**
 * Pied de potelet : platine soudée, deux tiges d'ancrage.
 *
 * ⚠ Les potelets partaient sans pied : ni platine, ni tige, ni trace sur le plan
 * d'implantation. Le maçon coulait la longrine du pignon sans une réservation,
 * et le monteur recevait des poteaux à poser sur rien.
 *
 * Le pied est ARTICULÉ, comme le calcul le suppose : deux tiges sur l'axe
 * neutre de flexion forte, de part et d'autre de l'âme — le vent qui fléchit le
 * potelet ne les met pas en bras de levier. Elles ont le DIAMÈTRE des tiges de
 * poteaux — un seul gabarit de scellement sur le chantier —, leur longueur
 * suivant la platine plus mince qu'elles traversent. L'écartement loge la rondelle d'ancrage (2,5 d) entre l'âme et sa
 * soudure ; la platine déborde la section de 15 mm pour le cordon.
 */
export function piedsDePotelets(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
): void {
  const cb = p.connections.columnBase;
  const { bolt, dTrou } = tigeDAncrage(cb);
  const pince = Math.max(1.5 * dTrou, minEdgeDistance(bolt));
  const ep = EPAISSEUR_PIED_POTELET;
  const arrondi = (v: number): number => Math.ceil(v / 10) * 10;

  for (const po of members.filter((m) => m.role === 'potelet')) {
    const pr = getProfile(po.profileId);
    if (pr.shape !== 'I') continue;
    const f = memberFrame(po);
    const ecart = Math.ceil(pr.tw / 2 + 6 + 1.25 * bolt.d + 5);
    const largeur = arrondi(2 * Math.max(ecart + pince, pr.b / 2 + 15));
    const longueur = arrondi(pr.h + 30);
    plates.push({
      id: `${po.id}-PLP`,
      kind: 'platine-pied',
      grade: po.grade,
      thickness: ep,
      outline: rectangle(largeur, longueur),
      holes: [-1, 1].map((sy) => ({ at: { y: sy * ecart, z: 0 }, d: dTrou })),
      pairedWith: null,
      porteur: po.id,
      origin: add(po.start, scale(f.ax, -ep / 2)),
      u: f.ay,
      v: f.az,
      mark: '',
      position: `pied de potelet — ${po.position}`,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Genoux : platine d'about traverse-poteau                            */
/* ------------------------------------------------------------------ */

/**
 * Assemblage traverse-poteau.
 *
 * La traverse (renforcée par son jarret) se termine sur une platine d'about
 * verticale, SOUDÉE sur elle et boulonnée à travers la SEMELLE INTÉRIEURE du
 * poteau. La géométrie entière vient de `genou` — la même fonction qui a donné
 * au poteau sa coupe de tête et à la traverse sa coupe d'about.
 *
 * Conséquence sur le débit : la traverse n'est PAS percée — sa platine est
 * soudée — mais le poteau l'est, sur toute la hauteur de la platine.
 */
export function genoux(
  p: ProjectParams,
  members: readonly Member[],
  parId: Map<string, Member>,
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  const ep = p.connections.rafterToColumn;

  for (const po of members.filter((m) => m.role === 'poteau')) {
    const profilPoteau = getProfile(po.profileId);
    if (profilPoteau.shape !== 'I') continue;

    // La traverse assemblée sur ce poteau est celle dont un about est au point
    // de travail de sa tête.
    const traverse = members.find(
      (m) => m.role === 'traverse' && parId.has(m.id) && surLAxe(po.end, m, 2),
    );
    if (!traverse) continue;
    const autreBout =
      Math.hypot(traverse.start.x - po.end.x, traverse.start.y - po.end.y, traverse.start.z - po.end.z) < 2
        ? traverse.end
        : traverse.start;
    const g = genou(
      p,
      po.end,
      normalize(sub(autreBout, po.end)),
      po.profileId,
      traverse.profileId,
      p.frame.haunch.enabled,
    );

    const f = memberFrame(po);
    const dir = normalize(sub(autreBout, po.end));
    const tr = getProfile(traverse.profileId);
    const grille = grilleDePlatine({
      ...ep,
      hauteurUtile: g.platine.hauteurUtile,
      semelles:
        tr.shape === 'I'
          ? semellesDerrierePlatine(tr.h, tr.tf, Math.max(0.2, Math.hypot(dir.x, dir.y)), g.platine.hauteurUtile)
          : [],
      premiere: premiereRangeeSousLePlat(p, profilPoteau, pente(dir)),
    });
    const signe = g.platine.centre.y > po.end.y ? 1 : -1;
    const zSemelle = (signe * profilPoteau.h) / 2;
    // Le poteau est vertical, son abscisse est l'altitude depuis le pied. La
    // grille est centrée sur la bande utile, pas sur la tôle qui déborde en bas.
    const sCentre = g.platine.zGrille - po.start.z;
    const decalage = g.platine.zGrille - g.platine.centre.z;

    ajouter(
      po.id,
      grille.map((q) =>
        hole(
          sCentre + q.z,
          { y: q.y, z: zSemelle },
          ep.bolt,
          'z',
          signe > 0 ? 'semelle-sup' : 'semelle-inf',
          // Provenance : la platine avec laquelle ces trous font paire.
          `${po.id}-PLA`,
        ),
      ),
    );

    plates.push({
      id: `${po.id}-PLA`,
      kind: 'platine-about',
      grade: traverse.grade,
      thickness: ep.thickness,
      outline: rectangle(g.platine.largeur, g.platine.hauteur),
      holes: grille.map((q) => ({ at: { y: q.y, z: q.z + decalage }, d: holeDiameter(ep.bolt) })),
      // Elle se boulonne sur la SEMELLE du poteau, pas sur une autre tôle : ses
      // boulons sont déjà comptés côté poteau.
      pairedWith: null,
      /*
       * ⚠ SOUDÉE SUR LA TRAVERSE, boulonnée sur le poteau. Son identifiant est
       * tiré du poteau — c'est lui qui la localise et que citent ses perçages —
       * et la règle de rattachement par préfixe la soudait donc au poteau : le
       * plan du poteau montrait une platine à souder sur sa semelle, celui de la
       * traverse un about nu. Le porteur se déclare, il ne se devine pas.
       */
      porteur: traverse.id,
      origin: g.platine.centre,
      u: f.ay,
      v: v3(0, 0, 1),
      mark: '',
      position: `platine d’about traverse-poteau — ${po.position}`,
    });
  }
}

/** Pente d'une barre qui part du poteau (tangente) : positive quand elle monte. */
const pente = (d: Vec3): number => d.z / Math.max(1e-9, Math.hypot(d.x, d.y));

/**
 * Platine de CONSOLE DE DÉBORD, boulonnée sur la semelle EXTÉRIEURE du poteau :
 * deux rangées, aux fibres hautes et basses, suffisent à reprendre le moment
 * d'un porte-à-faux de quelques décimètres.
 */
export function consoles(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  const ep = p.connections.rafterToColumn;
  for (const co of members.filter((m) => m.role === 'console')) {
    const po = members.find(
      (m) => m.role === 'poteau' && Math.hypot(m.end.x - co.start.x, m.end.y - co.start.y, m.end.z - co.start.z) < 2,
    );
    if (!po || getProfile(po.profileId).shape !== 'I') continue;
    const dir = normalize(sub(co.end, co.start));
    const c = consoleDeDebord(p, po.end, dir, po.profileId, co.profileId);
    const profilPoteau = getProfile(po.profileId);
    const f = memberFrame(po);
    const decalage = c.platine.zGrille - c.platine.centre.z;
    const premiere = profilPoteau.shape === 'I' ? premiereRangeeSousLePlat(p, profilPoteau, pente(dir)) : 0;
    const grille = grilleDePlatine({ ...ep, rows: 2, hauteurUtile: c.platine.hauteurUtile, premiere });
    const signe = c.platine.centre.y > po.end.y ? 1 : -1;
    const id = `${co.id}-PLC`;

    ajouter(
      po.id,
      grille.map((q) =>
        hole(
          c.platine.zGrille - po.start.z + q.z,
          { y: q.y, z: (signe * profilPoteau.h) / 2 },
          ep.bolt,
          'z',
          signe > 0 ? 'semelle-sup' : 'semelle-inf',
          id,
        ),
      ),
    );
    plates.push({
      id,
      kind: 'platine-about',
      grade: co.grade,
      thickness: ep.thickness,
      outline: rectangle(c.platine.largeur, c.platine.hauteur),
      holes: grille.map((q) => ({ at: { y: q.y, z: q.z + decalage }, d: holeDiameter(ep.bolt) })),
      pairedWith: null,
      porteur: co.id,
      origin: c.platine.centre,
      u: f.ay,
      v: v3(0, 0, 1),
      mark: '',
      position: `platine de console — ${co.position}`,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Faîtage                                                             */
/* ------------------------------------------------------------------ */

/**
 * Assemblage de faîtage : les deux traverses se terminent chacune sur une
 * platine, les deux platines étant boulonnées l'une contre l'autre. Aucune des
 * traverses n'est percée. Les platines sont dans le plan bissecteur des deux
 * versants : d'aplomb quand ils sont égaux, penchées sinon.
 */
/**
 * Dimensions de la platine de faîtage — largeur selon la semelle, hauteur selon
 * l'âme —, affleurant le dessus de traverse ; `dessous` est sa profondeur sous
 * le point de travail du faîtage, mesurée le long d'elle.
 *
 * ⚠ Exportée parce que le potelet placé sous le faîtage doit s'arrêter sous
 * elle : la platine déborde la traverse de `overhang` vers le bas, et le potelet,
 * arrêté sous la semelle de la traverse, la traversait de quarante millimètres.
 */
export function dimensionsPlatineDeFaitage(
  p: ProjectParams,
  profilTraverse: string,
): { largeur: number; hauteur: number; hauteurUtile: number; dessus: number; dessous: number } {
  const ep = p.connections.ridge;
  const h = getProfile(profilTraverse).h;
  const hauteurUtile = p.frame.ridgeHaunch.enabled ? p.frame.ridgeHaunch.depth : getProfile(profilTraverse).h;
  const sousJarret = p.frame.ridgeHaunch.enabled ? Math.max(0, p.frame.ridgeHaunch.depth - h) : 0;
  /*
   * ⚠ Les deux traverses rencontrent leurs platines sous le même angle, même quand les versants
   * n'ont pas la même pente : la même tôle sert des deux côtés. Réglée sur le plus raide, elle
   * laissait dépasser les semelles en haut et descendait trop bas.
   */
  const angle = ridgeAngle(p.grid);
  const aplomb = h / 2 / Math.cos(angle);
  const retrait = ep.thickness * Math.tan(angle);
  const dessous = Math.ceil(retrait + aplomb + sousJarret + ep.overhang);
  const dessus = Math.floor(aplomb - retrait);
  return { largeur: getProfile(profilTraverse).b + 2 * ep.overhang, hauteur: dessus + dessous, hauteurUtile, dessus, dessous };
}

/** Semelles derrière la platine de faîtage : le calcul de l'assemblage lit les mêmes. */
export function semellesDuFaitage(
  p: ProjectParams,
  hauteur: number,
  profilTraverse = p.frame.rafterProfile,
): [number, number][] {
  const tr = getProfile(profilTraverse);
  if (tr.shape !== 'I') return [];
  return semellesDerrierePlatine(tr.h, tr.tf, Math.cos(ridgeAngle(p.grid)), hauteur);
}

export function faitages(p: ProjectParams, members: readonly Member[], plates: Plate[]): void {
  const ep = p.connections.ridge;
  // ⚠ Par traverse : celle d'un portique de pignon distinct n'a pas la hauteur des autres.
  const trousDe = (profil: string): PlateHole[] => {
    const hauteur = dimensionsPlatineDeFaitage(p, profil).hauteurUtile;
    return grilleDePlatine({ ...ep, hauteurUtile: hauteur, semelles: semellesDuFaitage(p, hauteur, profil) }).map(
      (g) => ({ at: g, d: holeDiameter(ep.bolt) }),
    );
  };

  // Deux platines de faîtage se font face à chaque sommet : on les apparie, pour
  // que la boulonnerie ne soit pas comptée deux fois.
  const auFaitage = members
    .filter((m) => m.role === 'traverse')
    .filter((m) => Math.max(m.start.z, m.end.z) > Math.min(m.start.z, m.end.z));
  const partenaire = new Map<string, string>();
  for (const a of auFaitage) {
    const sommetA = a.end.z > a.start.z ? a.end : a.start;
    for (const b of auFaitage) {
      if (a === b) continue;
      const sommetB = b.end.z > b.start.z ? b.end : b.start;
      if (Math.hypot(sommetA.x - sommetB.x, sommetA.y - sommetB.y, sommetA.z - sommetB.z) < 2) {
        partenaire.set(`${a.id}-PLF`, `${b.id}-PLF`);
      }
    }
  }

  if (p.grid.roofType === 'monopente') return;
  const zFaitage = ridgeHeight(p.grid);
  for (const tr of members.filter((m) => m.role === 'traverse')) {
    const f = memberFrame(tr);
    // Le faîtage est l'about le plus haut de la traverse…
    const auBout = tr.end.z > tr.start.z;
    const sommet = auBout ? tr.end : tr.start;
    /*
     * … à condition d'être AU FAÎTAGE. ⚠ Sur une traverse en deux tronçons, l'about
     * le plus haut du tronçon bas est leur joint : il recevait une platine de faîtage
     * boulonnée sur rien — que la boulonnerie comptait, faute de mieux, en tiges
     * d'ancrage.
     */
    if (Math.abs(sommet.z - zFaitage - releveDuPortique(p, Number(tr.id.split('-')[0]))) > 1) continue;

    // ⚠ La platine est soudée sur la FACE DE COUPE, pas perpendiculairement à
    // l'axe : au faîtage la coupe est verticale, la platine l'est donc aussi.
    // C'est le plan de coupe qui donne son orientation, jamais l'axe de la barre.
    const plan = auBout ? tr.cutEnd : tr.cutStart;
    const n = normalize(plan.normal);
    const u = f.ay;
    const v = normalize(cross(u, n));
    const vHaut = v.z >= 0 ? v : scale(v, -1);
    const sens = v.z >= 0 ? 1 : -1;

    /*
     * ⚠ La platine AFFLEURE le dessus de la traverse et ne déborde que vers le
     * bas, comme au genou. Centrée sur l'axe, celle d'un faîtage à jarret
     * dépassait de cent millimètres au-dessus de la semelle : dans les pannes
     * faîtières, et sous la couverture.
     */
    // Plan moyen de la platine : entre la face de coupe et le plan du faîtage.
    const o = add(sommet, scale(n, -ep.thickness / 2));
    const { largeur, hauteur, hauteurUtile, dessus } = dimensionsPlatineDeFaitage(p, tr.profileId);
    const centre = dessus - hauteur / 2;
    // La grille se compte depuis le bord haut de la tôle, dans son repère (u, v).
    const decalage = sens * ((hauteur - hauteurUtile) / 2);

    plates.push({
      id: `${tr.id}-PLF`,
      kind: 'platine-about',
      grade: tr.grade,
      thickness: ep.thickness,
      outline: rectangle(largeur, hauteur),
      // ⚠ Le repère (u, v) de la tôle peut être retourné : la grille se compte vers le haut.
      holes: trousDe(tr.profileId).map((h) => ({ ...h, at: { y: h.at.y, z: sens * h.at.z + decalage } })),
      pairedWith: partenaire.get(`${tr.id}-PLF`) ?? null,
      porteur: tr.id,
      origin: add(o, scale(vHaut, centre)),
      u,
      v,
      mark: '',
      position: `platine de faîtage — ${tr.position}`,
    });
  }
}
