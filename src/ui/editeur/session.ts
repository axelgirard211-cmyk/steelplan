import { estAnnotation } from '../../core/drawing/annotations';
import { agrandir, aRefaire, enParagraphes, type Copie } from '../../core/drawing/autreEchelle';
import { contenuDans, emprise } from '../../core/drawing/geometrie2d';
import { fenetreDe } from '../../core/drawing/layout';
import { poigneesDe } from '../../core/drawing/operations2d';
import { aJour, type FeuilleAjoutee } from '../../core/drawing/planchesAjoutees';
import { poser, type Lot } from '../../core/drawing/poser';
import { cleDeRef, reecrire, rendre as rendreALaPlanche, retouchesVides, traitsDe, valider, type EntiteDessin, type RetouchesDePlanche } from '../../core/drawing/retouches';
import { DrawScene, pt, type Bbox, type Layer, type Pt } from '../../core/drawing/scene';
import { texteDe } from '../../core/drawing/proprietes2d';
import type { Sheet } from '../../core/drawing/sheet';
import { elaguer } from '../../core/drawing/vues2d';
import { seRelit } from '../../core/io/lireRetouches';
import type { Cadrage } from '../../render2d/vue';
import { AU_DEPART, SessionDeDessin, type EtatDeDessin, type Geste } from '../dao/session';
import { REPERTOIRE, type Changement, type Commande2d, type Demande, type Ecrit, type Maniere, type Papiers, type Poste, type Reglages, type Reponse, type Visee2d } from './commandes/index';
import { lieuDe } from './commandes/demandes';
import { tirer, type PoigneeDObjet } from './commandes/poignees';
import { clesDe, Planche, type Objet } from './planche';

/**
 * SESSION SUR UNE PLANCHE — une session de dessin (`dao/session.ts`) sur la planche
 * ouverte : ses objets, ce que vise le pointeur, et les retouches que l'on y écrit.
 * Les commandes la reçoivent pour `Poste`.
 */

/** Où sont gardées les retouches des planches. */
export interface Depot {
  retouches(planche: string): RetouchesDePlanche | undefined;
  ecrire(sheet: Sheet, libelle: string, r: RetouchesDePlanche): void;
  /** Rend le libellé de ce qui vient d'être défait, ou refait. */
  annuler(): string | null;
  retablir(): string | null;
}

/** Ce que la vue sait faire pour une commande. */
export interface VueDeSession {
  /** Cadre ce rectangle de la feuille, seul ou avec ce qui l'entoure ; ou la feuille. */
  cadrer(b: Bbox | null, cadrage?: Cadrage): void;
}

export interface EtatDeSession extends EtatDeDessin<Demande> {
  readonly reglages: Reglages;
  /** Calques que l'on ne montre pas, le temps de travailler : ils s'impriment. */
  readonly masques: ReadonlySet<Layer>;
}

const REGLAGES: Reglages = {
  calque: 'contour',
  hauteurTexte: 2.5,
  angleTexte: 0,
  rayon: 10,
  pan: [10, 10],
  decalage: 20,
  hachure: { pas: 2, angle: 45 },
  cotes: 6,
};

const AUCUN: ReadonlySet<Layer> = new Set();
/** Avant que l'on ouvre une planche. */
const FEUILLE_VIERGE: Sheet = { id: '', kind: 'detail', titre: '', format: 'A3', echelle: 1, scene: new DrawScene() };

const memes = (a: EntiteDessin, b: EntiteDessin): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export class Session extends SessionDeDessin<Demande, Reponse, EtatDeSession, Commande2d> implements Poste {
  private feuille: Sheet = FEUILLE_VIERGE;
  private sous: Planche | null = null;
  private papiers: Papiers | null = null;
  private pointeur: Visee2d | null = null;
  private cotee: string | null = null;

  constructor(
    private readonly depot: Depot,
    private readonly ecran: VueDeSession,
    reglages: Partial<Reglages> = {},
  ) {
    super({ ...AU_DEPART, reglages: { ...REGLAGES, ...reglages }, masques: AUCUN }, REPERTOIRE);
  }

  protected ouvrirLaCommande(c: Commande2d): Generator<Demande, void, Reponse> {
    return c.faire(this);
  }

  protected temoin(): Planche {
    return this.planche();
  }

  protected existants(cles: readonly string[]): readonly string[] {
    const planche = this.planche();
    return cles.filter((cle) => planche.objet(cle));
  }

  protected defaire(): string | null {
    return this.depot.annuler();
  }

  protected refaire(): string | null {
    return this.depot.retablir();
  }

  /**
   * Ouvre une planche ; ou la même, que le modèle vient de redessiner. ⚠ Ce que Ctrl+C
   * a retenu passe de l'une à l'autre : c'est ainsi que l'on copie un détail.
   */
  ouvrir(sheet: Sheet): void {
    if (sheet === this.feuille) return;
    const autre = sheet.id !== this.feuille.id;
    this.dUnBloc(() => {
      if (autre) this.oublier();
      this.feuille = sheet;
      if (autre) this.cotee = null;
      this.changer(autre ? { masques: AUCUN } : {});
    });
  }

  /* ---------------- Poste ---------------- */

  planche(): Planche {
    const [retouches, { masques }] = [this.depot.retouches(this.feuille.id), this.lire()];
    if (this.sous?.sheet !== this.feuille || this.sous.retouches !== retouches || this.sous.masques !== masques) this.sous = new Planche(this.feuille, retouches, masques);
    return this.sous;
  }

  readonly vue: Poste['vue'] = {
    cadrer: (quoi, cadrage = 'large') => {
      if (quoi === null || 'min' in quoi) return this.ecran.cadrer(quoi);
      const traits = quoi.flatMap((cle) => this.planche().objet(cle)?.traits ?? []);
      if (traits.length > 0) this.ecran.cadrer(emprise(traits), cadrage);
    },
  };

  ecrire(libelle: string, changements: readonly Changement[], nouvelles: readonly EntiteDessin[] = [], { copies = [], ...maniere }: Maniere = {}): Ecrit | null {
    const planche = this.planche();
    const vrais = changements.flatMap(({ cle, par }) => {
      const el = planche.element(cle);
      const [seul] = par;
      return el && !(par.length === 1 && seul && memes(seul, el.source)) ? [{ el, par }] : [];
    });
    const neufs = [...nouvelles, ...copies.flatMap((c) => c.copies)];
    if (vrais.length + neufs.length === 0) return null;
    if (![...vrais.flatMap((x) => x.par), ...neufs].every(seRelit)) {
      this.dire(`⚠ ${libelle} : refusé. Un texte ou un rayon y deviendrait trop grand, ou trop petit, pour être gardé.`);
      return null;
    }
    const { retouches, suite, neuves } = reecrire(this.retouches(), vrais, neufs);
    const sources = vrais.flatMap(({ el }) => (suite.get(cleDeRef(el.ref)) ?? []).map((cle) => [cle, el.source] as const));
    const ecrits = new Map([...sources, ...neuves.map((cle) => [cle, null] as const)].map(([cle, de]) => [cle.slice(2), de] as const));
    const ids = neuves.slice(nouvelles.length).map((cle) => cle.slice(2));
    const lots = copies.map(({ modeles, copies: l, ...lot }): Lot => ({ ...lot, modeles: new Map(ids.splice(0, l.length).map((id, i) => [id, modeles[i] as EntiteDessin])) }));
    this.enregistrer(libelle, poser(planche.regle, this.feuille, retouches, ecrits, clesDe(this.feuille), { ...maniere, copies: lots }));
    this.renommer(suite);
    const cote = neuves.filter((_, i) => neufs[i]?.kind === 'cote').at(-1);
    this.cotee = cote ?? suite.get(this.cotee ?? '')?.[0] ?? this.cotee;
    return { neuves, suite };
  }

  private retouches(): RetouchesDePlanche {
    return this.planche().retouches ?? retouchesVides(this.feuille.id);
  }

  private enregistrer(libelle: string, r: RetouchesDePlanche): void {
    // ⚠ Restée blanche, une planche ajoutée ne montrait encore aucun modèle : c'est celui d'aujourd'hui que l'on y dessine.
    this.depot.ecrire(this.feuille, libelle, elaguer(this.retouches().ajouts.length === 0 ? aJour(this.feuille, r) : r));
    this.dire(`✓ ${libelle}`);
  }

  /**
   * Retitre une planche ajoutée, change sa feuille, ou ceux qui la reçoivent. ⚠ À une autre échelle,
   * ce que la main y a tracé garde sa taille en vrai (`autreEchelle.ts`).
   */
  changerLaFeuille(titre: string, feuille: FeuilleAjoutee): void {
    const r = this.retouches();
    // Sans échelle, avant ou après, rien n'a de taille en vrai à garder.
    const [avant, apres] = [r.feuille?.echelle ?? 0, feuille.echelle];
    const change = avant > 0 && apres > 0 && avant !== apres;
    const planche = new Planche(this.feuille, r);
    const objets = aRefaire(enParagraphes(planche.objets.flatMap((el) => (change && planche.trace(el.cle) ? [{ el, boite: el.boite, ...copieDe(planche, el) }] : []))), avant);
    if (objets.length === 0) return this.enregistrer('Régler la planche', { ...r, titre, feuille });
    const fenetre = fenetreDe(feuille.format);
    const tels = objets.map((x) => ({ ...x, entite: x.el.source }));
    const changes = agrandir(tels, avant / apres, fenetre).flatMap((l, i) =>
      planche.avecLeurFond([(objets[i] as (typeof objets)[number]).el.cle]).map((el, j) => ({ el, par: [l[j] as EntiteDessin] })),
    );
    if (!changes.every((c) => c.par.every(seRelit))) return this.dire('⚠ Changer d’échelle : refusé. Un cercle y deviendrait trop petit, ou trop grand, pour être gardé.');
    const ecrits = new Map(changes.map(({ el }) => [el.cle.slice(2), el.source]));
    const { retouches } = reecrire({ ...r, titre, feuille }, changes);
    this.enregistrer('Changer l’échelle de la planche', poser(planche.regle, { ...this.feuille, echelle: feuille.echelle }, retouches, ecrits, clesDe(this.feuille), { papier: avant / apres }));
    const tient = (l: readonly EntiteDessin[]): boolean => contenuDans(l.flatMap(traitsDe), fenetre);
    if (tient(objets.map((x) => x.entite)) && !tient(changes.flatMap((c) => c.par))) this.dire('⚠ À cette échelle, le dessin dépasse de la feuille : prenez un format plus grand, ou une autre échelle.');
  }

  rendre(cles: readonly string[]): number {
    const ids = new Set(this.planche().avecLeurFond(cles).flatMap(({ ref }) => (ref.type === 'ajout' ? [ref.id] : [])));
    return this.remettre(this.retouches().ajouts.flatMap((a) => (ids.has(a.id) && a.origine !== '' ? [a.origine] : [])));
  }

  /** Remet d'origine ces entités de la planche, changées ou effacées ; combien l'ont été. */
  remettre(origines: readonly string[]): number {
    const l = [...new Set(origines)];
    if (l.length === 0) return 0;
    this.dUnBloc(() => {
      this.enregistrer(`Remettre d’origine ${l.length === 1 ? '1 objet' : `${l.length} objets`}`, rendreALaPlanche(this.retouches(), l));
      this.choisir(this.existants(l.map((cle) => `g:${cle}`)));
    });
    return l.length;
  }

  /** Les retouches que le modèle a laissées sans support sont bonnes : elles deviennent des objets comme les autres. */
  verifier(): void {
    this.enregistrer('Retouches vérifiées', valider(this.retouches(), this.feuille));
  }

  /** Défait tout ce que la main a fait sur cette planche. Ajoutée par elle, la feuille reste, blanche. */
  repartirDeZero(): void {
    const r = this.retouches();
    this.dUnBloc(() => {
      this.interrompre();
      this.enregistrer(r.feuille ? 'Vider la planche' : 'Revenir à la planche générée', { ...r, ajouts: [], masques: [] });
    });
  }

  visee(): Visee2d | null {
    return this.pointeur;
  }

  reglages(): Reglages {
    return this.lire().reglages;
  }

  regler(x: Partial<Reglages>): void {
    this.changer({ reglages: { ...this.lire().reglages, ...x } });
  }

  pressePapiers(): Papiers | null {
    return this.papiers;
  }

  derniereCote(): string | null {
    return this.cotee;
  }

  /** Montre ces calques, ou les cache. */
  masquer(masques: ReadonlySet<Layer>): void {
    this.changer({ masques });
  }

  /** Les repères de ces pièces, venues de la 3D : on les choisit, et l'on s'en approche. */
  trouver(reperes: readonly string[]): void {
    const l = this.planche().objets.filter((x) => reperes.includes(texteDe(x.source) ?? ''));
    // ⚠ La nomenclature porte aussi le repère : ceux du dessin d'abord, sinon la vue s'éloignerait de la pièce.
    // Et le plan d'une seule pièce ne le porte qu'en tête : la montrer, c'est montrer la planche.
    const dessines = l.filter((x) => x.source.layer === 'reperage');
    const cles = (dessines.length > 0 ? dessines : l).map((x) => x.cle);
    const noms = reperes.join(', ');
    if (cles.length === 0) return this.dire(`${noms} : aucun repère sur cette planche.`);
    this.dUnBloc(() => {
      this.choisir(cles);
      this.vue.cadrer(dessines.length > 0 ? cles : null);
      this.dire(`${noms} : ${cles.length === 1 ? '1 repère choisi' : `${cles.length} repères choisis`} sur cette planche.`);
    });
  }

  /** Ce que le modèle, en changeant, a laissé sans support : on le choisit, et l'on s'en approche. */
  revoir(): void {
    const planche = this.planche();
    if (planche.depassee) {
      this.vue.cadrer(null);
      return this.dire('À vérifier : le modèle a changé depuis que cette planche a été dessinée, et ce qu’elle porte ne le suit pas.');
    }
    const l = planche.objets.flatMap((x) => (x.aRevoir ? [x.cle] : []));
    if (l.length === 0) return;
    this.dUnBloc(() => {
      this.choisir(l);
      this.vue.cadrer(l);
      this.dire(`${l.length === 1 ? '1 retouche à revoir' : `${l.length} retouches à revoir`} : le modèle a changé dessous.`);
    });
  }

  /* ---------------- Les gestes ---------------- */

  /** Où vise le pointeur. Rien ne se redessine pour autant : la vue le lit quand elle en a besoin. */
  viser(v: Visee2d | null): void {
    this.pointeur = v;
  }

  /** Un clic. `v.sous` manque dans le vide. */
  cliquer(v: Visee2d, geste: Geste): void {
    const d = this.lire().demande;
    this.pointeur = v;
    if (d && d.attend !== 'selection') return d.attend === 'valeur' ? undefined : this.repondre({ type: 'point', visee: v });
    if (v.sous) this.prendre([v.sous.cle], geste);
    else if (!d && geste !== 'retirer') this.choisir([]);
  }

  /** Une fenêtre tirée. Elle prend ce qu'elle contient ; ou, si elle capture, ce qu'elle touche. */
  fenetre(f: Bbox, capture: boolean, geste: Geste): void {
    const d = this.lire().demande;
    // Une commande qui tire des sommets veut savoir tout ce que la fenêtre touche, d'où qu'on la tire.
    if (d?.attend === 'fenetre') return this.repondre({ type: 'fenetre', f, objets: this.planche().dansLaFenetre(f, true) });
    if (!d || d.attend === 'selection') this.prendre(this.planche().dansLaFenetre(f, capture), geste);
  }

  /** Attrape des poignées ; elles se posent au clic suivant. */
  attraper(l: readonly PoigneeDObjet[]): void {
    this.interrompre();
    this.suivre('Poignée', () => tirer(this, l));
  }

  override vider(): void {
    this.dUnBloc(() => {
      super.vider();
      this.papiers = this.pointeur = this.cotee = null;
      this.changer({ masques: AUCUN });
    });
  }

  copierAuPressePapiers(): void {
    const planche = this.planche();
    const { regle } = planche;
    const choisies = new Set(this.selection());
    const choisis = planche.objets.filter((x) => choisies.has(x.cle));
    if (choisis.length === 0) return this.dire('Copier : choisissez d’abord des objets.');
    // Tout choisir prend aussi le cadre et le cartouche : l'autre planche a déjà les siens.
    const dessin = choisis.filter((x) => planche.trace(x.cle) || (x.source.layer !== 'cadre' && x.source.layer !== 'cartouche'));
    const l = dessin.length > 0 ? dessin : choisis;
    const { echelle, sansEchelle } = regle.annonce(lieuDe(this, l.map((x) => x.cle)));
    const base = coinBas(l.map((x) => x.source), emprise(l.flatMap((x) => x.traits)));
    // ⚠ La platine au 1:10, le tableau copiés avec une élévation au 1:20 : posés ailleurs, eux gardent leur taille.
    const aPart = (x: Objet): boolean => Math.abs(regle.de(x.source) - echelle) > 1e-9 * echelle;
    this.papiers = {
      modeles: planche.avecLeurFond(l.map((x) => x.cle)).map((x) => x.source),
      regle,
      copies: enParagraphes(l.map((x) => copieDe(planche, x))).map((c, i) => (aPart(l[i] as Objet) ? { ...c, pivot: base } : c)),
      base,
      echelle: sansEchelle ? null : echelle,
      de: planche.sheet,
    };
    this.dire(`${l.length} objet${l.length > 1 ? 's' : ''} copié${l.length > 1 ? 's' : ''}${l.length < choisis.length ? ', sans le cadre ni le cartouche' : ''}. Ctrl+V pour ${l.length > 1 ? 'les' : 'le'} poser, sur cette planche ou sur une autre.`);
  }
}

/** Cet objet tel qu'il se copie, avec son échelle et son fond. */
const copieDe = (planche: Planche, { cle, source }: Objet): Copie => ({
  entite: estAnnotation(source) ? source : { ...source, echelle: planche.regle.de(source) },
  fond: planche.fondDe(cle)?.source ?? null,
});

/** Le point de ces objets le plus proche de leur coin bas gauche : par là qu'on les tient quand on les colle. */
function coinBas(l: readonly EntiteDessin[], { min }: Bbox): Pt {
  const points = l.flatMap((e) => poigneesDe(e).map((q) => q.p));
  const loin = (p: Pt): number => Math.hypot(p.x - min.x, p.y - min.y);
  return points.reduce((a, b) => (loin(b) < loin(a) ? b : a), points[0] ?? pt(min.x, min.y));
}
