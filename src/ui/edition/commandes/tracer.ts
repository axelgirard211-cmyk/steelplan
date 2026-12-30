import { GRADE_IDS } from '../../../core/catalog/index';
import { chercherProfil, profilsProches } from '../../../core/catalog/recherche';
import { memberFrame, type Member, type MemberRole } from '../../../core/geometry/member';
import { decimal } from '../../../core/math/nombre';
import { add, distance, dot, normalize, rotateAround, scale, sub, type Vec3 } from '../../../core/math/vec3';
import { hautNaturel, rotationPour } from '../../../core/edition3d/barres';
import { blocDeplace } from '../../../core/edition3d/bloc';
import { planDeFace, planPar, projeterSurPlan, type PlanDeTravail } from '../../../core/edition3d/plan';
import { coiffer, platineUsuelle, raidir } from '../../../core/edition3d/poser';
import { cordonProbable, souder as souderLesPieces } from '../../../core/edition3d/souder';
import { tracerBarre, tracerTole } from '../../../core/edition3d/tracer';
import { lireNombres } from '../../dao/saisie';
import type { BarreDApercu, Commande, Dialogue, Option, Poste } from './conversation';
import { ecrire, nombre, piece, point, texte, type Choisie, type Fin, type Point } from './demandes';
import { abscisse, ou, traitDeScie, uneBarre } from './faconner';
import { aboutProche } from './mouvoir';

/**
 * TRACER : barres, tôles, platines, raidisseurs, soudures. Et mesurer.
 */

/* ---------------- Réglages demandés en chemin ---------------- */

const PROFIL: Option = { mot: 'P', libelle: 'profil' };
const NUANCE: Option = { mot: 'N', libelle: 'nuance' };
const EPAISSEUR: Option = { mot: 'E', libelle: 'épaisseur' };

function* demanderProfil(poste: Poste): Dialogue<void> {
  const mot = yield* texte({ invite: 'Profil (IPE 200, HEA 160, L 50x5…)', defaut: poste.reglages().profil });
  if (!mot) return;
  const p = chercherProfil(mot);
  if (p) return poste.regler({ profil: p.id });
  const proches = profilsProches(mot);
  poste.dire(`Profil inconnu : « ${mot} ».${proches.length > 0 ? ` Les plus proches : ${proches.join(', ')}.` : ''}`);
}

function* demanderNuance(poste: Poste): Dialogue<void> {
  const mot = yield* texte({ invite: `Nuance (${GRADE_IDS.join(', ')})`, defaut: poste.reglages().nuance });
  const n = GRADE_IDS.find((x) => x === mot?.trim().toUpperCase() || x.slice(1) === mot?.trim());
  if (n) poste.regler({ nuance: n });
  else poste.dire(`Nuance inconnue : « ${mot ?? ''} ».`);
}

function* demanderEpaisseur(poste: Poste): Dialogue<void> {
  const e = yield* nombre(poste, { invite: 'Épaisseur de la tôle (mm)', defaut: poste.reglages().epaisseur, mini: 1, maxi: 300 });
  if (e !== null) poste.regler({ epaisseur: e });
}

/** Ce qu'est une barre, au singulier. */
export const NOM_DU_ROLE: Readonly<Record<MemberRole, string>> = {
  poteau: 'poteau',
  traverse: 'traverse',
  console: 'console de débord',
  jarret: 'jarret',
  panne: 'panne',
  lisse: 'lisse',
  potelet: 'potelet',
  chevetre: 'chevêtre',
  'membrure-sup': 'membrure supérieure',
  'membrure-inf': 'membrure inférieure',
  montant: 'montant',
  diagonale: 'diagonale',
  contreventement: 'contreventement',
  lierne: 'lierne',
  attache: 'échantignolle',
  equerre: 'équerre de lisse',
  libre: 'barre libre',
};
/** Rôles que peut tenir une barre tracée : le générateur sait assembler les autres, pas les deviner. */
export const ROLES_TRACES: readonly MemberRole[] = ['libre', 'poteau', 'traverse', 'panne', 'lisse', 'potelet', 'contreventement', 'console', 'lierne'];

const sansAccent = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function* demanderRole(poste: Poste): Dialogue<void> {
  const mot = yield* texte({ invite: `Rôle (${ROLES_TRACES.map((r) => NOM_DU_ROLE[r]).join(', ')})`, defaut: NOM_DU_ROLE[poste.reglages().role] });
  if (!mot) return;
  const r = ROLES_TRACES.find((x) => sansAccent(NOM_DU_ROLE[x]).startsWith(sansAccent(mot.trim())));
  if (r) poste.regler({ role: r });
  else poste.dire(`Rôle inconnu : « ${mot} ».`);
}

/* ---------------- Barre ---------------- */

/** La barre telle que la tracent ces réglages, orientée comme ses voisines là où est le bâtiment. */
function aTracer(poste: Poste, start: Vec3, end: Vec3): BarreDApercu & { readonly up: Vec3 } {
  const { profil, role, rotation } = poste.reglages();
  const ax = normalize(sub(end, start));
  const mene = blocDeplace(poste.projet(), poste.modele())?.mouvement ?? null;
  return { profil, start, end, up: rotateAround(hautNaturel(ax, role, mene), ax, (rotation * Math.PI) / 180) };
}

export function* barre(poste: Poste): Commande {
  const sommets: Vec3[] = [];
  for (;;) {
    const r = poste.reglages();
    const de = sommets.at(-1);
    const ce = `${r.profil} ${r.nuance}${r.role === 'libre' ? '' : `, ${NOM_DU_ROLE[r.role]}`}${r.rotation === 0 ? '' : `, tourné de ${ecrire(r.rotation)}°`}`;
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: de ? `Barre ${ce} — point suivant, ou longueur [Entrée pour finir]` : `Barre ${ce} — premier point`,
      ...(de ? { base: de } : {}),
      options: [
        PROFIL,
        NUANCE,
        { mot: 'R', libelle: 'rôle' },
        { mot: 'A', libelle: 'angle du profil' },
        ...(sommets.length > 2 ? [{ mot: 'C', libelle: 'fermer' }] : []),
        ...(sommets.length > 1 ? [{ mot: 'U', libelle: 'annuler la dernière' }] : []),
      ],
      apercu: (v) => (de && distance(de, v.p) > 1 ? { barres: [aTracer(poste, de, v.p)] } : {}),
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      if (x.mot === 'P') yield* demanderProfil(poste);
      else if (x.mot === 'N') yield* demanderNuance(poste);
      else if (x.mot === 'R') yield* demanderRole(poste);
      else if (x.mot === 'A') {
        const a = yield* nombre(poste, { invite: 'Angle du profil autour de son axe (degrés)', defaut: r.rotation });
        if (a !== null) poste.regler({ rotation: a });
      } else if (x.mot === 'U') {
        poste.annuler();
        sommets.pop();
      } else if (de) {
        tirerUneBarre(poste, de, sommets[0] as Vec3);
        return;
      }
      continue;
    }
    if (!de || tirerUneBarre(poste, de, x.p)) sommets.push(x.p);
  }
}

function tirerUneBarre(poste: Poste, start: Vec3, end: Vec3): boolean {
  const { profil, nuance, role } = poste.reglages();
  const r = poste.executer(`Tracer ${profil}`, (p) => {
    const { up } = aTracer(poste, start, end);
    const c = tracerBarre(p, { profil, nuance, role, start, end, rotation: rotationPour(sub(end, start), up) });
    if (!c) poste.dire('Barre : au moins 20 mm entre les deux points.');
    return c;
  });
  return r !== null;
}

/* ---------------- Tôle ---------------- */

/** Où la tôle se pose : son plan, la barre qui la porte, et si elle s'appuie contre une face. */
interface Assise {
  readonly plan: PlanDeTravail;
  readonly porteur: string | null;
  readonly contreUneFace: boolean;
}

/** Barre à laquelle tient une pièce : elle-même, ou celle qui la porte. */
function barrePorteuse(poste: Poste, id: string | undefined): Member | undefined {
  const m = poste.modele();
  const b = m.members.find((x) => x.id === id);
  if (b || id === undefined) return b;
  const porteur = [...m.plates, ...m.haunches].find((x) => x.id === id)?.porteur;
  return m.members.find((x) => x.id === porteur);
}

/** Le premier point dit où la tôle se pose : contre la face cliquée, sinon dans le plan de travail. */
function assiseDe(poste: Poste, x: Point): Assise {
  const sous = x.visee?.sous;
  const b = barrePorteuse(poste, sous?.id);
  const porteur = b?.id ?? null;
  const fixe = poste.planFixe();
  if (fixe || !sous) return { plan: planPar(fixe ?? poste.plan(), x.p), porteur, contreUneFace: false };
  return { plan: planDeFace(x.p, sous.normale, b && memberFrame(b).ax), porteur, contreUneFace: true };
}

function* premierSommet(poste: Poste, nom: string, invite: string, options: readonly Option[] = []): Dialogue<{ readonly x: Point; readonly a: Assise } | Choisie | null> {
  for (;;) {
    const { epaisseur, nuance } = poste.reglages();
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: `${nom} ép. ${ecrire(epaisseur)} ${nuance} — ${invite}`,
      plan: poste.planFixe() ?? 'face',
      options: [...options, EPAISSEUR, NUANCE],
    });
    if (x.type === 'fin') return null;
    if (x.type === 'point') return { x, a: assiseDe(poste, x) };
    if (x.mot === 'E') yield* demanderEpaisseur(poste);
    else if (x.mot === 'N') yield* demanderNuance(poste);
    else return x;
  }
}

function poserLaTole(poste: Poste, nom: string, a: Assise, sommets: readonly Vec3[]): boolean {
  const { epaisseur, nuance } = poste.reglages();
  // Contre une face, elle prend son épaisseur vers le dehors ; dans un plan, de part et d'autre.
  const recul = a.contreUneFace ? 0 : -epaisseur / 2;
  const r = poste.executer(`Tracer une tôle ép. ${ecrire(epaisseur)}`, (p, m) =>
    ou(poste, nom, tracerTole(p, m, { sommets: sommets.map((q) => add(q, scale(a.plan.n, recul))), vers: a.plan.n, epaisseur, nuance, porteur: a.porteur })),
  );
  if (r) poste.choisir(r.crees);
  return r !== null;
}

export function* tole(poste: Poste): Commande {
  const debut = yield* premierSommet(poste, 'Tôle', 'premier sommet, sur la face où elle se pose', [
    { mot: 'R', libelle: 'rectangle' },
    { mot: 'C', libelle: 'rectangle centré' },
  ]);
  if (!debut) return;
  if (!('a' in debut)) return yield* rectangleDe(poste, debut.mot === 'C');
  const { a } = debut;
  const sommets = [debut.x.p];
  for (;;) {
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: `Tôle — sommet suivant${sommets.length > 2 ? ' [Entrée pour fermer]' : ''}`,
      base: sommets.at(-1) as Vec3,
      plan: a.plan,
      options: [
        ...(sommets.length > 1 ? [{ mot: 'U', libelle: 'annuler le dernier' }] : [{ mot: 'R', libelle: 'rectangle' }]),
        ...(sommets.length > 2 ? [{ mot: 'C', libelle: 'fermer' }] : []),
      ],
      apercu: (v) => ({ contours: [[...sommets, projeterSurPlan(a.plan, v.p)]], points: sommets }),
    });
    if (x.type === 'option' && x.mot === 'U') sommets.pop();
    else if (x.type === 'option' && x.mot === 'R') return yield* coinOppose(poste, a, sommets[0] as Vec3, false);
    else if (x.type === 'point' && distance(x.p, sommets[0] as Vec3) > 0.5) sommets.push(projeterSurPlan(a.plan, x.p));
    else if (sommets.length > 2) {
      if (poserLaTole(poste, 'Tôle', a, sommets)) return;
      sommets.pop();
    } else if (x.type === 'fin') return;
  }
}

export const rectangle = (poste: Poste): Commande => rectangleDe(poste, false);

function* rectangleDe(poste: Poste, centre: boolean): Commande {
  const debut = yield* premierSommet(poste, 'Tôle rectangulaire', centre ? 'centre, sur la face où elle se pose' : 'premier coin, sur la face où elle se pose', [
    centre ? { mot: 'R', libelle: 'par deux coins' } : { mot: 'C', libelle: 'par son centre' },
  ]);
  if (!debut) return;
  if (!('a' in debut)) return yield* rectangleDe(poste, debut.mot === 'C');
  yield* coinOppose(poste, debut.a, debut.x.p, centre);
}

/** Les quatre coins d'un rectangle du plan, de son premier coin ou de son centre à un autre coin. */
function coins(plan: PlanDeTravail, de: Vec3, q: Vec3, centre: boolean): Vec3[] {
  const d = sub(q, de);
  const [a, b] = [scale(plan.u, dot(d, plan.u)), scale(plan.v, dot(d, plan.v))];
  const o = centre ? sub(sub(de, a), b) : de;
  const k = centre ? 2 : 1;
  return [o, add(o, scale(a, k)), add(add(o, scale(a, k)), scale(b, k)), add(o, scale(b, k))];
}

function* coinOppose(poste: Poste, a: Assise, de: Vec3, centre: boolean): Commande {
  for (;;) {
    const x = yield* point(poste, {
      invite: `Tôle — coin opposé, ou « ${centre ? 'demi-largeur,demi-hauteur' : 'largeur,hauteur'} »`,
      base: de,
      plan: a.plan,
      apercu: (v) => {
        const c = coins(a.plan, de, projeterSurPlan(a.plan, v.p), centre);
        return { contours: [c], texte: `${ecrire(Math.round(distance(c[0] as Vec3, c[1] as Vec3)))} × ${ecrire(Math.round(distance(c[1] as Vec3, c[2] as Vec3)))}` };
      },
    });
    if (x.type !== 'point') return;
    if (poserLaTole(poste, 'Tôle', a, coins(a.plan, de, projeterSurPlan(a.plan, x.p), centre))) return;
  }
}

/* ---------------- Platine, raidisseurs ---------------- */

export function* platine(poste: Poste): Commande {
  for (;;) {
    const { epaisseur, nuance } = poste.reglages();
    const x = yield* piece(
      poste,
      { invite: `Platine en bout ép. ${ecrire(epaisseur)} ${nuance} — la barre, près du bout [Entrée pour finir]`, options: [EPAISSEUR, NUANCE] },
      uneBarre(poste, 'Platine'),
    );
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      yield* x.mot === 'E' ? demanderEpaisseur(poste) : demanderNuance(poste);
      continue;
    }
    const b = poste.modele().members.find((q) => q.id === x.sous.id) as Member;
    const bout = aboutProche(b, x.sous.point);
    const u = platineUsuelle(b);
    const mot = yield* texte({ invite: 'Platine — largeur, hauteur (mm)', defaut: `${u.largeur},${u.hauteur}` });
    const [largeur, hauteur] = lireNombres(mot ?? '') ?? [];
    if (!largeur || !hauteur || largeur <= 0 || hauteur <= 0) {
      poste.dire('Platine : deux nombres, « 200,320 ».');
      continue;
    }
    poste.executer(`Platine ép. ${ecrire(epaisseur)}`, (p, m) => {
      const c = coiffer(p, m, b.id, bout, { epaisseur, nuance, largeur, hauteur });
      if (!c) poste.dire('Platine : cette barre est déjà assemblée à ce bout. Reprenez la platine qui s’y trouve, ou coupez la barre d’abord.');
      return c;
    });
  }
}

export function* raidisseur(poste: Poste): Commande {
  for (;;) {
    const { epaisseur, nuance } = poste.reglages();
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: `Raidisseurs ép. ${ecrire(epaisseur)} ${nuance} — la barre en I, à l’endroit voulu [Entrée pour finir]`,
      options: [EPAISSEUR, NUANCE],
      apercu: (v) => {
        const b = poste.modele().members.find((q) => q.id === v.sous?.id);
        return b ? { contours: [traitDeScie(b, abscisse(b, v.p))] } : {};
      },
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      yield* x.mot === 'E' ? demanderEpaisseur(poste) : demanderNuance(poste);
      continue;
    }
    const b = poste.modele().members.find((q) => q.id === x.visee?.sous?.id);
    if (!b) {
      poste.dire('Raidisseurs : cliquez une barre en I.');
      continue;
    }
    poste.executer('Poser 2 raidisseurs', (p) => {
      const c = raidir(p, b, Math.round(abscisse(b, x.p)), epaisseur, nuance);
      if (!c) poste.dire('Raidisseurs : seulement entre les semelles d’un profil en I, et pas dans la coupe.');
      return c;
    });
  }
}

/* ---------------- Souder ---------------- */

export function* souder(poste: Poste): Commande {
  const a = yield* piece(poste, { invite: 'Souder — pièce porteuse' });
  if (a.type !== 'piece') return;
  const b = yield* piece(poste, { invite: 'Souder — pièce à souder dessus', apercu: () => ({ surligne: [a.sous.id] }) }, (id) =>
    id === a.sous.id ? 'Souder : cliquez une autre pièce.' : null,
  );
  if (b.type !== 'piece') return;
  const c = cordonProbable(poste.modele(), a.sous.id, b.sous.id);
  if (!c) return poste.dire('Souder : ces deux pièces ne se soudent pas.');
  const longueur = yield* nombre(poste, { invite: `Souder — longueur du cordon${c.type === 'angle-double' ? ', d’un côté' : ''} (mm)`, defaut: c.longueur, mini: 1 });
  if (longueur === null) return;
  const gorge = yield* nombre(poste, { invite: 'Souder — gorge a (mm)', defaut: c.gorge, mini: 1, maxi: 50 });
  if (gorge === null) return;
  const r = poste.executer('Souder 2 pièces', (p, m) => {
    const s = souderLesPieces(p, m, { ...c, longueur, gorge, continu: true, entre: [a.sous.id, b.sous.id], at: c.at });
    return s && { ...s.retouche, cordon: s.cordon };
  });
  if (r) poste.dire(`Soudé : a${ecrire(gorge)}, ${c.type === 'angle-double' ? '2 × ' : ''}${ecrire(Math.round(longueur))} mm.`);
}

/* ---------------- Mesurer ---------------- */

const mm = (v: number): string => decimal(v, 1);

export function* mesurer(poste: Poste): Commande {
  const a = yield* point(poste, { invite: 'Distance — premier point' });
  if (a.type !== 'point') return;
  const b = yield* point(poste, { invite: 'Distance — second point', base: a.p });
  if (b.type !== 'point') return;
  const d = sub(b.p, a.p);
  const plat = Math.hypot(d.x, d.y);
  poste.dire(`Distance ${mm(distance(a.p, b.p))} mm — ΔX ${mm(d.x)}, ΔY ${mm(d.y)}, ΔZ ${mm(d.z)}, à plat ${mm(plat)}, pente ${mm(plat < 1e-6 ? 90 : (Math.atan(Math.abs(d.z) / plat) * 180) / Math.PI)}°.`);
}
