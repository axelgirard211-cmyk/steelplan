import { getProfile } from '../../catalog/index';
import { lireCoupe, poserCoupe, type CoupeDAbout } from '../../geometry/coupeDAbout';
import { memberFrame, squareCut, type CutPlane, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, cross, distance, dot, EZ, length, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { epaisseurDeTole, reglagesDuGenou, seSuivent } from '../connections/liaisons';
import { sousLEntrait } from '../connections/platines';
import { consoleDeDebord, genou } from '../genou';
import { facesDuPortique, jeuSousTraverse, teteSous } from '../secondaire/coiffe';
import { dansLePignon, pignonAuDessus, premiereFace } from '../sousFaces';
import type { Constat, Haunch } from '../types';

/**
 * REFERMER LES NŒUDS du portique après une retouche.
 *
 * Changer le profil d'un poteau ou d'une traverse, relever un faîtage, avancer un
 * poteau de deux cents millimètres : les pièces se touchent encore, mais plus aux
 * mêmes points. Le nœud se reprend ici comme le générateur l'aurait posé —
 * points de travail ramenés à la rencontre des axes, traverse recoupée au nu de
 * sa platine, tête de poteau dans le plan de la toiture, racine de jarret.
 *
 * ⚠ Seulement tant que les deux pièces restent À PORTÉE l'une de l'autre. Au-delà
 * d'une hauteur de profil, la main n'a pas ajusté l'assemblage, elle l'a défait :
 * on laisse les pièces où elle les a mises, et on le dit.
 *
 * Refermer un nœud que le générateur vient de poser ne change rien : c'est la
 * même géométrie, prise sur les pièces au lieu des paramètres.
 */
export interface Ossature {
  readonly members: readonly Member[];
  readonly haunches: readonly Haunch[];
}

export interface OssatureFermee {
  readonly members: Member[];
  readonly haunches: Haunch[];
  readonly constats: Constat[];
  /** Abouts que leur nœud a repris, « 2-TG|start », et la pièce à laquelle il les tient. */
  readonly clos: ReadonlyMap<string, string>;
}

/** Écart admis entre les plans de deux pièces d'un même nœud (mm). */
const HORS_PLAN = 2;

/** Jusqu'où un about peut se déplacer pour rejoindre son nœud : un peu plus d'une hauteur de profil. */
const portee = (a: Member, b: Member): number => 1.25 * Math.max(getProfile(a.profileId).h, getProfile(b.profileId).h);

/** Ce qui doit rester d'une pièce de l'autre côté de son nœud pour qu'on l'y assemble (mm). */
const RESTE_MINI = 20;

/** Ramené à ce point, cet about laisse-t-il à la pièce sa longueur et son sens ? ⚠ La chute d'un poteau scié au-dessus de son genou s'y retournait. */
function atteint(m: Member, bout: 'start' | 'end', w: Vec3): boolean {
  const { ax } = memberFrame(m);
  return (bout === 'end' ? dot(sub(w, m.start), ax) : dot(sub(m.end, w), ax)) >= RESTE_MINI;
}

/**
 * ⚠ LES SIENS D'ABORD. Chaque about n'a qu'un nœud, et le garde tant que la pièce avec laquelle le
 * générateur l'avait assemblé reste à portée. Un poteau recopié à trente centimètres du sien,
 * aussi près du genou que lui, emmenait la traverse, la console et leur diagonale.
 *
 * @param aReprendre la pièce a-t-elle changé ? Un nœud dont aucune pièce n'a changé reste tel quel.
 * @param avant      paires poteau-traverse et traverse-traverse que le générateur avait assemblées
 */
export function fermerLesNoeuds(p: ProjectParams, o: Ossature, aReprendre: (id: string) => boolean, avant: Ossature): OssatureFermee {
  const pieces = new Map(o.members.map((m) => [m.id, m]));
  const jarrets = new Map(o.haunches.map((h) => [h.id, h]));
  const constats: Constat[] = [];
  const coupee: Contexte['coupee'] = (id, bout) => coupeALaMain(p, id, bout);
  const ctx: Contexte = { p, pieces, jarrets, clos: new Map(), tenus: new Set(), coupee, detache: (id, bout) => coupee(id, bout)?.franche === true };

  const de = (role: Member['role']): Member[] => o.members.filter((m) => m.role === role);
  const [poteaux, traverses, consoles, entraits] = [de('poteau'), de('traverse'), de('console'), de('membrure-inf')];
  const fermes = new Set<string>();
  /** Assemble ces deux pièces, si l'une d'elles ou leur tôle a changé et si elles sont à portée. */
  const assembler = (a: Member, b: Member): boolean => {
    const faite = noeudsPossibles(ctx, a, b).some(([toles, fermer]) => [a.id, b.id, ...toles].some(aReprendre) && fermer());
    if (faite) fermes.add(`${a.id}|${b.id}`);
    return faite;
  };

  const siennes = pairesAssemblees(avant);
  for (const [x, bx, y, by] of siennes) {
    const [a, b] = [pieces.get(x.id), pieces.get(y.id)];
    if (!a || !b || assembler(a, b) || aReprendre(x.id) || aReprendre(y.id)) continue;
    // Ni l'une ni l'autre n'a bougé : leur nœud tient toujours.
    if (y.role !== 'console') ctx.tenus.add(cleDAbout(x.id, bx));
    ctx.tenus.add(cleDAbout(y.id, by));
  }
  for (const po of poteaux) if (!traverses.some((tr) => fermes.has(`${po.id}|${tr.id}`) || assembler(po, tr)) && aReprendre(po.id)) poserSousLEntrait(ctx, po.id, entraits);
  for (const co of consoles) poteaux.some((po) => assembler(po, co));
  for (const [i, a] of traverses.entries()) for (const b of traverses.slice(i + 1)) assembler(a, b);

  for (const pt of avant.members) if (pt.role === 'potelet') coifferLePotelet(ctx, pt, avant, aReprendre);

  for (const [x, bx, y, by] of siennes) {
    const [px, py] = [pieces.get(x.id), pieces.get(y.id)];
    if (!px || !py || (!aReprendre(x.id) && !aReprendre(y.id))) continue;
    if (fermes.has(`${x.id}|${y.id}`) || fermes.has(`${y.id}|${x.id}`) || distance(px[bx], py[by]) < 1) continue;
    constats.push({ piece: x.id, nature: 'noeud', message: `${nomDe(x)} et ${nomDe(y)} ne se rejoignent plus : leur assemblage n’est plus posé.` });
  }
  return { members: o.members.map((m) => pieces.get(m.id) as Member), haunches: o.haunches.map((h) => jarrets.get(h.id) as Haunch), constats, clos: ctx.clos };
}

interface Contexte {
  readonly p: ProjectParams;
  readonly pieces: Map<string, Member>;
  readonly jarrets: Map<string, Haunch>;
  readonly clos: Map<string, string>;
  /** Abouts qui ont trouvé leur nœud : personne d'autre ne les prend. ⚠ La tête d'un poteau reçoit une traverse ET une console. */
  readonly tenus: Set<string>;
  /** Coupe donnée à la main à cet about, s'il y en a une : elle passe avant celle du nœud. */
  readonly coupee: (id: string, bout: 'start' | 'end') => CoupeDAbout | undefined;
  /** La main a-t-elle scié la pièce ici ? Les moitiés d'une traverse coupée près du genou ne s'y referment pas toutes les deux. */
  readonly detache: (id: string, bout: 'start' | 'end') => boolean;
}

/** Les nœuds où ces deux pièces peuvent se rejoindre, avec les tôles qui en règlent l'épaisseur. */
function noeudsPossibles(ctx: Contexte, a: Member, b: Member): readonly (readonly [toles: readonly string[], fermer: () => boolean])[] {
  if (a.role === 'poteau') {
    return b.role === 'console' ? [[[`${b.id}-PLC`], () => fermerLaConsole(ctx, b.id, a.id)]] : [[[`${a.id}-PLA`, `${a.id}-PF`], () => fermerLeGenou(ctx, a.id, b.id)]];
  }
  return [
    [[`${a.id}-PLF`, `${b.id}-PLF`], () => fermerLeFaitage(ctx, a.id, b.id)],
    [[`${a.id}-PLR`, `${b.id}-PLR`], () => fermerLeRaccord(ctx, a.id, b.id) || fermerLeRaccord(ctx, b.id, a.id)],
  ];
}

const coupeALaMain = (p: ProjectParams, id: string, bout: 'start' | 'end'): CoupeDAbout | undefined => {
  const r = p.retouches3d.barres[id];
  return bout === 'start' ? r?.coupeDebut : r?.coupeFin;
};

/* ------------------------------------------------------------------ */
/* Genou, console, appui de ferme                                      */
/* ------------------------------------------------------------------ */

function fermerLeGenou(ctx: Contexte, idPoteau: string, idTraverse: string): boolean {
  const po = ctx.pieces.get(idPoteau) as Member;
  const tr = ctx.pieces.get(idTraverse) as Member;
  if (getProfile(po.profileId).shape !== 'I') return false;
  const w = croisement(po, tr);
  if (!w) return false;
  const about = distance(tr.start, w) <= distance(tr.end, w) ? 'start' : 'end';
  const r = portee(po, tr);
  if (distance(tr[about], w) > r || distance(po.end, w) > r || ctx.detache(tr.id, about) || ctx.detache(po.id, 'end')) return false;
  if (!atteint(tr, about, w) || !atteint(po, 'end', w) || !prendre(ctx, [po.id, 'end'], [tr.id, about])) return false;
  const vers = normalize(sub(about === 'start' ? tr.end : tr.start, w));
  const axePoteau = normalize(sub(w, po.start));
  const jarret = jarretAuBout(ctx, tr, about);
  const g = genou(ctx.p, w, vers, po.profileId, tr.profileId, jarret?.rootDepth ?? 0, { ...reglagesDuGenou(ctx.p, po), axePoteau });
  ctx.pieces.set(po.id, abouter(ctx, po, 'end', w, g.coupePoteau, tr));
  ctx.pieces.set(tr.id, abouter(ctx, tr, about, w, g.coupeTraverse, po));
  // Un jarret est soudé sous la traverse : raccourcie, elle l'emmène.
  if (jarret) enraciner(ctx, jarret, add(g.racineJarret, scale(vers, recul(ctx, tr.id, about, g.coupeTraverse))), vers, scale(axePoteau, -1));
  return true;
}

function fermerLaConsole(ctx: Contexte, idConsole: string, idPoteau: string): boolean {
  const co = ctx.pieces.get(idConsole) as Member;
  const po = ctx.pieces.get(idPoteau) as Member;
  if (getProfile(po.profileId).shape !== 'I') return false;
  const w = croisement(po, co);
  if (!w || distance(co.start, w) > portee(po, co) || distance(po.end, w) > portee(po, co) || ctx.detache(co.id, 'start')) return false;
  if (!atteint(co, 'start', w) || !atteint(po, 'end', w) || !prendre(ctx, [co.id, 'start'])) return false;
  const c = consoleDeDebord(ctx.p, w, normalize(sub(co.end, w)), po.profileId, co.profileId, reglagesDuGenou(ctx.p, po, `${co.id}-PLC`));
  ctx.pieces.set(co.id, abouter(ctx, co, 'start', w, c.coupe, po));
  return true;
}

/** Tête de poteau sous une ferme : ramenée sous l'entrait, à l'aplomb du poteau. */
function poserSousLEntrait(ctx: Contexte, idPoteau: string, entraits: readonly Member[]): void {
  const po = ctx.pieces.get(idPoteau) as Member;
  if (ctx.detache(po.id, 'end')) return;
  for (const e of entraits) {
    // Les deux cornières de l'entrait sont de part et d'autre du plan de la ferme.
    const w = croisement(po, ctx.pieces.get(e.id) as Member, getProfile(po.profileId).b / 2);
    if (!w || distance(po.end, w) > portee(po, e) || !atteint(po, 'end', w)) continue;
    const axe = normalize(sub(w, po.start));
    ctx.pieces.set(po.id, abouter(ctx, po, 'end', w, squareCut(sub(w, scale(axe, sousLEntrait(ctx.p, e.profileId))), axe, 1), e));
    return;
  }
}

/**
 * Tête d'un potelet de pignon : au même JEU sous ce qui le coiffe. Une traverse de
 * pignon plus haute descendrait dans le potelet ; plus basse, elle laisserait un
 * vide que son attache de tête n'est pas faite pour franchir.
 */
function coifferLePotelet(ctx: Contexte, avant: Member, generee: Ossature, aReprendre: (id: string) => boolean): void {
  const po = ctx.pieces.get(avant.id);
  if (!po || ctx.coupee(po.id, 'end')) return;
  const tete = ctx.p.truss.enabled ? teteSousLEntrait(ctx, avant, po, generee, aReprendre) : teteSousLesTraverses(ctx, avant, po, generee, aReprendre);
  if (tete) ctx.pieces.set(po.id, abouter(ctx, po, 'end', tete.coupe.point, tete.coupe, tete.avec));
}

/** La coupe d'un potelet sous ce qui le coiffe, et la barre qui la lui donne. */
interface Tete {
  readonly coupe: CutPlane;
  readonly avec: Member;
}

/** Sous un portique, jarrets et platines de faîtage compris : la règle du générateur, sur les pièces que la main a laissées. */
function teteSousLesTraverses(ctx: Contexte, avant: Member, po: Member, generee: Ossature, aReprendre: (id: string) => boolean): Tete | null {
  const tete = teteDansSonPignon(ctx.p, po, { members: [...ctx.pieces.values()], haunches: [...ctx.jarrets.values()] });
  if (!tete) return null;
  const etait = aReprendre(po.id) ? null : teteDansSonPignon(ctx.p, avant, generee);
  if (etait && distance(etait.coupe.point, tete.coupe.point) < 1e-6 && distance(etait.coupe.normal, tete.coupe.normal) < 1e-9) return null;
  return distance(tete.coupe.point, po.end) > tete.portee || !atteint(po, 'end', tete.coupe.point) ? null : tete;
}

/** Sa coupe de tête, et jusqu'où la suivre avant de dire que le nœud s'est défait (mm). */
function teteDansSonPignon(p: ProjectParams, po: Member, o: Ossature): (Tete & { readonly portee: number }) | null {
  const { ax, ay, az } = memberFrame(po);
  const pignon = ax.z < 0.5 ? null : pignonAuDessus(po, o.members);
  if (!pignon) return null;
  const faces = facesDuPortique(p, pignon, o.haunches);
  const pr = getProfile(po.profileId);
  const demi = (pr.b * Math.abs(dot(ay, pignon.axe)) + pr.h * Math.abs(dot(az, pignon.axe))) / 2;
  let [point, pente] = [po.end, 0];
  // Un potelet d'aplomb garde sa place le long du pignon ; penché, il en change en montant.
  for (let k = 0; k < 4; k++) {
    const t = teteSous(faces, dansLePignon(point, pignon.axe).y, demi, jeuSousTraverse(p));
    if (!Number.isFinite(t.z)) return null;
    [point, pente] = [add(po.start, scale(ax, (t.z - po.start.z) / ax.z)), t.pente];
  }
  const normal = pente === 0 ? ax : normalize(sub(EZ, scale(pignon.axe, pente)));
  const avec = premiereFace(faces, dansLePignon(point, pignon.axe).y)?.traverse;
  return avec ? { coupe: { point, normal }, avec, portee: Math.max(...pignon.traverses.map((t) => portee(po, t))) } : null;
}

/** Sous une ferme : à la même distance du dessous de l'entrait. */
function teteSousLEntrait(ctx: Contexte, avant: Member, po: Member, generee: Ossature, aReprendre: (id: string) => boolean): Tete | null {
  const entraits = generee.members.filter((m) => m.role === 'membrure-inf');
  const dessus0 = pieceAuDessus(avant, entraits);
  const dessus1 = pieceAuDessus(po, entraits.flatMap((m) => ctx.pieces.get(m.id) ?? []));
  if (!dessus0 || !dessus1 || ![po.id, dessus0.piece.id, dessus1.piece.id].some(aReprendre)) return null;
  const axe = memberFrame(po).ax;
  const tete = sub(dessus1.q, scale(axe, distance(dessus0.q, avant.end)));
  return distance(tete, po.end) > portee(po, dessus1.piece) || !atteint(po, 'end', tete) ? null : { coupe: squareCut(tete, axe, 1), avec: dessus1.piece };
}

/** La pièce que l'axe du potelet rencontre au-dessus de sa tête, et le point de sa sous-face qu'il touche. */
function pieceAuDessus(po: Member, coiffes: readonly Member[]): { readonly piece: Member; readonly q: Vec3 } | null {
  const axe = memberFrame(po).ax;
  let mieux: { piece: Member; q: Vec3 } | null = null;
  let dMin = Infinity;
  for (const c of coiffes) {
    const f = memberFrame(c);
    const dessous = sectionOutline(getProfile(c.profileId), 1).outer.map((x) => x.z * Math.sign(dot(f.az, axe) || 1));
    const q = surLePlan(po.start, axe, add(c.start, scale(f.az, Math.min(...dessous) * Math.sign(dot(f.az, axe) || 1))), f.az);
    if (!q) continue;
    const r = sub(q, c.start);
    const s = dot(r, f.ax);
    if (s < -50 || s > distance(c.start, c.end) + 50 || Math.abs(dot(r, f.ay)) > getProfile(po.profileId).h / 2) continue;
    const d = Math.abs(dot(sub(q, po.end), axe));
    if (d < dMin) [mieux, dMin] = [{ piece: c, q }, d];
  }
  return mieux;
}

/* ------------------------------------------------------------------ */
/* Faîtage, et joint d'une traverse en deux tronçons                    */
/* ------------------------------------------------------------------ */

function fermerLeFaitage(ctx: Contexte, idA: string, idB: string): boolean {
  const haut = (id: string): 'start' | 'end' => ((m) => (m.end.z > m.start.z ? 'end' : 'start'))(ctx.pieces.get(id) as Member);
  return boulonnerBoutABout(ctx, idA, haut(idA), idB, haut(idB), '-PLF', ctx.p.connections.ridge.thickness);
}

function fermerLeRaccord(ctx: Contexte, idA: string, idB: string): boolean {
  const { enabled, thickness } = ctx.p.connections.splice;
  if (!enabled || !seSuivent(ctx.pieces.get(idA) as Member, ctx.pieces.get(idB) as Member)) return false;
  return boulonnerBoutABout(ctx, idA, 'end', idB, 'start', '-PLR', thickness);
}

/**
 * Deux traverses, chacune à une épaisseur de platine de leur joint.
 *
 * ⚠ Le joint se place à la rencontre des DESSUS de traverse, non des axes. Deux
 * profils différents s'alignent sous la même toiture : leurs axes, l'un plus bas
 * que l'autre, ne se croisent qu'à une centaine de millimètres du faîtage, et le
 * joint y aurait glissé avec eux.
 */
function boulonnerBoutABout(ctx: Contexte, idA: string, ba: 'start' | 'end', idB: string, bb: 'start' | 'end', suffixe: '-PLF' | '-PLR', epaisseur: number): boolean {
  const a = ctx.pieces.get(idA) as Member;
  const b = ctx.pieces.get(idB) as Member;
  const r = portee(a, b);
  if (distance(a[ba], b[bb]) > 2 * r || ctx.detache(a.id, ba) || ctx.detache(b.id, bb)) return false;
  const versA = normalize(sub(ba === 'end' ? a.start : a.end, a[ba]));
  const versB = normalize(sub(bb === 'end' ? b.start : b.end, b[bb]));
  // De part et d'autre du joint, et non dans le prolongement l'une de l'autre au même versant.
  if (versA.x * versB.x + versA.y * versB.y > -1e-6) return false;
  const [ta, tb] = [dessus(a, a[ba]), dessus(b, b[bb])];
  const t = rencontre(ta, versA, tb, versB, HORS_PLAN) ?? (Math.abs(dot(normalize(cross(versA, versB)), sub(ta, tb))) <= HORS_PLAN || length(cross(versA, versB)) < 1e-6 ? scale(add(ta, tb), 0.5) : null);
  if (!t) return false;
  const normale = normalize(sub(versB, versA)); // vers l'extérieur de a
  const surA = surLePlan(a[ba], versA, t, normale);
  const surB = surLePlan(b[bb], versB, t, normale);
  if (!surA || !surB || distance(surA, a[ba]) > r || distance(surB, b[bb]) > r || !atteint(a, ba, surA) || !atteint(b, bb, surB)) return false;
  if (!prendre(ctx, [a.id, ba], [b.id, bb])) return false;
  for (const [m, bout, about, vers, n, avec] of [
    [a, ba, surA, versA, normale, b],
    [b, bb, surB, versB, scale(normale, -1), a],
  ] as const) {
    const e = epaisseurDeTole(ctx.p, `${m.id}${suffixe}`, epaisseur);
    const coupe: CutPlane = { point: sub(about, scale(n, e)), normal: n };
    // ⚠ Entre deux tronçons, le jarret trouvé sur leur axe est celui du genou : il n'a pas à venir ici.
    const jarret = suffixe === '-PLF' ? jarretAuBout(ctx, m, bout) : undefined;
    ctx.pieces.set(m.id, abouter(ctx, m, bout, about, coupe, avec));
    if (jarret) enraciner(ctx, jarret, add(surLePlan(about, vers, coupe.point, n) ?? about, scale(vers, recul(ctx, m.id, bout, coupe))), vers, versLeBas(m, n));
  }
  return true;
}

/** Ce qui descend dans le plan de sa coupe : la racine du jarret s'applique contre la platine. */
function versLeBas(m: Member, n: Vec3): Vec3 {
  const { ay, az } = memberFrame(m);
  const v = normalize(cross(ay, n));
  return dot(v, az) * (az.z >= 0 ? 1 : -1) <= 0 ? v : scale(v, -1);
}

/** Point du dessus de la barre au droit d'un de ses abouts. */
function dessus(m: Member, about: Vec3): Vec3 {
  const { az } = memberFrame(m);
  return add(about, scale(az, ((az.z >= 0 ? 1 : -1) * getProfile(m.profileId).h) / 2));
}

/* ------------------------------------------------------------------ */
/* Outils                                                              */
/* ------------------------------------------------------------------ */

export const cleDAbout = (id: string, bout: 'start' | 'end'): string => `${id}|${bout}`;

/** Ces abouts n'ont-ils encore personne ? Ils sont alors à ce nœud. */
function prendre(ctx: Contexte, ...abouts: readonly (readonly [id: string, bout: 'start' | 'end'])[]): boolean {
  const cles = abouts.map(([id, bout]) => cleDAbout(id, bout));
  if (cles.some((c) => ctx.tenus.has(c))) return false;
  for (const c of cles) ctx.tenus.add(c);
  return true;
}

/** La barre, un about ramené au nœud qui la tient à une autre et coupé comme lui — sauf coupe donnée à la main. */
function abouter(ctx: Contexte, m: Member, bout: 'start' | 'end', w: Vec3, coupe: CutPlane, avec: Member): Member {
  ctx.clos.set(cleDAbout(m.id, bout), avec.id);
  const bouge = bout === 'start' ? { ...m, start: w } : { ...m, end: w };
  // ⚠ Comptée depuis le nœud, et non depuis l'ancien about : le nœud a pu bouger.
  const main = ctx.coupee(m.id, bout);
  const plan = main ? poserCoupe(memberFrame(bouge), w, bout, main) : coupe;
  return bout === 'start' ? { ...bouge, cutStart: plan } : { ...bouge, cutEnd: plan };
}

/** De combien la main a reculé cet about, le long de la barre, par rapport à la coupe de son nœud (mm). */
function recul(ctx: Contexte, id: string, bout: 'start' | 'end', coupe: CutPlane): number {
  const main = ctx.coupee(id, bout);
  if (!main) return 0;
  const m = ctx.pieces.get(id) as Member;
  return main.retrait - lireCoupe(bout === 'start' ? { ...m, cutStart: coupe } : { ...m, cutEnd: coupe }, bout).retrait;
}

/** Jarret dont la racine est à cet about, d'après l'axe de sa traverse. */
function jarretAuBout(ctx: Contexte, tr: Member, bout: 'start' | 'end'): Haunch | undefined {
  const { ax } = memberFrame(tr);
  const l = distance(tr.start, tr.end);
  for (const h of ctx.jarrets.values()) {
    const [r, t] = [h.root, h.tip].map((q) => sub(q, tr.start)) as [Vec3, Vec3];
    const [sr, st] = [dot(r, ax), dot(t, ax)];
    if (length(sub(r, scale(ax, sr))) > HORS_PLAN || length(sub(t, scale(ax, st))) > HORS_PLAN) continue;
    const depuis = (s: number): number => (bout === 'start' ? s : l - s);
    if (depuis(sr) < depuis(st) && depuis(sr) < Math.max(1000, 2 * getProfile(tr.profileId).h)) return h;
  }
  return undefined;
}

function enraciner(ctx: Contexte, h: Haunch, racine: Vec3, vers: Vec3, bas: Vec3): void {
  ctx.jarrets.set(h.id, { ...h, root: racine, tip: add(racine, scale(vers, distance(h.root, h.tip))), down: bas });
}

/** Où l'axe du poteau rencontre celui de l'autre pièce, si elles sont dans un même plan. */
function croisement(po: Member, autre: Member, horsPlan = HORS_PLAN): Vec3 | null {
  return rencontre(po.start, normalize(sub(po.end, po.start)), autre.start, normalize(sub(autre.end, autre.start)), horsPlan);
}

/** Point de la première droite le plus proche de la seconde, si elles se croisent à `tol` près. */
function rencontre(a: Vec3, u: Vec3, b: Vec3, v: Vec3, tol: number): Vec3 | null {
  const n = cross(u, v);
  const l = length(n);
  if (l < 0.02) return null; // presque parallèles : elles ne se croisent nulle part de sûr
  const d = sub(b, a);
  if (Math.abs(dot(d, n)) / l > tol) return null;
  return add(a, scale(u, dot(cross(d, v), n) / (l * l)));
}

/** Où la droite (q, d) perce le plan (o, n). */
function surLePlan(q: Vec3, d: Vec3, o: Vec3, n: Vec3): Vec3 | null {
  const k = dot(d, n);
  return Math.abs(k) < 1e-6 ? null : add(q, scale(d, dot(sub(o, q), n) / k));
}

/** Deux pièces assemblées bout à bout, et par quel about. */
type Paire = readonly [Member, 'start' | 'end', Member, 'start' | 'end'];

/** Ce que le générateur avait assemblé au portique : ce que la main peut avoir défait. */
function pairesAssemblees(o: Ossature): Paire[] {
  const out: Paire[] = [];
  const rampants = o.members.filter((m) => m.role === 'traverse' || m.role === 'console');
  const apparier = (a: Member, bouts: readonly ('start' | 'end')[], b: Member): void => {
    for (const x of bouts) for (const y of ['start', 'end'] as const) if (distance(a[x], b[y]) < 1) out.push([a, x, b, y]);
  };
  for (const po of o.members.filter((m) => m.role === 'poteau')) for (const t of rampants) apparier(po, ['end'], t);
  const traverses = rampants.filter((m) => m.role === 'traverse');
  for (const [i, a] of traverses.entries()) for (const b of traverses.slice(i + 1)) apparier(a, ['start', 'end'], b);
  return out;
}

const NOMS: Partial<Record<Member['role'], string>> = { poteau: 'le poteau', traverse: 'la traverse', console: 'la console' };
const nomDe = (m: Member): string => `${NOMS[m.role] ?? m.role} (${m.position})`;
