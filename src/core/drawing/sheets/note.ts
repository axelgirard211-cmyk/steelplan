import { decimal } from '../../math/nombre';
import { AVERTISSEMENT, RATIO_LABELS, horsDomaineSecondOrdre, type ChecksReport } from '../../checks/types';
import { dessinerCadre, fenetreDe, type CartoucheData } from '../layout';
import { SANS_ECHELLE } from '../scale';
import { DrawScene, pt } from '../scene';
import type { Sheet } from '../sheet';
import {
  HAUTEUR_LIGNE,
  HAUTEUR_TETE,
  TEXTE,
  dessinerTableau,
  lignesParPage,
  type Colonne,
} from './nomenclature';

/**
 * NOTE DE PRÉ-DIMENSIONNEMENT.
 *
 * ⚠ Elle fait partie du dossier de plans, avec le même cartouche et le même
 * indice de révision. Un tableau de taux de travail imprimé séparément se
 * retrouve, six mois plus tard, à côté de plans qui ont changé — et personne ne
 * peut plus dire à quelle version il correspond.
 *
 * L'avertissement de pré-dimensionnement figure sur CHAQUE planche, pas seulement
 * sur la première : les feuilles se séparent, se photocopient et se transmettent
 * à l'unité. C'est le cartouche qui le porte, donc toutes les planches du dossier
 * l'ont — il n'y a rien à ajouter ici, et surtout pas une seconde copie du texte.
 */

export interface NoteOptions {
  readonly page: number;
  readonly total: number;
  readonly meta: CartoucheData['meta'];
}

const COLONNES: Colonne[] = [
  { titre: 'Rep.', poids: 5 },
  { titre: 'Profil', poids: 10 },
  { titre: 'Nuance', poids: 6 },
  { titre: 'Cl.', poids: 3, aDroite: true },
  { titre: 'N (kN)', poids: 7, aDroite: true },
  { titre: 'My (kN·m)', poids: 8, aDroite: true },
  { titre: 'Mz (kN·m)', poids: 8, aDroite: true },
  { titre: 'V (kN)', poids: 7, aDroite: true },
  { titre: 'Section', poids: 6, aDroite: true },
  { titre: 'Cisail.', poids: 6, aDroite: true },
  { titre: 'Flamb.', poids: 6, aDroite: true },
  { titre: 'Stab. N+M', poids: 8, aDroite: true },
  { titre: 'Flèche', poids: 6, aDroite: true },
  { titre: 'Élanc.', poids: 6, aDroite: true },
  { titre: 'Taux', poids: 6, aDroite: true },
  { titre: 'Gouverné par', poids: 14 },
  { titre: 'Combinaison', poids: 20 },
];

const taux = (v: number): string => (v <= 0 ? '—' : decimal(v, 2));

/**
 * Largeur d'un caractère, en fraction de la hauteur de texte.
 *
 * ⚠ Mesurée sur le rendu réel, pas estimée : 1,356 mm pour une hauteur de 2,2 mm,
 * soit 0,616. Une valeur trop faible fait croire qu'une ligne tient alors qu'elle
 * dépasse le cadre — et ce qui déborde ici, ce sont les hypothèses de calcul,
 * précisément ce qu'on ne peut pas se permettre de perdre à l'impression. La marge
 * portée à 0,65 couvre les chaînes riches en majuscules.
 */
export const LARGEUR_CARACTERE = 0.65;

/** Nombre de caractères qui tiennent sur une largeur donnée. */
export function caracteresParLigne(largeur: number, hauteur = TEXTE): number {
  return Math.max(10, Math.floor(largeur / (hauteur * LARGEUR_CARACTERE)));
}

export function sheetsNote(rapport: ChecksReport, opts: NoteOptions): Sheet[] {
  const format = 'A3' as const;
  const fenetre = fenetreDe(format);
  const parPage = lignesParPage();
  const lignes = rapport.lines.map((l) => [
    l.mark,
    l.profileId,
    l.grade,
    String(l.cls),
    decimal(l.nEd, 0),
    decimal(l.myEd, 1),
    decimal(l.mzEd, 2),
    decimal(l.vEd, 0),
    taux(l.ratios.section),
    taux(l.ratios.cisaillement),
    taux(l.ratios.flambement),
    taux(l.ratios.stabilite),
    taux(l.ratios.fleche),
    taux(l.ratios.elancement),
    decimal(l.ratio, 2),
    RATIO_LABELS[l.gouverne],
    l.combinaison,
  ]);

  const pages = Math.max(1, Math.ceil(lignes.length / parPage));
  const out: Sheet[] = [];
  let page = opts.page;

  for (let i = 0; i < pages; i++) {
    const titre =
      pages > 1
        ? `Note de pré-dimensionnement — taux de travail (${i + 1}/${pages})`
        : 'Note de pré-dimensionnement — taux de travail';
    const s = new DrawScene();
    dessinerCadre(s, format, {
      meta: opts.meta,
      titre,
      ...SANS_ECHELLE,
      page: page++,
      total: opts.total,
    });
    dessinerTableau(s, COLONNES, lignes.slice(i * parPage, (i + 1) * parPage), fenetre);
    out.push({
      id: pages > 1 ? `note-taux-${i + 1}` : 'note-taux',
      kind: 'nomenclature',
      titre,
      format,
      ...SANS_ECHELLE,
      scene: s,
    });
  }

  const suite = (planches: Sheet[]): void => {
    out.push(...planches);
    page += planches.length;
  };
  if (rapport.assemblages.length > 0) suite(planchesAssemblages(rapport, { ...opts, page }));
  suite(planchesHypotheses(rapport, { ...opts, page }));
  return out;
}

/* ------------------------------------------------------------------ */

/**
 * Planches des assemblages, sur deux colonnes.
 *
 * ⚠ Elles portent TOUTES les vérifications de chaque assemblage, et la liste de
 * ce que le calcul ne couvre pas. Le taux gouvernant seul dirait « 0,93 » sans
 * dire s'il faut épaissir la platine, grossir les boulons ou allonger les cordons.
 * Et une planche qui tairait les modes non examinés laisserait croire
 * l'assemblage entièrement vérifié — ce qu'il n'est pas.
 *
 * ⚠⚠ Elles n'étaient qu'UNE, et s'arrêtaient au bas de la feuille sans le dire :
 * sur le projet par défaut, le genou et le pied de poteau n'y figuraient pas.
 */
function planchesAssemblages(rapport: ChecksReport, opts: NoteOptions): Sheet[] {
  const largeur = largeurDeColonne(2);
  const blocs = rapport.assemblages.map((a): Bloc => {
    const texte = (t: string, x = 0, gras = false): Ligne[] =>
      couper(t, caracteresParLigne(largeur - x)).map((morceau) => ({
        avance: HAUTEUR_LIGNE,
        tracer: (s, x0, y) => s.texte(pt(x0 + x, y), morceau, { hauteur: TEXTE, gras }),
      }));
    return [
      ...couper(`${a.libelle} — ${a.boulon}`, caracteresParLigne(largeur, TEXTE * 1.25)).map(
        (morceau, i): Ligne => ({
          avance: HAUTEUR_LIGNE * (i === 0 ? 1.6 : 1.2),
          tracer: (s, x0, y) => s.texte(pt(x0, y), morceau, { hauteur: TEXTE * 1.25, gras: true }),
        }),
      ),
      { avance: 1.5, tracer: (s, x0, y) => s.ligne(pt(x0, y), pt(x0 + largeur, y), 'contour') },
      ...texte(`${a.sollicitations} — sous ${a.combinaison}`),
      ...texte(`Taux ${taux2(a.ratio)} — gouverné par : ${a.gouverne}`, 0, true),
      ...a.verifs.map(
        (v): Ligne => ({
          avance: HAUTEUR_LIGNE,
          tracer: (s, x0, y) => {
            s.texte(pt(x0 + 4, y), v.nom, { hauteur: TEXTE });
            // Sans unité, c'est un taux ou un élancement : une décimale ne le dirait pas.
            const d = v.unite === '—' ? 2 : 1;
            s.texte(pt(x0 + largeur * 0.88, y), `${decimal(v.ed, d)} / ${decimal(v.rd, d)}${v.unite === '—' ? '' : ` ${v.unite}`}`, {
              hauteur: TEXTE,
              ancrage: 'droite',
            });
            s.texte(pt(x0 + largeur - 1, y), taux2(v.ratio), { hauteur: TEXTE, gras: v.ratio > 1, ancrage: 'droite' });
          },
        }),
      ),
      ...a.nonCouvert.flatMap((nc) =>
        couper(nc, caracteresParLigne(largeur - 4) - 16).flatMap((morceau, i) => texte(i === 0 ? `⚠ non couvert : ${morceau}` : `   ${morceau}`, 4)),
      ),
    ];
  });
  return enPlanches('note-assemblages', 'Note de pré-dimensionnement — assemblages (EN 1993-1-8)', blocs, 2, opts);
}

const taux2 = (v: number): string => decimal(v, 2);

/** Découpe un texte à la largeur utile, aux espaces. */
function couper(texte: string, cars: number): string[] {
  const out: string[] = [];
  let ligne = '';
  for (const mot of texte.split(' ')) {
    if (ligne.length + mot.length + 1 > cars) {
      if (ligne) out.push(ligne);
      ligne = mot;
    } else ligne = ligne ? `${ligne} ${mot}` : mot;
  }
  if (ligne) out.push(ligne);
  return out;
}

/* ------------------------------------------------------------------ */

/** Planches des hypothèses, des combinaisons et des pièces non vérifiées. */
function planchesHypotheses(rapport: ChecksReport, opts: NoteOptions): Sheet[] {
  const largeur = largeurDeColonne(1);
  const blocs: Bloc[] = [];
  // Le titre d'une section ne reste jamais seul en bas de feuille : il voyage
  // avec son premier paragraphe.
  let titre: Ligne[] = [];
  const section = (t: string): void => {
    titre = [
      { avance: HAUTEUR_LIGNE * 1.4, tracer: (s, x0, y) => s.texte(pt(x0, y), t, { hauteur: TEXTE * 1.3, gras: true }) },
      { avance: 1.5, tracer: (s, x0, y) => s.ligne(pt(x0, y), pt(x0 + largeur, y), 'contour') },
      { avance: HAUTEUR_LIGNE * 0.4 },
    ];
  };
  const paragraphe = (texte: string, puce = '—'): void => {
    // Les lignes de continuation sont décalées de 4 mm : la largeur disponible
    // en est réduite d'autant.
    const lignes = couper(texte, caracteresParLigne(largeur - 4)).map(
      (morceau, i): Ligne => ({
        avance: HAUTEUR_LIGNE,
        tracer: (s, x0, y) => s.texte(pt(x0 + (i === 0 ? 0 : 4), y), i === 0 ? `${puce} ${morceau}` : morceau, { hauteur: TEXTE }),
      }),
    );
    blocs.push([...titre, ...lignes]);
    titre = [];
  };

  section('Avertissement');
  paragraphe(AVERTISSEMENT, '⚠');
  // En mode Eurocode, neige et vent sont calculés depuis le site : les hypothèses le détaillent.
  if (rapport.chargesSaisies) {
    paragraphe(
      'Les valeurs de neige et de vent sont celles saisies par l’utilisateur : elles ne sont ' +
        'ni calculées ni vérifiées par le logiciel.',
    );
  }

  section('Synthèse');
  paragraphe(
    `Taux de travail maximal ${taux2(rapport.maxRatio)} sur ` +
      `${rapport.lines.length} repères vérifiés ; ${rapport.nonVerifies} repère(s) au-delà de 1,00.`,
  );
  // ⚠ Juste sous les taux, qu'il invalide : plus bas, dans les hypothèses, il passait inaperçu.
  const horsDomaine = horsDomaineSecondOrdre(rapport);
  if (horsDomaine) paragraphe(horsDomaine, '⚠');
  const sansTaux = rapport.horsCalcul.length;
  if (sansTaux > 0) paragraphe(`${sansTaux} portique(s) retouché(s) à la main sans aucun taux : la raison est en tête des hypothèses.`, '⚠');

  section('Hypothèses de calcul');
  for (const h of rapport.hypotheses) paragraphe(h);

  // En colonnes : une par ligne, les trente combinaisons du mode Eurocode
  // prenaient à elles seules plus de la moitié d'une feuille.
  section('Combinaisons examinées');
  const libelles = rapport.combinations.map((c) => `· ${c.id} : ${c.label}${c.windDirection < 0 && !c.vent ? ' (vent en sens inverse)' : ''}`);
  const plusLong = Math.max(0, ...libelles.map((t) => t.length));
  const parRang = [3, 2].find((k) => plusLong <= caracteresParLigne(largeur / k - 2)) ?? 1;
  const rangs = Math.ceil(libelles.length / parRang);
  // De haut en bas, puis colonne suivante : l'ordre des numéros se suit de l'œil,
  // à condition que le tableau ne soit pas partagé entre deux feuilles.
  blocs.push([
    ...titre,
    ...Array.from({ length: rangs }, (_, i): Ligne => ({
      avance: HAUTEUR_LIGNE,
      tracer: (s, x0, y) => {
        for (let c = 0; c < parRang; c++) {
          const t = libelles[c * rangs + i];
          if (t) s.texte(pt(x0 + (c * largeur) / parRang, y), t, { hauteur: TEXTE });
        }
      },
    })),
  ]);
  titre = [];

  if (rapport.nonVerifiables.length > 0) {
    section('Pièces non vérifiées par le logiciel');
    for (const x of rapport.nonVerifiables) paragraphe(`${x.mark} : ${x.raison}`);
  }

  return enPlanches('note-hypotheses', 'Note de pré-dimensionnement — hypothèses et combinaisons', blocs, 1, opts);
}

/* ------------------------------------------------------------------ */
/* Mise en pages                                                       */
/* ------------------------------------------------------------------ */

/** Une ligne de la note : de combien descendre, puis ce qu'elle trace. */
interface Ligne {
  readonly avance: number;
  readonly tracer?: (s: DrawScene, x: number, y: number) => void;
}

/** Un ensemble de lignes qu'on ne sépare pas : un assemblage, un paragraphe. */
type Bloc = readonly Ligne[];

/** Blanc entre deux colonnes (mm). */
const GOUTTIERE = 8;
/** Une ligne qui tient au ras ne passe pas à la page suivante pour un arrondi. */
const EPS = 1e-6;

function largeurDeColonne(colonnes: number): number {
  const f = fenetreDe('A3');
  return (f.max.x - f.min.x - (colonnes - 1) * GOUTTIERE) / colonnes;
}

/**
 * Répartit des blocs sur autant de feuilles qu'il en faut, colonne après colonne.
 *
 * ⚠ Rien n'est jamais abandonné : une note qui s'arrête au bas de la feuille est
 * pire qu'une note absente, parce qu'elle a l'air complète.
 */
function enPlanches(id: string, titre: string, blocs: readonly Bloc[], colonnes: number, opts: NoteOptions): Sheet[] {
  const format = 'A3' as const;
  const fenetre = fenetreDe(format);
  const hauteur = fenetre.max.y - HAUTEUR_TETE - fenetre.min.y;
  const cols: Ligne[][] = [[]];
  let reste = hauteur;
  for (const bloc of blocs) {
    const besoin = bloc.reduce((t, l) => t + l.avance, 0);
    if (besoin > reste + EPS && reste < hauteur) {
      cols.push([]);
      reste = hauteur;
    }
    for (const l of bloc) {
      // Un bloc plus haut qu'une colonne entière se poursuit dans la suivante.
      if (l.avance > reste + EPS) {
        cols.push([]);
        reste = hauteur;
      }
      (cols[cols.length - 1] as Ligne[]).push(l);
      reste -= l.avance;
    }
  }

  const pages = Math.ceil(cols.length / colonnes);
  const largeur = largeurDeColonne(colonnes);
  return Array.from({ length: pages }, (_, i) => {
    const t = pages > 1 ? `${titre} (${i + 1}/${pages})` : titre;
    const s = new DrawScene();
    dessinerCadre(s, format, { meta: opts.meta, titre: t, ...SANS_ECHELLE, page: opts.page + i, total: opts.total });
    for (const [c, lignes] of cols.slice(i * colonnes, (i + 1) * colonnes).entries()) {
      let y = fenetre.max.y - HAUTEUR_TETE;
      for (const l of lignes) {
        y -= l.avance;
        l.tracer?.(s, fenetre.min.x + c * (largeur + GOUTTIERE), y);
      }
    }
    return { id: pages > 1 ? `${id}-${i + 1}` : id, kind: 'nomenclature', titre: t, format, ...SANS_ECHELLE, scene: s };
  });
}
