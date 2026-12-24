import { getProfile } from '../../catalog/index';
import type { StructuralModel } from '../../build/types';
import type { Member, MemberRole } from '../../geometry/member';
import { v3 } from '../../math/vec3';
import { buildingLength, frameStations } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { coteLineaire } from '../dimension';
import { couperEnLignes } from '../metriques';
import { bulleDeFile } from '../reperage';
import { dessinerCadre, fenetreDe, meilleurFormat, type CartoucheData, type SheetFormat } from '../layout';
import { choisirEchelle } from '../scale';
import { DrawScene, pt, type Bbox, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { sheetsOrdreDeMontage } from './ordreDeMontage';
import { appliquer, cadrer, project, VUE_LONG_PAN, VUE_PLAN, VUE_TRANSVERSALE, type Transform2D, type ViewDir } from '../view';
import { coinsDeSection, embrasser, emprise } from '../silhouette';
import { axesDansLaVue } from './habillage';
import {
  contoursDesJarrets,
  etiquetteDeBarre,
  poserEtiquettes,
  tracerBarre,
  tracerJarrets,
  tracerSection,
  vueEnBout,
  type Etiquette,
} from './reperageVues';

/**
 * PLAN DE REPÉRAGE ET DE MONTAGE.
 *
 * ⚠ Le dossier avait des plans d'ensemble et des plans d'atelier, et rien entre
 * les deux. L'atelier sait fabriquer TR1 ; le chantier reçoit six pièces
 * marquées TR1 et doit savoir LAQUELLE va où — et surtout dans quel ORDRE
 * monter. Sans ce plan, le monteur ouvre les plans d'ensemble et compte les
 * files à la main, ce qui est exactement le genre de comptage dont on se trompe
 * une fois sur dix.
 *
 * Deux différences avec les plans d'ensemble, et elles font tout :
 *  - CHAQUE pièce porte son repère, pas une par repère. C'est le contraire du
 *    plan d'ensemble, qui repère un exemplaire pour identifier une famille ;
 *  - l'ordre de levage est donné, phase par phase.
 */

export interface MontageOptions {
  readonly page: number;
  readonly total: number;
  readonly meta: CartoucheData['meta'];
}

export function sheetsMontage(
  model: StructuralModel,
  p: ProjectParams,
  opts: MontageOptions,
): Sheet[] {
  const L = buildingLength(p.grid);
  const g = p.grid;
  const hors = getProfile(p.frame.columnProfile).h / 2 + getProfile(p.secondary.rails.profile).h + 900;
  /*
   * ⚠ UNE VUE PAR FAÇADE. L'élévation projetait tout le bâtiment sur un seul
   * plan : les deux long-pans s'y superposaient, et le monteur ne savait pas de
   * quel côté était la palée qu'il lisait.
   */
  const pres = (axe: 'x' | 'y', valeur: number) => (m: Member): boolean =>
    Math.abs(m.start[axe] - valeur) < hors && Math.abs(m.end[axe] - valeur) < hors;
  const planches: Sheet[] = [
    ...toiture(model, p, { ...opts, page: opts.page }),
    ...facade(model, p, 'Plan de repérage — long pan avant', 'montage-avant', VUE_LONG_PAN, pres('y', 0), 'files', { ...opts, page: opts.page + 1 }),
    ...facade(model, p, 'Plan de repérage — long pan arrière', 'montage-arriere', VUE_ARRIERE, pres('y', g.span), 'files', { ...opts, page: opts.page + 2 }),
    ...pignons(model, p, pres('x', 0), pres('x', L), { ...opts, page: opts.page + 3 }),
    ...sheetsOrdreDeMontage(model, p, opts.meta),
  ];
  return planches;
}

/** Long pan arrière vu de l'extérieur : on regarde vers les y décroissants. */
const VUE_ARRIERE: ViewDir = { origin: v3(0, 0, 0), right: v3(-1, 0, 0), up: v3(0, 0, 1) };
/** Pignon ouest vu de l'extérieur : vers les x croissants. */
const VUE_OUEST: ViewDir = { origin: v3(0, 0, 0), right: v3(0, -1, 0), up: v3(0, 0, 1) };

/**
 * Marges papier autour d'une vue (mm) : les étiquettes sur les côtés, un titre
 * en haut, les bulles de file en bas — et la cote totale sous elles, sauf aux
 * pignons.
 */
const MARGES = { cote: 18, haut: 10, bas: 26, basDePignon: 19 };

/** Ce qu'une vue doit montrer : ses barres, celles qu'elle voit en bout, ses jarrets, et les axes du bâtiment. */
function objetDe(p: ProjectParams, membres: readonly Member[], v: ViewDir, jarrets: readonly (readonly Pt[])[] = []): Bbox {
  const enBout = membres.filter((m) => vueEnBout(m, v));
  return embrasser(emprise(membres, v), [...enBout.flatMap((m) => coinsDeSection(m, v, m.end)), ...jarrets.flat(), ...axesDansLaVue(p.grid, v, 0)]);
}

/** Cadrage d'une vue sur sa zone, à la plus grande échelle qui tient ou à celle qu'on lui impose. */
function cadrerVue(e: Bbox, zone: Bbox, bas = MARGES.bas, imposee?: number): { t: Transform2D; echelle: number } {
  const interieur: Bbox = { min: pt(zone.min.x + MARGES.cote, zone.min.y + bas), max: pt(zone.max.x - MARGES.cote, zone.max.y - MARGES.haut) };
  const echelle = imposee ?? choisirEchelle(e, interieur, 1.02);
  return { t: cadrer(e, interieur, echelle), echelle };
}

const PRINCIPAL: readonly MemberRole[] = ['poteau', 'traverse', 'console', 'potelet', 'membrure-sup', 'membrure-inf', 'contreventement', 'chevetre'];

/** Étiquette de chaque pièce dessinée — repère d'ASSEMBLAGE : c'est lui que porte la pièce livrée. */
function etiquetter(s: DrawScene, t: Transform2D, v: ViewDir, membres: readonly Member[], occupe: Bbox[], zone: Bbox): void {
  const etiquettes: Etiquette[] = [];
  // Les pièces principales d'abord : ce sont elles que le monteur cherche, et
  // elles prennent leur place avant les pannes et les lisses.
  const rang = (m: Member): number => (PRINCIPAL.includes(m.role) ? 0 : 1);
  for (const m of [...membres].sort((a, b) => rang(a) - rang(b))) {
    if (m.porteur !== null || m.role === 'lierne') continue;
    if (vueEnBout(m, v)) {
      const c = appliquer(t, project(m.end, v));
      etiquettes.push({ texte: m.assemblage, ancre: pt(c.x, c.y - 6), le: pt(1, 0), longueur: 0 });
      continue;
    }
    // Les brins d'une croix se coupent au milieu : on les repère au tiers.
    const e = etiquetteDeBarre(t, m, v, m.assemblage, m.role === 'contreventement' ? 0.3 : 0.5);
    if (e) etiquettes.push(e);
  }
  const refus = [...new Set(poserEtiquettes(s, etiquettes, occupe))];
  // ⚠ Un repère qui ne trouve pas de place est DIT, pas omis : le monteur doit
  // savoir que la pièce est sur la vue même s'il n'y lit pas sa marque.
  const lignes = direLesRefus(refus, zone.max.x - zone.min.x - 4);
  for (const [i, l] of lignes.entries()) s.texte(pt(zone.min.x + 2, zone.min.y + 3 * (lignes.length - i)), l, { hauteur: 2, layer: 'texte' });
}

/** Les repères sans place, en trois lignes au plus. ⚠ D'un trait, la liste d'une charpente retouchée sortait de la feuille. */
function direLesRefus(refus: readonly string[], largeur: number): readonly string[] {
  if (refus.length === 0) return [];
  for (let n = refus.length; ; n--) {
    const reste = refus.length - n;
    const dits = `${refus.slice(0, n).join(', ')}${reste > 0 ? ` et ${reste} autre${reste > 1 ? 's' : ''}` : ''}`;
    const lignes = couperEnLignes(`Repères sans place sur cette vue : ${dits} — voir l’ordre de montage`, largeur, 2);
    if (lignes.length <= 3 || n === 1) return lignes;
  }
}

function tracerTout(s: DrawScene, t: Transform2D, v: ViewDir, membres: readonly Member[]): void {
  for (const m of membres) {
    if (vueEnBout(m, v)) tracerSection(s, t, m, v, m.end);
    else tracerBarre(s, t, m, v, PRINCIPAL.includes(m.role));
  }
}

/** Plan de repérage de la toiture : ossature, pannes, poutre au vent ; poteaux en section. */
function toiture(model: StructuralModel, p: ProjectParams, opts: MontageOptions): Sheet[] {
  const v = VUE_PLAN;
  const toit: readonly MemberRole[] = ['traverse', 'console', 'membrure-sup', 'panne', 'lierne'];
  const membres = model.members.filter(
    (m) => toit.includes(m.role) || m.role === 'poteau' || m.role === 'potelet' || (m.role === 'contreventement' && m.id.startsWith('CVT')),
  );
  if (membres.length === 0) return [];
  const objet = objetDe(p, membres, v);
  const format = meilleurFormat((f) => cadrerVue(objet, fenetreDe(f)).echelle);
  const fenetre = fenetreDe(format);
  const s = new DrawScene();
  const { t, echelle } = cadrerVue(objet, fenetre);
  tracerTout(s, t, v, membres);
  const occupe: Bbox[] = [];
  axesDuBatiment(s, t, p, v, occupe, true);
  etiquetter(s, t, v, membres, occupe, fenetre);
  dessinerCadre(s, format, { meta: opts.meta, titre: 'Plan de repérage — toiture', echelle, page: opts.page, total: opts.total });
  return [{ id: 'montage-plan', kind: 'montage', titre: 'Plan de repérage — toiture', format, echelle, scene: s }];
}

/** Plan de repérage d'un long pan : poteaux, lisses, palées, chevêtres, vus de l'extérieur. */
function facade(
  model: StructuralModel,
  p: ProjectParams,
  titre: string,
  id: string,
  v: ViewDir,
  dansLaFacade: (m: Member) => boolean,
  axes: 'files' | 'long-pans',
  opts: MontageOptions,
): Sheet[] {
  const roles: readonly MemberRole[] = ['poteau', 'lisse', 'contreventement', 'chevetre', 'equerre', 'potelet', 'console'];
  const membres = model.members.filter((m) => roles.includes(m.role) && dansLaFacade(m));
  if (membres.length === 0) return [];
  const objet = objetDe(p, membres, v);
  const format = meilleurFormat((f) => cadrerVue(objet, fenetreDe(f)).echelle);
  const fenetre = fenetreDe(format);
  const s = new DrawScene();
  const { t, echelle } = cadrerVue(objet, fenetre);
  tracerTout(s, t, v, membres);
  sol(s, t, v, membres);
  const occupe: Bbox[] = [];
  axesDuBatiment(s, t, p, v, occupe, axes === 'files');
  etiquetter(s, t, v, membres, occupe, fenetre);
  dessinerCadre(s, format, { meta: opts.meta, titre, echelle, page: opts.page, total: opts.total });
  return [{ id, kind: 'montage', titre, format, echelle, scene: s }];
}

/**
 * Les deux pignons, chacun vu de l'extérieur et à la même échelle : on les
 * compare d'un coup d'œil. ⚠ Côte à côte ou l'un sur l'autre, selon ce qui les
 * dessine le plus grand : deux pignons de 15 m imposaient un A2 rempli au quart.
 */
function pignons(
  model: StructuralModel,
  p: ProjectParams,
  ouest: (m: Member) => boolean,
  est: (m: Member) => boolean,
  opts: MontageOptions,
): Sheet[] {
  const roles: readonly MemberRole[] = ['poteau', 'traverse', 'console', 'potelet', 'lisse', 'contreventement', 'chevetre', 'membrure-sup', 'membrure-inf', 'montant', 'diagonale'];
  const du = (f: (m: Member) => boolean): Member[] => model.members.filter((m) => roles.includes(m.role) && f(m));
  const vues = [
    { titre: 'PIGNON OUEST — vu de l’extérieur', v: VUE_OUEST, membres: du(ouest), x: 0 },
    { titre: 'PIGNON EST — vu de l’extérieur', v: VUE_TRANSVERSALE, membres: du(est), x: buildingLength(p.grid) },
  ].map((vue) => {
    const jarrets = contoursDesJarrets(model, vue.x, vue.v);
    return { ...vue, jarrets, objet: objetDe(p, vue.membres, vue.v, jarrets) };
  });
  if (vues.every((vue) => vue.membres.length === 0)) return [];
  const partage = (format: SheetFormat): { zones: readonly Bbox[]; echelle: number; trait: readonly [Pt, Pt] } => {
    const f = fenetreDe(format);
    const c = pt((f.min.x + f.max.x) / 2, (f.min.y + f.max.y) / 2);
    const possibles: { zones: Bbox[]; trait: [Pt, Pt] }[] = [
      { zones: [{ min: f.min, max: pt(c.x - 3, f.max.y) }, { min: pt(c.x + 3, f.min.y), max: f.max }], trait: [pt(c.x, f.min.y), pt(c.x, f.max.y)] },
      { zones: [{ min: pt(f.min.x, c.y + 3), max: f.max }, { min: f.min, max: pt(f.max.x, c.y - 3) }], trait: [pt(f.min.x, c.y), pt(f.max.x, c.y)] },
    ];
    return possibles
      .map((q) => ({ ...q, echelle: Math.max(...vues.map((x, i) => cadrerVue(x.objet, q.zones[i] as Bbox, MARGES.basDePignon).echelle)) }))
      .reduce((a, b) => (b.echelle < a.echelle ? b : a));
  };
  const format = meilleurFormat((f) => partage(f).echelle);
  const { zones, echelle, trait } = partage(format);
  const s = new DrawScene();
  for (const [i, { titre, v, membres, jarrets, objet }] of vues.entries()) {
    const zone = zones[i] as Bbox;
    const { t } = cadrerVue(objet, zone, MARGES.basDePignon, echelle);
    tracerTout(s, t, v, membres);
    tracerJarrets(s, t, jarrets, true);
    sol(s, t, v, membres);
    const occupe: Bbox[] = [];
    axesDuBatiment(s, t, p, v, occupe, false);
    etiquetter(s, t, v, membres, occupe, zone);
    s.texte(pt(zone.min.x + 2, zone.max.y - 3), titre, { hauteur: 2.6, gras: true });
  }
  s.ligne(trait[0], trait[1], 'cotation');
  dessinerCadre(s, format, { meta: opts.meta, titre: 'Plan de repérage — pignons', echelle, page: opts.page, total: opts.total });
  return [{ id: 'montage-pignons', kind: 'montage', titre: 'Plan de repérage — pignons', format, echelle, scene: s }];
}

/** Ligne de sol sous une façade. */
function sol(s: DrawScene, t: Transform2D, v: ViewDir, membres: readonly Member[]): void {
  const e = emprise(membres, v);
  const a = appliquer(t, pt(e.min.x - 600, 0));
  const b = appliquer(t, pt(e.max.x + 600, 0));
  s.ligne(a, b, 'contour');
  s.hachure([a, b, pt(b.x, b.y - 2), pt(a.x, a.y - 2)], [], 1.2, 45);
}

/**
 * Axes du bâtiment : files numérotées 1, 2, 3… le long des long-pans, lettres
 * A et B en travers. C'est ainsi que le chantier situe une pièce.
 */
function axesDuBatiment(s: DrawScene, t: Transform2D, p: ProjectParams, v: ViewDir, occupe: Bbox[], files: boolean): void {
  const g = p.grid;
  const yBulle = appliquer(t, project({ x: 0, y: 0, z: 0 }, v)).y - 14;
  const marque = (c: Pt, texte: string): void => {
    bulleDeFile(s, c, texte);
    occupe.push({ min: pt(c.x - 5, c.y - 5), max: pt(c.x + 5, c.y + 5) });
  };
  if (files || v === VUE_PLAN) {
    for (const [i, x] of frameStations(g).entries()) {
      const q = appliquer(t, project({ x, y: 0, z: 0 }, v));
      marque(pt(q.x, yBulle), `${i + 1}`);
    }
    const stations = frameStations(g);
    if (stations.length >= 2) {
      const a = appliquer(t, project({ x: stations[0] as number, y: 0, z: 0 }, v));
      const b = appliquer(t, project({ x: stations[stations.length - 1] as number, y: 0, z: 0 }, v));
      // Sous les bulles : avec un nombre impair de files, celle du milieu est sur le total.
      const yTotal = yBulle - 9.5;
      coteLineaire(s, pt(a.x, yTotal), pt(b.x, yTotal), 0, buildingLength(g), { hauteurTexte: 2.2, attaches: false });
    }
  }
  if (!files || v === VUE_PLAN) {
    for (const [lettre, y] of [['A', 0], ['B', g.span]] as const) {
      const q = appliquer(t, project({ x: 0, y, z: 0 }, v));
      marque(v === VUE_PLAN ? pt(q.x - 14, q.y) : pt(q.x, yBulle), lettre);
    }
  }
}
