import { jarretsParRepere, longueurTeteBeche, type LotDeJarrets } from '../../bom/jarrets';
import { haunchMassKg } from '../../build/buildProject';
import { couperDemiPlan } from '../../build/connections/geom';
import type { StructuralModel } from '../../build/types';
import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { anglesDuJarret, hauteurOfferte, jarretCouche, seDecoupeDansSonProfil, type JarretCouche } from '../../geometry/jarret';
import { sectionOutline, type Pt2 } from '../../geometry/section';
import { decimal, milliers } from '../../math/nombre';
import { deg2rad, roundMm } from '../../math/tolerance';
import { cotesCumulees } from '../barre/cotes';
import { coteLineaire } from '../dimension';
import { poserAuMieux } from '../encombrement';
import { dessinerCadre, fenetreDe, type CartoucheData, type SheetFormat } from '../layout';
import { largeurTexte } from '../metriques';
import { choisirEchelle, ECHELLES } from '../scale';
import { DrawScene, pt, type Bbox, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { ecrireFiche } from './debit';

/**
 * PLAN DE DÉCOUPE D'UN JARRET — couché sur sa semelle, comme on le trace.
 *
 * ⚠ Il n'existait pas. La liste de débit donnait sa longueur, le plan d'assemblage
 * montrait où le souder ; rien ne disait comment le tirer d'un profil. Un jarret se
 * trace par ses sommets : une abscisse le long de la semelle, une hauteur au-dessus
 * d'elle. Les longueurs de ses rives et ses deux angles servent à le contrôler.
 *
 * Le second jarret sort de ce que le premier laisse : la figure du bas montre les
 * deux tête-bêche, dans la longueur même que le calepinage commande.
 */

/** Bandeau du haut : la fiche, et la section à la racine. */
const BANDEAU = 44;
/** À gauche des vues : la cote de hauteur. */
const GAUCHE = 26;
const DROITE = 14;
/** Au-dessus et au-dessous de la vue cotée : son titre et sa cote de rive, puis ses cotes cumulées. */
const VUE = { dessus: 18, dessous: 18 };
/** Autour de la figure tête-bêche : son titre, sa cote. */
const PAIRE = { dessus: 7, dessous: 11 };
/** Moins haute que cela, la figure tête-bêche ne se lit plus ; et un jarret n'y porte plus son repère (mm). */
const PAIRE_LISIBLE = 10;
const REPERE_LISIBLE = 7;
/** Au-delà de ce dénominateur, la vue passe sur un A3 si elle y gagne une échelle. */
const VUE_LISIBLE = 10;
const TEXTE = 2.2;

export interface OptionsJarret {
  readonly page: number;
  readonly total: number;
  readonly meta: CartoucheData['meta'];
}

/** Un plan par repère de jarret. */
export function sheetsJarrets(model: StructuralModel, trait: number, opts: OptionsJarret): Sheet[] {
  return jarretsParRepere(model).flatMap((lot) => {
    const profil = getProfile(lot.jarret.profileId);
    return profil.shape === 'I' ? [sheetJarret(lot, profil, trait, opts)] : [];
  });
}

function sheetJarret(lot: LotDeJarrets, profil: IProfile, trait: number, opts: OptionsJarret): Sheet {
  const { jarret, nombre } = lot;
  const couche = jarretCouche(jarret);
  // Deux jarrets dans une même longueur : quand il y en a deux, et que le profil les contient.
  const paire = nombre > 1 && seDecoupeDansSonProfil(jarret) ? longueurTeteBeche(jarret, trait) : null;

  const surA4 = miseEnPage(couche, profil, paire, 'A4');
  const surA3 = surA4.vue > VUE_LISIBLE ? miseEnPage(couche, profil, paire, 'A3') : surA4;
  const page = surA3.vue < surA4.vue ? surA3 : surA4;
  const fenetre = fenetreDe(page.format);
  const s = new DrawScene();

  const x = fenetre.min.x + GAUCHE;
  const yVue = fenetre.max.y - BANDEAU - VUE.dessus - couche.hauteur / page.vue;
  s.texte(pt(fenetre.min.x + 2, fenetre.max.y - BANDEAU - 3), `ÂME — jarret couché sur sa semelle — 1:${page.vue}`, { hauteur: TEXTE, gras: true });
  tracerCote(s, couche, profil, page.vue, pt(x, yVue), fenetre);
  if (paire !== null) tracerPaire(s, jarret.mark, couche, profil, paire, page.paire, pt(x, yVue - VUE.dessous - PAIRE.dessus - profil.h / page.paire), fenetre);

  sectionALaRacine(s, couche, profil, fenetre);
  ecrireFiche(s, rubriques(lot, couche, profil, paire), fenetre);
  const titre = `Jarret ${jarret.mark} — ${profil.id}`;
  dessinerCadre(s, page.format, { meta: opts.meta, titre, echelle: page.vue, page: opts.page, total: opts.total });
  return { id: `debit-${jarret.mark}`, kind: 'debit', titre, format: page.format, echelle: page.vue, scene: s, postes: ['debit'] };
}

/** Échelles de la vue cotée et de la figure tête-bêche : les plus grandes qui tiennent ensemble sur la feuille. */
function miseEnPage(c: JarretCouche, profil: IProfile, paire: number | null, format: SheetFormat): { format: SheetFormat; vue: number; paire: number } {
  const f = fenetreDe(format);
  const [L, H] = [f.max.x - f.min.x - GAUCHE - DROITE, f.max.y - f.min.y - BANDEAU];
  for (const vue of ECHELLES) {
    const reste = H - VUE.dessus - VUE.dessous - c.hauteur / vue;
    if (c.longueur / vue > L || reste < 0) continue;
    if (paire === null) return { format, vue, paire: vue };
    const e = ECHELLES.find((d) => d >= vue && paire / d <= L && profil.h / d + PAIRE.dessus + PAIRE.dessous <= reste);
    if (e !== undefined && profil.h / e >= PAIRE_LISIBLE) return { format, vue, paire: e };
  }
  const maxi = ECHELLES[ECHELLES.length - 1] as number;
  return { format, vue: maxi, paire: maxi };
}

/** Sommets du jarret couché, l'origine des abscisses à sa pointe la plus à gauche. */
function sommets(c: JarretCouche): { readonly bas: Pt; readonly haut: Pt; readonly pointe: Pt } {
  const recul = Math.min(0, c.avance);
  return { bas: pt(-recul, 0), haut: pt(c.avance - recul, c.hauteur), pointe: pt(c.semelle - recul, 0) };
}

/** Le jarret coté : les abscisses de ses sommets depuis l'about, sa hauteur, sa rive et ses deux angles. */
function tracerCote(s: DrawScene, c: JarretCouche, profil: IProfile, echelle: number, o: Pt, fenetre: Bbox): void {
  const P = (q: Pt): Pt => pt(o.x + q.x / echelle, o.y + q.y / echelle);
  const { bas, haut, pointe } = sommets(c);
  const [B, H, T] = [P(bas), P(haut), P(pointe)];
  const debut = s.length;
  s.polyligne([B, T, H], true, 'contour');

  // Le dessus de la semelle, d'une rive à l'autre : au-delà, elle s'amincit jusqu'à la pointe.
  const part = profil.tf / c.hauteur;
  const pleine = pt(pointe.x + (haut.x - pointe.x) * part, profil.tf);
  s.ligne(P(pt(bas.x + (haut.x - bas.x) * part, profil.tf)), P(pleine), 'contour-fin');

  s.ligne(H, pt(H.x, B.y), 'axe');
  s.vue(debut, { echelle });
  coteLineaire(s, H, T, 6, Math.hypot(pointe.x - haut.x, haut.y), { hauteurTexte: TEXTE });
  coteLineaire(s, pt(o.x, B.y), pt(o.x, H.y), 10, c.hauteur, { hauteurTexte: TEXTE, attaches: false });
  for (const [x, y] of [[B.x, B.y], [H.x, H.y]] as const) s.ligne(pt(x - 1.5, y), pt(o.x - 12, y), 'cotation');

  const points = [bas.x, haut.x, pleine.x, pointe.x].filter((x) => x > 0.5);
  cotesCumulees(s, { s: 0, x: o.x, depuis: o.y }, points.map((x) => ({ s: x, vise: P(pt(x, 0)) })), o.y - 5, -1, TEXTE);

  const { racine, pointe: aigu } = anglesDuJarret(c);
  coterRacine(s, B, racine, fenetre);
  /*
   * À la pointe, le nombre se loge entre le dessus de la semelle et la rive, assez
   * loin pour qu'elles s'écartent ; devant la pointe quand elles ne s'écartent jamais.
   */
  const semelle = profil.tf / echelle;
  const rayon = (semelle + TEXTE + 2.4) / Math.tan(deg2rad(aigu));
  const milieu = rayon + 1.2 + largeurTexte(enDegres(aigu), TEXTE) / 2;
  if (milieu > 0.7 * (T.x - H.x)) {
    s.texte(pt(T.x + 3, T.y + 0.8), enDegres(aigu), { hauteur: TEXTE });
    return;
  }
  s.arc(T, rayon, deg2rad(180 - aigu), Math.PI, 'cotation');
  s.texte(pt(T.x - milieu, T.y + (semelle + milieu * Math.tan(deg2rad(aigu))) / 2), enDegres(aigu), { hauteur: TEXTE, ancrage: 'centre', ligneDeBase: 'milieu' });
}

const enDegres = (valeur: number): string => `${decimal(valeur, 1)}°`;

/** L'angle de la racine sur la semelle, au premier rayon qui laisse son nombre dans un blanc. */
function coterRacine(s: DrawScene, sommet: Pt, angle: number, fenetre: Bbox): void {
  const essais = [0.5, 0.62, 0.38].flatMap((part) =>
    [10, 13, 16, 8].map((r) => (b: DrawScene): void => {
      const a = deg2rad(part * angle);
      b.arc(sommet, r, 0, deg2rad(angle), 'cotation');
      b.texte(pt(sommet.x + (r + 1.2) * Math.cos(a), sommet.y + (r + 1.2) * Math.sin(a)), enDegres(angle), { hauteur: TEXTE, ligneDeBase: 'milieu' });
    }),
  );
  poserAuMieux(s, essais, fenetre);
}

/** Les deux jarrets dans leur longueur de profil, vus de côté ; ce qui reste, hachuré. */
function tracerPaire(s: DrawScene, mark: string, c: JarretCouche, profil: IProfile, longueur: number, echelle: number, o: Pt, fenetre: Bbox): void {
  const P = (q: Pt): Pt => pt(o.x + q.x / echelle, o.y + q.y / echelle);
  const { bas, haut, pointe } = sommets(c);
  const dessous = [bas, pointe, haut];
  const dessus = dessous.map((q) => pt(longueur - q.x, profil.h - q.y));
  const profile = [pt(0, 0), pt(longueur, 0), pt(longueur, profil.h), pt(0, profil.h)].map(P);
  s.texte(pt(fenetre.min.x + 2, o.y + profil.h / echelle + 3), `DEUX JARRETS TÊTE-BÊCHE DANS ${roundMm(longueur)} mm — 1:${echelle}`, { hauteur: TEXTE, gras: true });
  const debut = s.length;
  s.hachure(profile, [dessous.map(P), dessus.map(P)], 1.4, 45);
  s.polyligne(profile, true, 'contour-fin');
  for (const z of [profil.tf, profil.h - profil.tf]) s.ligne(P(pt(0, z)), P(pt(longueur, z)), 'contour-fin');
  for (const t of [dessous, dessus]) {
    s.polyligne(t.map(P), true, 'contour');
    if (c.hauteur / echelle < REPERE_LISIBLE) continue;
    s.texte(P(pt(t.reduce((x, q) => x + q.x, 0) / 3, t.reduce((y, q) => y + q.y, 0) / 3)), mark, { hauteur: TEXTE, ancrage: 'centre', ligneDeBase: 'milieu', layer: 'reperage' });
  }
  s.vue(debut, { echelle });
  coteLineaire(s, P(pt(0, 0)), P(pt(longueur, 0)), -7, longueur, { hauteurTexte: TEXTE });
  coteLineaire(s, P(pt(0, 0)), P(pt(0, profil.h)), 7, profil.h, { hauteurTexte: TEXTE });
}

/** La section du profil : ce que le jarret en garde à sa racine, hachuré, et ce qu'on en retire, en tireté. */
function sectionALaRacine(s: DrawScene, c: JarretCouche, profil: IProfile, fenetre: Bbox): void {
  const contour = sectionOutline(profil, 8).outer;
  const echelle = choisirEchelle({ min: pt(-profil.b / 2, -profil.h / 2), max: pt(profil.b / 2, profil.h / 2) }, { min: pt(0, 0), max: pt(34, 52) });
  const centre = pt(fenetre.max.x - 34, fenetre.max.y - 6 - profil.h / 2 / echelle);
  const P = (q: Pt2): Pt => pt(centre.x + q.y / echelle, centre.y + q.z / echelle);
  const garde = couperDemiPlan(contour, { y: 0, z: 1 }, Math.min(c.hauteur, profil.h) - profil.h / 2).map(P);
  const debut = s.length;
  s.polyligne(contour.map(P), true, 'cachee');
  s.hachure(garde, [], 1.2, 45);
  s.polyligne(garde, true, 'contour');
  s.vue(debut, { echelle });
  s.texte(pt(centre.x, centre.y - profil.h / 2 / echelle - 4), `Section à la racine — 1:${echelle}`, { hauteur: 2, ancrage: 'centre' });
}

function rubriques({ jarret, nombre }: LotDeJarrets, c: JarretCouche, profil: IProfile, paire: number | null): [string, string][] {
  const masse = haunchMassKg(jarret);
  return [
    ['Repère', jarret.mark],
    ['Profil', profil.id],
    ['Nuance', jarret.grade],
    ['Quantité', `${nombre}`],
    ['Semelle', `${roundMm(c.semelle)} mm`],
    ['Racine', `${roundMm(Math.hypot(c.avance, c.hauteur))} mm, à ${decimal(anglesDuJarret(c).racine, 1)}° de la semelle`],
    ['Rive d’âme', `${roundMm(Math.hypot(c.semelle - c.avance, c.hauteur))} mm, soudée sous la traverse`],
    ['Masse', `${milliers(masse, 1)} kg${nombre > 1 ? ` — lot de ${nombre} : ${milliers(masse * nombre)} kg` : ''}`],
    ['Débit', debit(profil, nombre, c, paire)],
  ];
}

/** Dans quoi couper le lot : des longueurs à deux jarrets, une à un seul s'ils sont en nombre impair. */
function debit(profil: IProfile, nombre: number, c: JarretCouche, paire: number | null): string {
  if (c.hauteur > hauteurOfferte(profil.id) + 0.5) {
    return `à reconstituer en tôle, âme de ${decimal(profil.tw, 1)} et semelle ${roundMm(profil.b)} × ${decimal(profil.tf, 1)} : l’${profil.id} n’offre que ${roundMm(hauteurOfferte(profil.id))} mm de haut`;
  }
  const seul = `${roundMm(c.longueur)} mm`;
  if (paire === null) return `une longueur de ${seul}`;
  const paires = Math.floor(nombre / 2);
  const deux = `${paires} longueur${paires > 1 ? 's' : ''} de ${roundMm(paire)} mm à deux jarrets`;
  return nombre % 2 === 1 ? `${deux}, une de ${seul} à un seul` : deux;
}
