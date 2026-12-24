import { getProfile } from '../../catalog/index';
import { tauxDeChute, type CalepinageProfil, type Coupe, type Schema } from '../../bom/calepinage';
import { decimal, enMetres, milliers } from '../../math/nombre';
import { roundMm } from '../../math/tolerance';
import { fenetreDe, type CartoucheData } from '../layout';
import { couperEnLignes, largeurTexte } from '../metriques';
import { pt, type DrawScene, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { Curseur, planchesDe } from './curseur';

/**
 * PLANCHES DE CALEPINAGE — la feuille du scieur.
 *
 * Profil par profil, chaque SCHÉMA DE COUPE est dessiné comme la barre qu'il
 * décrit : les coupes bout à bout, à l'échelle de la barre, avec leur repère et
 * leur longueur, puis la chute hachurée. Le scieur lit « schéma 2 × 6 » et sort
 * six barres qu'il coupe toutes de la même façon : il ne recompose rien.
 *
 * Deux jarrets sortent tête-bêche d'une même longueur, séparés par une coupe biaise :
 * leur plan de pièce dit comment la tracer.
 */

const TEXTE = 2.0;
/** Étiquette posée au-dessus de la barre, quand la coupe est trop étroite pour la porter. */
const TEXTE_AU_DESSUS = 1.8;
/** D'une ligne d'étiquettes à la suivante. */
const PAS_AU_DESSUS = 2.7;
const PAS_COMMANDE = 3.4;
/** Tient une commande d'un seul tenant : « 62 × PA1 × 6000 mm » ne se coupe pas en fin de ligne. */
const INSECABLE = '\u00a0';
const HAUTEUR_BARRE = 6;
const PAS_SCHEMA = 13;
/** Ce qu'une étiquette laisse voir au moins d'une coupe biaise, ses deux côtés réunis. */
const BIAIS_LISIBLE = 10;
const ENTETE_PROFIL = 9;

export interface OptionsCalepinage {
  readonly meta: CartoucheData['meta'];
}

/** Une ou plusieurs planches A3, selon le nombre de schémas ; aucune quand il n'y a rien à couper. */
export function sheetsCalepinage(calepinage: readonly CalepinageProfil[], opts: OptionsCalepinage): Sheet[] {
  const aCouper = calepinage.filter((c) => c.schemas.length + c.aLongueur.length > 0);
  if (aCouper.length === 0) return [];
  const format = 'A3' as const;
  const fenetre = fenetreDe(format);
  const k = new Curseur(fenetre);

  for (const c of aCouper) {
    // Le titre du profil ne reste jamais seul en bas de planche.
    k.reserver(ENTETE_PROFIL + PAS_SCHEMA);
    enteteProfil(k, c, '');

    const xBarre = fenetre.min.x + 40;
    const largeurMaxi = fenetre.max.x - xBarre - 4;
    const plusLongue = Math.max(...c.schemas.map((x) => x.barre), 1);
    for (const sch of c.schemas) {
      const largeur = (largeurMaxi * sch.barre) / plusLongue;
      const etiquettes = etiquettesAuDessus(sch, xBarre, largeur, fenetre.max.x);
      const enPlus = Math.max(0, etiquettes.length - 1) * PAS_AU_DESSUS;
      if (k.reserver(PAS_SCHEMA + enPlus)) enteteProfil(k, c, ' (suite)');
      k.y -= enPlus;
      dessinerSchema(k.s, sch, xBarre, k.y, largeur, fenetre.min.x);
      for (const [i, ligne] of etiquettes.entries()) {
        for (const e of ligne) k.s.texte(pt(e.x, k.y + 0.8 + (etiquettes.length - 1 - i) * PAS_AU_DESSUS), e.texte, { hauteur: TEXTE_AU_DESSUS });
      }
      k.y -= PAS_SCHEMA;
    }

    if (c.aLongueur.length > 0) {
      // Les coupes qu'aucune barre ne contient, et les profils livrés à longueur.
      const parLongueur = new Map<string, number>();
      for (const x of c.aLongueur) {
        const cle = `${x.jarrets === 2 ? `(${nomDe(x)})` : x.mark} × ${roundMm(x.longueur)} mm`;
        parLongueur.set(cle, (parLongueur.get(cle) ?? 0) + 1);
      }
      const liste = [...parLongueur.entries()].map(([cle, nb]) => `${nb} × ${cle} ;`.replaceAll(' ', INSECABLE)).join(' ').slice(0, -2);
      const lignes = couperEnLignes(`À commander à longueur : ${liste}`, fenetre.max.x - fenetre.min.x, TEXTE, true);
      for (const [i, ligne] of lignes.entries()) {
        const pas = i < lignes.length - 1 ? PAS_COMMANDE : 6;
        k.reserver(pas);
        k.s.texte(pt(fenetre.min.x, k.y), ligne.replaceAll(INSECABLE, ' '), { hauteur: TEXTE, gras: true });
        k.y -= pas;
      }
    }
    k.y -= 4;
  }

  return planchesDe(k, 'calepinage', 'Calepinage de débit', opts.meta);
}

function enteteProfil(k: Curseur, c: CalepinageProfil, suite: string): void {
  const f = k.fenetre;
  const taux = decimal(tauxDeChute(c) * 100, 1);
  const barres = c.barres > 0 ? `${c.barres} barre${c.barres > 1 ? 's' : ''}` : 'à longueur';
  k.s.texte(pt(f.min.x, k.y), `${getProfile(c.profil).id} — ${c.grade}${suite}`, { hauteur: 3, gras: true });
  k.s.texte(pt(f.max.x, k.y), `${barres} — ${milliers(c.masseCommandee)} kg commandés — chute ${taux} %`, {
    hauteur: 2.4,
    ancrage: 'droite',
  });
  k.s.ligne(pt(f.min.x, k.y - 2), pt(f.max.x, k.y - 2), 'contour');
  k.y -= ENTETE_PROFIL;
}

/** Ce qu'on tire d'une longueur : une pièce, ou deux jarrets tête-bêche. */
const nomDe = (c: Coupe): string => (c.jarrets === 2 ? `2 ${c.mark} tête-bêche` : c.mark);

/** Coupes identiques qui se suivent dans la barre. */
function suitesDe(coupes: readonly Coupe[]): { coupe: Coupe; nombre: number }[] {
  const out: { coupe: Coupe; nombre: number }[] = [];
  for (const c of coupes) {
    const d = out.at(-1);
    if (d && nomDe(d.coupe) === nomDe(c) && roundMm(d.coupe.longueur) === roundMm(c.longueur)) d.nombre += 1;
    else out.push({ coupe: c, nombre: 1 });
  }
  return out;
}

/** Une suite de coupes identiques porte-t-elle son nom ? Deux jarrets : la coupe biaise doit encore se voir de part et d'autre. */
const nommeeDedans = (c: Coupe, l: number): boolean => l > largeurTexte(libelleDe(c), TEXTE) + 2 + (c.jarrets === 2 ? BIAIS_LISIBLE : 0);

const libelleDe = (c: Coupe): string => `${nomDe(c)} · ${roundMm(c.longueur)}`;

/**
 * Les étiquettes des coupes trop étroites pour porter la leur, dans l'ordre des
 * coupes, sur autant de lignes qu'il en faut.
 *
 * ⚠ Les pièces d'une suite en partagent une : douze « CO1 » s'y superposaient,
 * sans dire à quelle longueur les couper. Et trente échantignolles toutes
 * différentes — retouchées à la main — en poussaient la moitié hors de la feuille.
 */
function etiquettesAuDessus(sch: Schema, x0: number, largeur: number, xMax: number): { texte: string; x: number }[][] {
  const k = largeur / sch.barre;
  const lignes: { texte: string; x: number }[][] = [];
  let x = x0;
  let fin = Infinity;
  for (const { coupe, nombre } of suitesDe(sch.coupes)) {
    const l = coupe.longueur * k;
    if (!nommeeDedans(coupe, l)) {
      const texte = nombre > 1 ? `${nombre} × ${libelleDe(coupe)}` : libelleDe(coupe);
      const w = largeurTexte(texte, TEXTE_AU_DESSUS);
      const voulu = Math.max(x0, Math.min(x + (nombre * l - w) / 2, xMax - w));
      if (Math.max(fin, voulu) + w > xMax) {
        lignes.push([]);
        fin = -Infinity;
      }
      const gauche = Math.max(fin, voulu);
      (lignes.at(-1) as { texte: string; x: number }[]).push({ texte, x: gauche });
      fin = gauche + w + 1.5;
    }
    x += nombre * l;
  }
  return lignes;
}

/** Une barre, ses coupes bout à bout, et sa chute hachurée. */
function dessinerSchema(s: DrawScene, sch: Schema, x0: number, y: number, largeur: number, xLegende: number): void {
  const k = largeur / sch.barre;
  s.texte(pt(xLegende, y - 1), `Schéma ${sch.numero}`, { hauteur: 2.4, gras: true });
  const nature = sch.surMesure ? 'longueur de' : 'barre';
  s.texte(pt(xLegende, y - 4.6), `× ${sch.nombre} — ${nature} ${enMetres(sch.barre)}`, { hauteur: TEXTE });

  const yb = y - HAUTEUR_BARRE;
  const debut = s.length;
  s.rectangle(pt(x0, yb), pt(x0 + largeur, y), 'contour');
  let x = x0;
  for (const { coupe, nombre } of suitesDe(sch.coupes)) {
    const l = coupe.longueur * k;
    const dedans = nommeeDedans(coupe, l);
    for (let i = 1; i <= nombre; i += 1) {
      s.ligne(pt(x + i * l, yb), pt(x + i * l, y), 'contour');
      if (dedans) s.texte(pt(x + (i - 0.5) * l, yb + 1.6), libelleDe(coupe), { hauteur: TEXTE, ancrage: 'centre' });
      if (coupe.jarrets === 2) couperEnBiais(s, x + (i - 1) * l, y, l, dedans ? largeurTexte(libelleDe(coupe), TEXTE) + 2 : 0);
    }
    x += nombre * l;
  }
  // La chute, hachurée : ce qui part au stock ou à la ferraille.
  if (sch.chute > 0.5) {
    const xf = x0 + largeur;
    s.hachure([pt(x, yb), pt(xf, yb), pt(xf, y), pt(x, y)], [], 1.4, 45);
    s.texte(pt(xf + 1, yb - 3), `chute ${roundMm(sch.chute)}`, { hauteur: 1.7, ancrage: 'droite' });
  }
  // En long seulement : sa hauteur n'est à aucune échelle.
  s.vue(debut, { echelle: 1 / k });
}

/** La coupe qui sépare deux jarrets, d'une semelle à l'autre ; elle s'interrompt sur l'étiquette. */
function couperEnBiais(s: DrawScene, x: number, y: number, l: number, etiquette: number): void {
  const sur = (dx: number): Pt => pt(x + dx, y - (HAUTEUR_BARRE * dx) / l);
  if (etiquette === 0) {
    s.ligne(sur(0), sur(l), 'contour-fin');
    return;
  }
  s.ligne(sur(0), sur((l - etiquette) / 2), 'contour-fin');
  s.ligne(sur((l + etiquette) / 2), sur(l), 'contour-fin');
}
