import { couperEnLignes, largeurTexte } from '../drawing/metriques';
import { DrawScene, pt, type Bbox } from '../drawing/scene';
import type { Devis, LigneDevis, LotDuDevis } from './devis';
import { argent, dateFr, nombre, taux } from './ecriture';

/**
 * MISE EN PAGE DU DEVIS — A4 portrait.
 *
 * Le document est une suite de `DrawScene`, comme les planches : l'aperçu à
 * l'écran et le PDF en sont deux traductions, et ce que l'on relit est ce que le
 * client reçoit. Le logo est la seule image ; il est posé à part, à sa place.
 */

export const PAGE_DEVIS = { largeur: 210, hauteur: 297 } as const;
const GAUCHE = 16;
const DROITE = PAGE_DEVIS.largeur - 16;
const HAUT = PAGE_DEVIS.hauteur - 14;
/** Rien ne descend sous cette ligne : le pied de page occupe la place. */
const BAS = 24;
const LARGEUR = DROITE - GAUCHE;

const CORPS = 2.35;
const PETIT = 2.05;
const TITRE = 2.7;
/** Interligne, en hauteurs de caractère. */
const INTERLIGNE = 1.9;

export interface PageDevis {
  readonly scene: DrawScene;
  /** Emplacement du logo sur cette page (mm, repère de la scène). */
  readonly logo: Bbox | null;
}

/** `volume` dessine le bâtiment dans la zone qu'on lui donne. */
export function pagesDevis(d: Devis, volume: ((s: DrawScene, zone: Bbox) => void) | null = null): PageDevis[] {
  const c = new Composition();
  const logo = entete(c, d);
  adresses(c, d);
  presentation(c, d, volume);
  tableauDesLots(c, d, 'Prix', d.lots, hauteurDesTotaux(d));
  totaux(c, d);
  if (d.options.length > 0) tableauDesLots(c, d, 'Options, non comprises dans le total', d.options);
  enumeration(c, 'Non compris dans le prix', d.nonCompris);
  enumeration(c, 'Précisions', d.precisions);
  conditions(c, d);
  signatures(c, d);
  c.pages.forEach((s, i) => piedDePage(s, d, i + 1, c.pages.length));
  return c.pages.map((scene, i) => ({ scene, logo: i === 0 ? logo : null }));
}

/* ------------------------------------------------------------------ */

/** La page en cours et la hauteur où l'on écrit. */
class Composition {
  readonly pages: DrawScene[] = [];
  s!: DrawScene;
  y = 0;
  constructor() {
    this.page();
  }
  page(): void {
    this.s = new DrawScene();
    this.pages.push(this.s);
    this.y = HAUT;
  }
  /** Garantit `h` mm ; ouvre une page si la place manque. */
  reserver(h: number): void {
    if (this.y - h < BAS) this.page();
  }
  /** Un paragraphe coupé à la largeur donnée ; renvoie la hauteur prise. */
  paragraphe(x: number, y: number, largeur: number, texte: string, hauteur = CORPS, gras = false): number {
    const lignes = couperEnLignes(texte, largeur, hauteur, gras);
    lignes.forEach((l, i) => this.s.texte(pt(x, y - hauteur - i * hauteur * INTERLIGNE), l, { hauteur, gras }));
    return lignes.length * hauteur * INTERLIGNE;
  }
  /** Un paragraphe écrit à la suite, ligne à ligne : trop long, il passe à la page suivante. */
  coulant(x: number, texte: string): void {
    const pas = CORPS * INTERLIGNE;
    for (const l of couperEnLignes(texte, DROITE - x, CORPS)) {
      this.reserver(pas);
      this.s.texte(pt(x, this.y - CORPS), l, { hauteur: CORPS });
      this.y -= pas;
    }
  }
  titre(texte: string): void {
    this.s.texte(pt(GAUCHE, this.y - TITRE), texte, { hauteur: TITRE, gras: true });
    this.y -= TITRE + 1.6;
    this.s.ligne(pt(GAUCHE, this.y), pt(DROITE, this.y), 'contour');
    this.y -= 2.2;
  }
}

const hauteurDe = (texte: string, largeur: number, hauteur = CORPS, gras = false): number =>
  couperEnLignes(texte, largeur, hauteur, gras).length * hauteur * INTERLIGNE;

/* ------------------------------------------------------------------ */
/* Tête du document                                                    */
/* ------------------------------------------------------------------ */

function entete(c: Composition, d: Devis): Bbox | null {
  const e = d.entreprise;
  let y = c.y;
  let logo: Bbox | null = null;
  if (e.logo) {
    const k = Math.min(52 / e.logo.largeur, 20 / e.logo.hauteur);
    logo = { min: pt(GAUCHE, y - e.logo.hauteur * k), max: pt(GAUCHE + e.logo.largeur * k, y) };
    y -= e.logo.hauteur * k + 2.5;
  }
  if (e.raisonSociale.trim()) y -= c.paragraphe(GAUCHE, y, 100, e.raisonSociale.trim(), e.logo ? CORPS : 4, true) + (e.logo ? 0 : 0.8);
  for (const ligne of [...e.adresse.split('\n'), e.telephone, e.email].map((x) => x.trim()).filter((x) => x !== '')) {
    y -= c.paragraphe(GAUCHE, y, 100, ligne, PETIT);
  }

  // À droite : ce qui identifie le document.
  let yd = c.y;
  c.s.texte(pt(DROITE, yd - 5), d.intitule, { hauteur: 5, gras: true, ancrage: 'droite' });
  yd -= 9;
  for (const [cle, valeur] of [
    ['Numéro', d.numero || 'à donner'],
    ['Date', dateFr(d.date)],
    ['Valable jusqu’au', dateFr(d.echeance)],
  ] as const) {
    c.s.texte(pt(DROITE - 30, yd - CORPS), cle, { hauteur: PETIT, ancrage: 'droite' });
    c.s.texte(pt(DROITE, yd - CORPS), valeur, { hauteur: CORPS, gras: true, ancrage: 'droite' });
    yd -= CORPS * INTERLIGNE;
  }
  c.y = Math.min(y, yd) - 5;
  return logo;
}

function adresses(c: Composition, d: Devis): void {
  const l = (LARGEUR - 6) / 2;
  const bloc = (x: number, titre: string, lignes: readonly string[]): number => {
    c.s.texte(pt(x + 3, c.y - 3 - PETIT), titre, { hauteur: PETIT });
    let y = c.y - 3 - PETIT * INTERLIGNE - 0.6;
    lignes.forEach((t, i) => {
      y -= c.paragraphe(x + 3, y, l - 6, t, CORPS, i === 0);
    });
    return y - 2;
  };
  const chantier = d.chantier.length > 0 ? d.chantier : ['Identique à l’adresse du client'];
  const bas = Math.min(bloc(GAUCHE, 'CHANTIER', chantier), bloc(GAUCHE + l + 6, 'CLIENT', d.client.length > 0 ? d.client : ['à compléter']));
  c.s.rectangle(pt(GAUCHE, bas), pt(GAUCHE + l, c.y), 'cartouche');
  c.s.rectangle(pt(GAUCHE + l + 6, bas), pt(DROITE, c.y), 'cartouche');
  c.y = bas - 5;
}

/** L'objet, puis le descriptif à gauche et le bâtiment dessiné à droite. */
function presentation(c: Composition, d: Devis, volume: ((s: DrawScene, zone: Bbox) => void) | null): void {
  const lObjet = largeurTexte('Objet : ', TITRE, true);
  c.s.texte(pt(GAUCHE, c.y - TITRE), 'Objet :', { hauteur: TITRE, gras: true });
  c.y -= c.paragraphe(GAUCHE + lObjet, c.y, LARGEUR - lObjet, d.objet, TITRE, true) + 2.5;

  const l = volume ? 104 : LARGEUR;
  const haut = c.y;
  const intitules = Math.max(...d.descriptif.map(([cle]) => largeurTexte(cle, CORPS, true))) + 3;
  for (const [cle, texte] of d.descriptif) {
    c.s.texte(pt(GAUCHE, c.y - CORPS), cle, { hauteur: CORPS, gras: true });
    c.y -= c.paragraphe(GAUCHE + intitules, c.y, l - intitules, texte) + 0.9;
  }
  if (volume) {
    const bas = Math.min(c.y, haut - 40);
    volume(c.s, { min: pt(GAUCHE + l + 5, bas), max: pt(DROITE, haut) });
    c.y = bas;
  }
  c.y -= 5;
}

/* ------------------------------------------------------------------ */
/* Tableau des prix                                                    */
/* ------------------------------------------------------------------ */

/** Bords droits des colonnes chiffrées, de la droite vers la gauche. */
const COL = { montant: DROITE - 2, prix: DROITE - 30, unite: DROITE - 53, quantite: DROITE - 62 } as const;

/** Un dernier lot plus haut que cela se coupe : seule sa dernière ligne suit le total (mm). */
const LOT_ENTIER = 60;

/** `suivi` : hauteur de ce qui vient sous le tableau et ne se sépare pas de sa dernière ligne (mm). */
function tableauDesLots(c: Composition, d: Devis, titre: string, lots: readonly LotDuDevis[], suivi = 0): void {
  const finTexte = d.prixUnitaires ? COL.quantite - 20 : COL.montant - 28;
  const l = finTexte - GAUCHE - 2;
  const hLigne = (x: LigneDevis): number =>
    hauteurDe(x.designation, l) + x.details.reduce((s, t) => s + hauteurDe(t, l - 3, PETIT), 0) + 1.6;

  const tete = (): void => {
    const h = 5.6;
    c.s.remplissage([pt(GAUCHE, c.y), pt(DROITE, c.y), pt(DROITE, c.y - h), pt(GAUCHE, c.y - h)], [], 0.88);
    const y = c.y - h / 2;
    const cel = (x: number, t: string, ancrage: 'gauche' | 'droite'): void => {
      c.s.texte(pt(x, y), t, { hauteur: PETIT, gras: true, ancrage, ligneDeBase: 'milieu' });
    };
    cel(GAUCHE + 2, 'Désignation', 'gauche');
    if (d.prixUnitaires) {
      cel(COL.quantite, 'Quantité', 'droite');
      cel(COL.unite, 'Unité', 'droite');
      cel(COL.prix, 'Prix unitaire HT', 'droite');
    }
    cel(COL.montant, 'Montant HT', 'droite');
    c.y -= h + 1.4;
  };

  // Le titre ne reste jamais seul en bas de page, ni un lot sans sa première ligne.
  const premier = lots[0]?.lignes[0];
  c.reserver(18 + (premier ? hLigne(premier) : 0));
  c.titre(titre);
  tete();
  lots.forEach((lot, i) => {
    const suite = (h: number): void => {
      if (c.y - h >= BAS) return;
      c.page();
      tete();
    };
    // ⚠ Seul en haut d'une page, le total ne s'additionnait plus : son dernier lot l'accompagne.
    const dernier = i === lots.length - 1;
    const entier = lot.lignes.reduce((h, x) => h + hLigne(x), 0);
    suite(8 + (dernier && entier <= LOT_ENTIER ? entier + suivi : hLigne(lot.lignes[0] as LigneDevis)));
    c.s.texte(pt(GAUCHE + 2, c.y - CORPS), `${i + 1}. ${lot.titre}`, { hauteur: CORPS, gras: true });
    c.s.texte(pt(COL.montant, c.y - CORPS), argent(lot.montant), { hauteur: CORPS, gras: true, ancrage: 'droite' });
    c.y -= CORPS * INTERLIGNE + 0.8;
    for (const [k, x] of lot.lignes.entries()) {
      suite(hLigne(x) + (dernier && k === lot.lignes.length - 1 ? suivi : 0));
      const y0 = c.y;
      if (d.prixUnitaires) {
        const cel = (xx: number, t: string): void => {
          c.s.texte(pt(xx, y0 - CORPS), t, { hauteur: CORPS, ancrage: 'droite' });
        };
        cel(COL.quantite, nombre(x.quantite, x.decimales));
        cel(COL.unite, x.unite);
        cel(COL.prix, argent(x.prixUnitaire));
        if (lot.lignes.length > 1) cel(COL.montant, argent(x.montant));
      }
      let y = y0 - c.paragraphe(GAUCHE + 2, y0, l, x.designation);
      for (const t of x.details) y -= c.paragraphe(GAUCHE + 5, y, l - 3, t, PETIT);
      c.y = y - 1.6;
    }
    c.s.ligne(pt(GAUCHE, c.y), pt(DROITE, c.y), 'hachure');
    c.y -= 1.6;
  });
  c.y -= 2;
}

/** Ce qui s'écrit au-dessus du total : remise, hors taxe et TVA. */
function sousTotaux({ totaux: t }: Devis): [string, string][] {
  return [
    ...(t.remise
      ? ([
          ['Total HT avant remise', argent(t.lots)],
          [`Remise ${taux(t.remise.taux)}`, `- ${argent(t.remise.montant)}`],
        ] as [string, string][])
      : []),
    ...(t.tva === null ? [] : ([['Total HT', argent(t.netHt)], [`TVA ${taux(t.tva.taux)}`, argent(t.tva.montant)]] as [string, string][])),
  ];
}

const hauteurDesTotaux = (d: Devis): number => sousTotaux(d).length * CORPS * INTERLIGNE + 14;

function totaux(c: Composition, d: Devis): void {
  const t = d.totaux;
  const sansTva = t.tva === null;
  const pas = CORPS * INTERLIGNE;
  c.reserver(hauteurDesTotaux(d));
  for (const [cle, valeur] of sousTotaux(d)) {
    c.s.texte(pt(DROITE - 42, c.y - CORPS), cle, { hauteur: CORPS, ancrage: 'droite' });
    c.s.texte(pt(COL.montant, c.y - CORPS), valeur, { hauteur: CORPS, ancrage: 'droite' });
    c.y -= pas;
  }
  c.y -= 1;
  const h = 7.5;
  c.s.remplissage([pt(DROITE - 92, c.y), pt(DROITE, c.y), pt(DROITE, c.y - h), pt(DROITE - 92, c.y - h)], [], 0.88);
  const y = c.y - h / 2;
  c.s.texte(pt(DROITE - 42, y), sansTva ? 'Total HT à payer' : 'Total TTC', { hauteur: TITRE, gras: true, ancrage: 'droite', ligneDeBase: 'milieu' });
  c.s.texte(pt(COL.montant, y), argent(t.aPayer), { hauteur: TITRE, gras: true, ancrage: 'droite', ligneDeBase: 'milieu' });
  c.y -= h + 1.5;
  if (d.mentionTva) {
    c.s.texte(pt(DROITE, c.y - PETIT), d.mentionTva, { hauteur: PETIT, ancrage: 'droite' });
    c.y -= PETIT * INTERLIGNE;
  }
  c.y -= 4;
}

/* ------------------------------------------------------------------ */
/* Conditions et signatures                                            */
/* ------------------------------------------------------------------ */

function enumeration(c: Composition, titre: string, lignes: readonly string[]): void {
  if (lignes.length === 0) return;
  c.reserver(16);
  c.titre(titre);
  for (const t of lignes) {
    c.reserver(CORPS * INTERLIGNE);
    c.s.texte(pt(GAUCHE, c.y - CORPS), '•', { hauteur: CORPS });
    c.coulant(GAUCHE + 4, t);
  }
  c.y -= 4;
}

function conditions(c: Composition, d: Devis): void {
  const marge = 36;
  c.reserver(20);
  c.titre('Conditions');
  for (const [cle, texte] of d.conditions) {
    // Une condition courte ne se coupe pas entre deux pages ; une longue, si.
    c.reserver(Math.min(30, hauteurDe(texte, LARGEUR - marge)));
    c.s.texte(pt(GAUCHE, c.y - CORPS), cle, { hauteur: CORPS, gras: true });
    c.coulant(GAUCHE + marge, texte);
    c.y -= 0.8;
  }
  c.y -= 4;
}

function signatures(c: Composition, d: Devis): void {
  const h = 34;
  c.reserver(h + 2);
  const l = (LARGEUR - 6) / 2;
  const cadre = (x: number, titre: string, sousTitre: string): void => {
    c.s.rectangle(pt(x, c.y - h), pt(x + l, c.y), 'cartouche');
    c.s.texte(pt(x + 3, c.y - 3 - CORPS), titre, { hauteur: CORPS, gras: true });
    c.s.texte(pt(x + 3, c.y - 3 - CORPS * INTERLIGNE - PETIT), sousTitre, { hauteur: PETIT });
  };
  cadre(GAUCHE, `Pour ${d.entreprise.raisonSociale.trim() || 'l’entreprise'}`, 'Date, signature et cachet');
  cadre(GAUCHE + l + 6, 'Pour le client', 'Date, mention « Bon pour accord » et signature');
  c.y -= h + 4;
}

function piedDePage(s: DrawScene, d: Devis, page: number, total: number): void {
  s.ligne(pt(GAUCHE, 19), pt(DROITE, 19), 'hachure');
  const numero = `${d.intitule.charAt(0)}${d.intitule.slice(1).toLowerCase()}${d.numero ? ` ${d.numero}` : ''} - page ${page} sur ${total}`;
  const place = LARGEUR - largeurTexte(numero, PETIT) - 6;
  couperEnLignes(d.pied, place, 1.8).slice(0, 3).forEach((t, i) => s.texte(pt(GAUCHE, 14.8 - i * 3.3), t, { hauteur: 1.8 }));
  s.texte(pt(DROITE, 14.8), numero, { hauteur: PETIT, ancrage: 'droite' });
}
