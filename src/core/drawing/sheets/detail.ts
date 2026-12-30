import { getProfile } from '../../catalog/index';
import { listerBoulons } from '../../build/bolts';
import { LIBELLE_TOLE, type Plate, type StructuralModel } from '../../build/types';
import type { Member } from '../../geometry/member';
import { contient } from '../../geometry/polygone';
import type { Pt2 } from '../../geometry/section';
import { designationSoudure } from '../../geometry/weld';
import { roundMm } from '../../math/tolerance';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import { buildingLength, frameStations, type RoofType } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { chaineDeCotes, coteLineaire } from '../dimension';
import { poserAuMieux } from '../encombrement';
import { dessinerCadre, fenetreDe, type CartoucheData, type SheetFormat } from '../layout';
import { DrawScene, pt, type Bbox, type Pt } from '../scene';
import { libelleEchelle } from '../scale';
import type { Sheet } from '../sheet';
import { appliquer, project, viewNormal, VUE_LONG_PAN, VUE_TRANSVERSALE, type Transform2D, type ViewDir } from '../view';
import { dessinerElevationDuNoeud, reperesEnMarge, rupture, sommet } from './detailVues';
import { poserSoudures } from './souduresDuNoeud';
import { contourJarret } from '../../build/jarret';
import { tronconsBoulonnes } from '../../build/connections/raccords';
import type { Haunch } from '../../build/types';
import { dessinerNomenclatureDuNoeud, hauteurDeLaNomenclature, lignesDuNoeud } from './detailNomenclature';
import { dessinerToleAPlat } from './toleAPlat';

/**
 * DÉTAILS D'ASSEMBLAGE.
 *
 * Une planche par nœud remarquable : le genou, le joint d'une traverse en deux
 * tronçons, le faîtage, le pied de poteau, l'attache de palée.
 * On y voit les barres en vraie forme, les tôles avec leurs perçages, les cotes
 * d'implantation des trous et les symboles de soudure — soit tout ce qu'il faut
 * pour préfabriquer le nœud sans avoir à interpréter.
 *
 * L'échelle est nécessairement plus grande que sur les plans d'ensemble : c'est
 * ce qui distingue un détail d'une vue. Elle reste normalisée.
 */

export interface DetailOptions {
  readonly format?: SheetFormat;
  readonly page: number;
  readonly total: number;
  readonly meta: CartoucheData['meta'];
  /**
   * Lettre du renvoi, la même que porte la bulle tracée sur la coupe. Attribuée
   * par le dossier, une seule fois, pour que les deux ne puissent pas diverger.
   */
  readonly lettre?: string;
}

/** Nœuds détaillés, dans l'ordre de lecture d'un dossier. */
export type DetailKind = 'genou' | 'raccord' | 'faitage' | 'pied' | 'palee';

const TITRES: Record<DetailKind, string> = {
  genou: 'Détail — assemblage traverse / poteau',
  raccord: 'Détail — joint de la traverse',
  faitage: 'Détail — assemblage de faîtage',
  pied: 'Détail — pied de poteau',
  palee: 'Détail — attache de palée de stabilité',
};

/**
 * Plan de vue de chaque détail : celui où l'assemblage se lit en vraie grandeur.
 * Les nœuds du portique sont dans son plan ; l'attache de palée est dans celui
 * du long pan.
 */
const VUES: Record<DetailKind, ViewDir> = {
  genou: VUE_TRANSVERSALE,
  raccord: VUE_TRANSVERSALE,
  faitage: VUE_TRANSVERSALE,
  pied: VUE_TRANSVERSALE,
  palee: VUE_LONG_PAN,
};

/**
 * Construit la planche de détail d'un nœud.
 *
 * Le nœud est choisi géométriquement : on prend le point remarquable de la
 * première file courante et on ne garde que ce qui se trouve dans son voisinage.
 * Le rayon du voisinage est déduit des pièces assemblées, pas fixé à l'aveugle.
 */
export function sheetDetail(
  model: StructuralModel,
  p: ProjectParams,
  kind: DetailKind,
  opts: DetailOptions,
): Sheet | null {
  const zone = zoneDeDetail(model, p, kind);
  if (!zone) return null;
  const noeud = zone.point;
  const rayon = zone.rayon;
  const v = VUES[kind];

  // Les barres du plan de vue : celles de la file pour un nœud de portique,
  // celles du plan des poteaux pour une palée — pas les lisses posées devant.
  const epaisseurDuPlan = getProfile(p.frame.columnProfile).h / 2 + 100;
  const dansLePlan = (m: Member): boolean =>
    kind === 'palee'
      ? Math.abs(m.start.y - noeud.y) < epaisseurDuPlan && Math.abs(m.end.y - noeud.y) < epaisseurDuPlan
      : Math.abs(m.start.x - noeud.x) < 1;
  // Les pannes et lisses que la vue traverse se dessinent en section.
  const traverseLaVue = (m: Member): boolean =>
    kind !== 'palee' && Math.min(m.start.x, m.end.x) < noeud.x && Math.max(m.start.x, m.end.x) > noeud.x;
  const barres = model.members.filter(
    (m) => (dansLePlan(m) || traverseLaVue(m)) && distanceAuNoeud(m, noeud) < rayon,
  );
  const enProfondeur = (q: Vec3): boolean => Math.abs(dot(sub(q, noeud), viewNormal(v))) < epaisseurDuPlan + 200;
  const toles = model.plates.filter((pl) => passeAuNoeud(pl, noeud, rayon, v, epaisseurDuPlan + 200));
  const jarrets = model.haunches.filter((h) => tientAuNoeud(h, noeud, rayon));
  const cordons = model.welds.filter((w) => distance(w.at, noeud) < rayon && enProfondeur(w.at));
  const boulons = listerBoulons(model.members, model.plates).filter(
    (b) => distance(b.at, noeud) < rayon && enProfondeur(b.at),
  );
  if (barres.length === 0) return null;

  const format = opts.format ?? 'A3';
  const fenetre = fenetreDe(format);
  const xDroite = fenetre.max.x - LARGEUR_COLONNE;
  const s = new DrawScene();
  const titre = titreDetail(kind, opts.lettre, p.grid.roofType);

  /* --- Élévation, à gauche --- */
  const zoneVue: Bbox = { min: fenetre.min, max: pt(xDroite - 4, fenetre.max.y - 6) };
  const vue = dessinerElevationDuNoeud(
    s,
    { noeud, rayon, v, barres, toles, jarrets, cordons, boulons },
    zoneVue,
  );
  s.texte(pt(fenetre.min.x, fenetre.max.y - 3), `ÉLÉVATION — 1:${vue.echelle}`, { hauteur: 2.6, gras: true });
  const P3 = (q: Vec3): Pt => appliquer(vue.t, project(q, v));

  const principale = platinePrincipale(kind, toles, noeud, p.grid.roofType);
  // Les rangées de boulons se cotent sur la platine vue de face ; ici, le jarret.
  for (const j of jarrets) coterJarret(s, vue.t, j, v);
  // Place prise par les cotes sous le dessin : les bulles du bas se posent au-delà.
  let occupe = vue.dessin;
  if (principale && kind === 'pied') {
    coterAncrages(s, vue.t, principale, v, p, zoneVue);
    occupe = { min: pt(vue.dessin.min.x, vue.dessin.min.y - 28), max: vue.dessin.max };
  } else if (jarrets.length > 0) {
    const sousLesCotes = Math.min(...jarrets.map((j) => P3(contourJarret(j).bas).y)) - COTE_DU_JARRET - 3;
    occupe = { min: pt(vue.dessin.min.x, Math.min(vue.dessin.min.y, sousLesCotes)), max: vue.dessin.max };
  }

  // Repères : une bulle par repère, en marge, reliée à la partie VISIBLE de la pièce.
  const dansLeCadre = (q: Vec3): boolean => {
    const r = project(q, v);
    return r.x >= vue.cadre.min.x && r.x <= vue.cadre.max.x && r.y >= vue.cadre.min.y && r.y <= vue.cadre.max.y;
  };
  // De plusieurs pièces d'un même repère, la bulle vise la plus proche du nœud.
  const auNoeud = P3(noeud);
  const loin = (m: Member): number => {
    const a = vue.ancres.get(m.id) as Pt;
    return Math.hypot(a.x - auNoeud.x, a.y - auNoeud.y);
  };
  const cibles = [
    ...new Map(
      [
        ...barres
          .filter((m) => vue.ancres.has(m.id))
          .sort((a, b) => loin(b) - loin(a))
          .map((m) => [m.mark, { repere: m.mark, vers: vue.ancres.get(m.id) as Pt }] as const),
        ...toles.filter((pl) => vue.ancres.has(pl.id)).map((pl) => [pl.mark, { repere: pl.mark, vers: vue.ancres.get(pl.id) as Pt }] as const),
        ...jarrets.map((j) => [j.mark, { repere: j.mark, vers: P3(coeurDuJarret(j)) }] as const),
      ],
    ).values(),
  ];
  reperesEnMarge(s, occupe, cibles);
  // Le cordon d'une pièce hors du dessin n'est pas de ce nœud : l'échantignolle de la panne
  // voisine se soude encore dans le cadre quand elle-même n'y est déjà plus.
  const montrees = new Set([...vue.ancres.keys(), ...jarrets.map((j) => j.id)]);
  const duNoeud = cordons.filter((w) => dansLeCadre(w.at) && w.between.every((id) => montrees.has(id)));
  poserSoudures(
    s,
    zoneVue,
    // Un symbole par désignation, au cordon le plus proche du nœud.
    [
      ...new Map(
        [...duNoeud]
          .sort((a, b) => distance(b.at, noeud) - distance(a.at, noeud))
          .map((w) => [designationSoudure(w), w]),
      ).values(),
    ].map((w) => ({ w, at: P3(w.at) })),
  );

  /* --- Nomenclature du nœud, en bas à droite : ce que le dessin montre --- */
  const lignes = lignesDuNoeud(p, {
    barres: barres.filter((m) => vue.ancres.has(m.id)),
    jarrets,
    toles: toles.filter((pl) => vue.ancres.has(pl.id)),
    boulons: vue.boulons,
    cordons: duNoeud,
  });

  /* --- Platine principale vue de face, en haut à droite --- */
  // ⚠ Elle cède la place que le tableau demande : au nœud d'un auvent, seize
  // lignes descendaient sur le cartouche.
  const haut = fenetre.max.y - fenetre.min.y;
  const hauteurPlatine = Math.max(70, Math.min(130, haut * 0.56, haut - 14 - hauteurDeLaNomenclature(lignes)));
  if (principale) {
    const nombre = model.plates.filter((x) => x.mark === principale.mark).length;
    const echelle = dessinerToleAPlat(s, principale, nombre, {
      min: pt(xDroite + 4, fenetre.max.y - hauteurPlatine - 7),
      max: pt(fenetre.max.x - 2, fenetre.max.y - 7),
    });
    s.texte(pt(xDroite, fenetre.max.y - 3), `${LIBELLE_TOLE[principale.kind].toUpperCase()} ${principale.mark} — ${libelleEchelle(echelle)}`, {
      hauteur: 2.6,
      gras: true,
    });
  }
  s.ligne(pt(xDroite - 2, fenetre.min.y), pt(xDroite - 2, fenetre.max.y), 'cotation');

  dessinerNomenclatureDuNoeud(s, { min: pt(xDroite, fenetre.min.y), max: pt(fenetre.max.x, fenetre.max.y - hauteurPlatine - 14) }, lignes);

  dessinerCadre(s, format, { meta: opts.meta, titre, echelle: vue.echelle, page: opts.page, total: opts.total });
  return { id: `detail-${kind}`, kind: 'detail', titre, format, echelle: vue.echelle, scene: s };
}

/** Largeur de la colonne de droite : platine vue de face et nomenclature (mm). */
const LARGEUR_COLONNE = 140;

/** La tôle qui fait l'objet du détail : platine d'about, de faîtage, de pied, gousset. */
function platinePrincipale(kind: DetailKind, toles: readonly Plate[], noeud: Vec3, toit: RoofType): Plate | undefined {
  const sorte: Plate['kind'] = kind === 'pied' ? 'platine-pied' : kind === 'palee' ? 'gousset-cv' : 'platine-about';
  const about = kind === 'raccord' ? '-PLR' : auPoteau(kind, toit) ? '-PLA' : '-PLF';
  return toles
    .filter((pl) => pl.kind === sorte && (sorte !== 'platine-about' || pl.id.endsWith(about)))
    .sort((a, b) => distance(a.origin, noeud) - distance(b.origin, noeud))[0];
}

/**
 * Tiges d'ancrage en élévation : leur entraxe sous la platine, et leur
 * scellement dans le massif, qu'on dessine en caché.
 */
function coterAncrages(s: DrawScene, t: Transform2D, pl: Plate, v: ViewDir, p: ProjectParams, zone: Bbox): void {
  const cb = p.connections.columnBase;
  // Positions dans le modèle : relevées sur le papier, les pinces perdaient un demi-millimètre.
  const dans = (q: Pt2): Pt => project(sommet(pl, q), v);
  const bord = pl.outline.map(dans);
  const bas = Math.min(...bord.map((q) => q.y));
  const [gauche, droite] = [Math.min(...bord.map((q) => q.x)), Math.max(...bord.map((q) => q.x))];
  const tiges = [...new Set(pl.holes.map((h) => roundMm(dans(h.at).x * 10) / 10))].sort((a, b) => a - b);
  const P = (x: number, z: number): Pt => appliquer(t, pt(x, z));

  const reperes = [gauche, ...tiges, droite];
  chaineDeCotes(
    s,
    reperes.map((x) => P(x, bas)),
    -14,
    reperes.slice(1).map((x, i) => x - (reperes[i] as number)),
    { total: true, decalageTotal: -23 },
  );
  /*
   * Scellement : les tiges descendent dans le massif, sous l'arase du béton —
   * interrompues sur le papier : 500 mm au 1:5 sortiraient de la feuille.
   */
  const arase = P(0, bas - cb.groutThickness).y;
  const fond = arase - Math.min(cb.anchorEmbedment * t.facteur, 30);
  for (const x of tiges.map((q) => P(q, 0).x)) {
    s.ligne(pt(x, arase), pt(x, fond), 'cachee');
    rupture(s, pt(x - 3, fond), pt(x + 3, fond));
  }
  const [g, d] = [P(gauche, 0).x, P(droite, 0).x];
  s.ligne(pt(g - 25, arase), pt(d + 25, arase), 'contour-fin');
  const ecrire = (x: number, y: number, texte: string, ancrage: 'gauche' | 'droite', ligneDeBase: 'milieu' | 'haut') => (b: DrawScene): void => {
    b.texte(pt(x, y), texte, { hauteur: 2, ancrage, ligneDeBase });
  };
  // Au bout du trait quand la colonne voisine en laisse la place, sinon dessous.
  const niveau = `arase béton — calage ${cb.groutThickness} mm`;
  poserAuMieux(
    s,
    [ecrire(d + 27, arase, niveau, 'gauche', 'milieu'), ecrire(d + 3, arase - 1.2, niveau, 'gauche', 'haut'), ecrire(g - 3, arase - 1.2, niveau, 'droite', 'haut')],
    zone,
  );
  if (tiges.length === 0) return; // ôtées à la main : rien à sceller
  const [x0, x1] = [P(tiges[0] as number, 0).x, P(tiges[tiges.length - 1] as number, 0).x];
  const scellement = `scellement ${cb.anchorEmbedment} mm`;
  poserAuMieux(s, [ecrire(x1 + 5, fond, scellement, 'gauche', 'milieu'), ecrire(x0 - 5, fond, scellement, 'droite', 'milieu')], zone);
}

/** Écart des cotes d'un jarret à sa tôle (mm papier). */
const COTE_DU_JARRET = 8;

/** Jarret : sa longueur le long de la traverse et sa hauteur à la racine. */
function coterJarret(s: DrawScene, t: Transform2D, j: Haunch, v: ViewDir): void {
  const k = contourJarret(j);
  const P = (q: Vec3): Pt => appliquer(t, project(q, v));
  const [haut, bas, pointe] = [P(k.haut), P(k.bas), P(k.pointe)];
  const sens = pointe.x >= haut.x ? 1 : -1;
  // De gauche à droite, pour que la cote tombe SOUS le dessin : au poteau haut
  // d'un auvent, prise à l'envers, elle traversait la traverse.
  const [x0, x1] = [Math.min(bas.x, pointe.x), Math.max(bas.x, pointe.x)];
  coteLineaire(s, pt(x0, bas.y), pt(x1, bas.y), -COTE_DU_JARRET, Math.round((x1 - x0) / t.facteur));
  // De bas en haut : trop courte pour son nombre, elle l'écrit dans la traverse et non sur la longueur.
  coteLineaire(s, bas, haut, -sens * COTE_DU_JARRET, Math.round(Math.abs(haut.y - bas.y) / t.facteur));
}

/** Le milieu de l'âme d'un jarret. */
function coeurDuJarret(j: Haunch): Vec3 {
  const k = contourJarret(j);
  return scale(add(add(k.haut, k.bas), k.pointe), 1 / 3);
}

/* ------------------------------------------------------------------ */

/**
 * File sur laquelle les nœuds sont détaillés : une file COURANTE, le nœud de
 * pignon étant un cas particulier.
 *
 * ⚠ Exportée parce que le dossier en a besoin pour choisir la coupe qui portera
 * les bulles de renvoi. La formule était recopiée de part et d'autre : le jour
 * où l'une aurait changé seule, les bulles auraient désigné des nœuds dessinés
 * sur une autre file que celle détaillée.
 *
 * ⚠ Son portique effacé ou déplacé à la main, le dossier perdait d'un coup le détail du genou,
 * du faîtage et du pied, et coupait le bâtiment dans le vide : on prend le portique voisin.
 */
export function fileDesDetails(p: ProjectParams, model: StructuralModel): number {
  const milieu = Math.max(1, Math.floor(p.grid.nBays / 2));
  const debout = (x: number): boolean => {
    const l = model.members.filter((m) => Math.abs(m.start.x - x) < 1);
    return l.some((m) => m.role === 'poteau' && m.start.y === 0) && l.some((m) => m.role === 'traverse' || m.role === 'membrure-sup');
  };
  const files = frameStations(p.grid).map((x, i) => ({ x, i }));
  const pignon = (i: number): boolean => i === 0 || i === files.length - 1;
  files.sort((a, b) => Number(pignon(a.i)) - Number(pignon(b.i)) || Math.abs(a.i - milieu) - Math.abs(b.i - milieu) || a.i - b.i);
  return files.find((f) => debout(f.x))?.i ?? milieu;
}

/**
 * Titre d'une planche de détail, avec sa lettre de renvoi si elle en a une.
 *
 * ⚠ Une toiture à une seule pente n'a pas de faîtage assemblé : le sommet de la
 * traverse est le genou du poteau haut, et la planche s'intitulait « faîtage ».
 */
export function titreDetail(kind: DetailKind, lettre?: string, toit: RoofType = 'bipente'): string {
  const mono = toit === 'monopente';
  const titre = mono && kind === 'faitage' ? 'Détail — traverse / poteau haut' : mono && kind === 'genou' ? 'Détail — traverse / poteau bas' : TITRES[kind];
  return lettre ? titre.replace('Détail —', `Détail ${lettre} —`) : titre;
}

/**
 * Zone détaillée : le nœud et le rayon de voisinage que montre la planche.
 *
 * La bulle de la coupe entoure EXACTEMENT cette zone. Un cercle tracé à vue
 * promettrait un détail plus large ou plus étroit que celui qu'on trouve en
 * tournant la page.
 */
export function zoneDeDetail(
  model: StructuralModel,
  p: ProjectParams,
  kind: DetailKind,
): { readonly point: Vec3; readonly rayon: number } | null {
  if (kind === 'palee') return zoneDePalee(model, p);
  const point = pointDuNoeud(model, p, kind);
  return point ? { point, rayon: rayonDeVoisinage(model, p, kind, point) } : null;
}

/**
 * Attache de palée détaillée : le pied de palée sur un poteau COURANT du long
 * pan avant — celui d'angle porte aussi le contreventement de pignon, qui
 * brouillerait la vue. Le voisinage englobe le gousset, les plats qui s'y
 * boulonnent et un bout de tube.
 */
function zoneDePalee(model: StructuralModel, p: ProjectParams): { point: Vec3; rayon: number } | null {
  const parId = new Map(model.members.map((m) => [m.id, m]));
  const L = buildingLength(p.grid);
  const pied = model.plates
    .filter((pl) => pl.kind === 'gousset-cv')
    .map((pl) => ({ pl, po: parId.get(pl.porteur ?? '') }))
    .filter(
      (x): x is { pl: Plate; po: Member } =>
        x.po !== undefined &&
        x.po.role === 'poteau' &&
        x.po.start.y < p.grid.span / 2 &&
        x.po.start.x > 1 &&
        x.po.start.x < L - 1 &&
        Math.abs(dot(normalize(cross(x.pl.u, x.pl.v)), { x: 0, y: 1, z: 0 })) > 0.99,
    )
    .sort((a, b) => a.pl.origin.z - b.pl.origin.z || a.po.start.x - b.po.start.x)[0];
  if (!pied) return null;
  const point = pied.po.start;
  const trous = pied.pl.holes.map((h) => sommet(pied.pl, h.at));
  const plats = model.plates.filter(
    (pl) => pl.kind === 'plat-tube' && pl.holes.some((h) => trous.some((q) => distance(sommet(pl, h.at), q) < 1)),
  );
  const loin = Math.max(...[pied.pl, ...plats].flatMap((pl) => pl.outline.map((q) => distance(sommet(pl, q), point))));
  return { point, rayon: Math.max(600, loin + 250) };
}

function pointDuNoeud(model: StructuralModel, p: ProjectParams, kind: DetailKind): Vec3 | null {
  const x = fileDesDetails(p, model) * p.grid.baySpacing;
  const poteau = model.members.find(
    (m) => m.role === 'poteau' && Math.abs(m.start.x - x) < 1 && m.start.y === 0,
  );
  if (!poteau) return null;

  if (kind === 'pied') return poteau.start;
  if (kind === 'genou') return poteau.end;

  // Faîtage : le point le plus haut d'une traverse de cette file.
  const traverses = model.members.filter(
    (m) => m.role === 'traverse' && Math.abs(m.start.x - x) < 1,
  );
  // Le joint : là où un tronçon rend la main au suivant. D'une traverse d'une pièce, il n'y en a pas.
  if (kind === 'raccord') {
    const boulonnes = tronconsBoulonnes(model.plates);
    return traverses.find((m) => boulonnes.has(m.id))?.end ?? null;
  }
  if (traverses.length === 0) return null;
  const sommets = traverses.flatMap((m) => [m.start, m.end]);
  return sommets.reduce((a, b) => (b.z > a.z ? b : a));
}

/**
 * Rayon du voisinage à représenter : assez large pour montrer l'assemblage en
 * entier, déduit de la hauteur des pièces assemblées et de la longueur du jarret.
 *
 * ⚠ Les jarrets et la platine sont ceux que le MODÈLE porte à ce nœud, pas les
 * longueurs des paramètres : au poteau haut d'un auvent, au faîtage, ou agrandis à la
 * main, ils dépassaient la vue — et leurs cotes, prises à leur bout, sortaient de la feuille.
 */
function rayonDeVoisinage(model: StructuralModel, p: ProjectParams, kind: DetailKind, noeud: Vec3): number {
  const hPoteau = getProfile(p.frame.columnProfile).h;
  const hTraverse = p.frame.enabled ? getProfile(p.frame.rafterProfile).h : hPoteau;
  const pieces = kind === 'pied' ? Math.max(500, 3 * hPoteau) : auPoteau(kind, p.grid.roofType) ? Math.max(900, 2 * hTraverse) : Math.max(700, 4 * hTraverse);
  const platine = platinePrincipale(kind, model.plates.filter((pl) => distance(pl.origin, noeud) < pieces), noeud, p.grid.roofType);
  const bout = Math.max(0, ...(platine?.outline ?? []).map((q) => distance(sommet(platine as Plate, q), noeud)));
  const jarrets = kind === 'pied' ? [] : model.haunches.filter((h) => tientAuNoeud(h, noeud, pieces)).map((h) => distance(h.root, h.tip));
  return Math.max(pieces, bout, ...jarrets.map((l) => l + 2 * hTraverse));
}

/**
 * Une tôle dont une part au moins est au voisinage du nœud et dans l'épaisseur de la vue.
 * ⚠ Pas son origine : un plat de six mètres soudé le long de la traverse a la sienne trois
 * mètres plus loin, et le détail le passait sous silence.
 */
function passeAuNoeud(pl: Plate, noeud: Vec3, rayon: number, v: ViewDir, epaisseur: number): boolean {
  const profondeurs = pl.outline.map((q) => dot(sub(sommet(pl, q), noeud), viewNormal(v)));
  if (Math.min(...profondeurs) >= epaisseur || Math.max(...profondeurs) <= -epaisseur) return false;
  const d = sub(noeud, pl.origin);
  const hauteur = dot(d, normalize(cross(pl.u, pl.v)));
  return Math.abs(hauteur) < rayon && contient(pl.outline, { y: dot(d, pl.u), z: dot(d, pl.v) }, Math.sqrt(rayon ** 2 - hauteur ** 2));
}

/** Un jarret dont la racine est dans la file et le voisinage du nœud. */
function tientAuNoeud(h: Haunch, noeud: Vec3, rayon: number): boolean {
  return Math.abs(h.root.x - noeud.x) < 1 && distance(h.root, noeud) < rayon;
}

/** La traverse s'attache-t-elle ici à un poteau ? Au genou, et au sommet d'un toit à une pente : le poteau haut. */
function auPoteau(kind: DetailKind, toit: RoofType): boolean {
  return kind === 'genou' || (kind === 'faitage' && toit === 'monopente');
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Distance du nœud au segment de la barre : une barre longue reste retenue. */
function distanceAuNoeud(m: Member, q: Vec3): number {
  const dx = m.end.x - m.start.x;
  const dy = m.end.y - m.start.y;
  const dz = m.end.z - m.start.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  if (l2 < 1e-9) return distance(m.start, q);
  const u =
    ((q.x - m.start.x) * dx + (q.y - m.start.y) * dy + (q.z - m.start.z) * dz) / l2;
  const c = Math.max(0, Math.min(1, u));
  return distance(q, {
    x: m.start.x + dx * c,
    y: m.start.y + dy * c,
    z: m.start.z + dz * c,
  });
}
