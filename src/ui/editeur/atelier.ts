import { HORIZONTALE, VERTICALE, type Suivi } from '../../core/drawing/viseur2d';
import { pt, type Bbox, type DrawEntity, type Pt } from '../../core/drawing/scene';
import { transformer } from '../../core/drawing/geometrie2d';
import { traitsDe, type EntiteDessin } from '../../core/drawing/retouches';
import { texteDe } from '../../core/drawing/proprietes2d';
import { fenetreEntre, type Fenetre } from '../../render2d/cadre';
import { RIEN, separable, type EtatDuDessin, type Fantome } from '../../render2d/dessin';
import { GLISSE } from '../../render2d/gestes';
import type { RegardSurLaFeuille } from '../../render2d/regard';
import type { Geste } from '../dao/session';
import type { Glisse, SurSouris, Touches } from '../dao/souris';
import type { MainSurLaVue } from '../dao/useClavier';
import type { Apercu, Visee2d } from './commandes/index';
import { poigneesDesObjets, solidaires, type PoigneeDObjet } from './commandes/poignees';
import type { Planche } from './planche';
import type { Session } from './session';
import { viseeDe } from './viser';

/**
 * ATELIER — la main sur la planche.
 *
 * Il traduit des pixels en gestes de la session : ce que vise le pointeur selon ce que
 * la commande attend, une fenêtre, une poignée que l'on tire ; et il tient à jour ce que
 * la vue doit montrer par-dessus la feuille. ⚠ Il ne connaît ni React ni la page : un
 * essai le tient avec une feuille et des pixels, et refait les gestes d'une vraie main.
 */
export interface VueDAtelier {
  readonly regard: RegardSurLaFeuille;
  /** La vue bouge. */
  readonly occupee: boolean;
  /** Ce qui se dessine par-dessus la feuille a changé. */
  redessiner(): void;
}

export interface SurAtelier {
  /** Ce que vise le pointeur a changé : pour la barre d'état. */
  surVisee(v: Visee2d | null): void;
  /** Clic droit au repos. */
  surMenu(x: number, y: number): void;
  /** Forme du pointeur. */
  surCurseur(forme: string): void;
}

/** Portée d'une poignée (px). */
const PX_POIGNEE = 9;
/** Un trait tiré d'un seul geste : en deçà, la main a tremblé (px). */
const TIRE = 14;
/** Au-delà, des fantômes ne se suivraient plus à la main : on ne mène que leur boîte. */
const TRAITS_MENES = 5000;

/** Le pointeur est loin : une demande sans visée se montre quand même. */
const NULLE_PART: Omit<Visee2d, 'p' | 'brut'> = { nature: 'libre', suivi: null, sous: null, maj: false };

export class Atelier implements SurSouris, MainSurLaVue {
  /** Ce que la vue dessine par-dessus la feuille. */
  dessin: EtatDuDessin = RIEN;
  private readonly cesser: () => void;
  private planche: Planche;
  private poignees: readonly PoigneeDObjet[] = [];
  private prises: readonly PoigneeDObjet[] = [];
  private surPoignee: PoigneeDObjet | null = null;
  private fenetre: Fenetre | null = null;
  /** Dernière place du pointeur dans la vue ; `null` s'il en est sorti. */
  private ici: { readonly x: number; readonly y: number; readonly t: Touches } | null = null;
  private visee: Visee2d | null = null;
  /** Ce qui se tape à la ligne de commande : lu près du pointeur, là où l'on regarde. */
  private frappe = '';
  /** Direction tenue par Maj, ou par une flèche. */
  private verrou: { readonly suivi: Suivi; readonly fixe: boolean } | null = null;
  private image = 0;

  constructor(
    private readonly vue: VueDAtelier,
    private readonly session: Session,
    private readonly sur: SurAtelier,
    /** Reporte à la prochaine image ce qui suit le pointeur ; tout de suite, dans un essai. */
    private readonly plusTard: (f: () => void) => number = (f) => requestAnimationFrame(f),
  ) {
    this.planche = session.planche();
    this.cesser = session.ecouter(() => this.suivreLaSession());
    this.suivreLaSession();
  }

  /** La planche a changé sous la main : une retouche, une annulation, un autre plan. */
  suivreLaSession(): void {
    this.planche = this.session.planche();
    const { demande } = this.session.lire();
    if (!demande?.base) this.verrou = null;
    if (!demande) this.prises = [];
    this.poignees = demande ? [] : poigneesDesObjets(this.planche, this.session.selection());
    this.surPoignee = null;
    this.sur.surCurseur(demande?.attend === 'point' ? 'crosshair' : 'default');
    // La demande a changé sous un pointeur immobile : l'aperçu suit quand même.
    if (this.ici) this.pointer(this.ici.x, this.ici.y, this.ici.t);
    else this.redessiner();
  }

  /* ---------------- Ce que la vue montre ---------------- */

  private redessiner(): void {
    const { demande } = this.session.lire();
    const { planche, visee, ici } = this;
    const montre = demande?.attend === 'point' || demande?.attend === 'objet';
    let apercu: Apercu = {};
    if (demande?.apercu && (visee || demande.attend === 'valeur')) {
      try {
        const o = demande.base ?? pt(0, 0);
        apercu = demande.apercu(visee ?? { ...NULLE_PART, p: o, brut: o }, this.frappe);
      } catch {
        // Un aperçu impossible ici — deux points confondus — ne se montre pas ; la commande, elle, dira pourquoi.
      }
    }
    const traitsDesObjets = (cles: readonly string[]): DrawEntity[] => cles.flatMap((cle) => planche.objet(cle)?.traits ?? []);
    const enTraits = (l: readonly EntiteDessin[] | undefined): DrawEntity[] => (l ?? []).flatMap(traitsDe);
    // Un doigt ne survole pas : il touche.
    const aDesigner = !demande || demande.attend === 'selection' || demande.attend === 'objet';
    const base = demande?.attend === 'point' ? (demande.base ?? null) : null;
    const survole = aDesigner && !this.surPoignee && !this.fenetre && !ici?.t.doigt ? visee?.sous : null;
    this.dessin = {
      aRevoir: planche.objets.flatMap((x) => (x.aRevoir ? x.traits : [])),
      choisis: traitsDesObjets(this.session.selection()),
      survoles: [...(survole?.traits ?? []), ...traitsDesObjets(apercu.surligne ?? [])],
      fantome: this.fantomeDe(apercu, enTraits(apercu.traces)),
      retires: enTraits(apercu.retire),
      aides: apercu.aides ?? [],
      poignees: this.poignees,
      poigneeSurvolee: this.surPoignee,
      poigneesPrises: this.prises,
      fenetre: this.fenetre,
      visee: montre && ici && visee && !ici.t.doigt ? { v: visee, souris: ici, marque: demande.attend === 'point' } : null,
      frappe: demande && !demande.libre ? this.frappe : '',
      texte: apercu.texte ?? null,
      base,
      parcouru: base && visee ? planche.regle.longueur(base, visee.p, demande?.lieu) : 0,
    };
    this.vue.redessiner();
  }

  /** Ce qui serait tracé, et les objets menés ailleurs. */
  private fantomeDe({ mouvements = [], objets }: Apercu, traces: readonly DrawEntity[]): Fantome {
    if (mouvements.length === 0) return { traces, boites: [] };
    const { planche } = this;
    const l = (objets ?? this.session.selection()).flatMap((cle) => planche.objet(cle) ?? []);
    if (l.reduce((n, x) => n + x.traits.length, 0) * mouvements.length > TRAITS_MENES) return { traces, boites: mouvements.flatMap((m) => [coinsDe(l.map((x) => x.boite)).map(m.point)]) };
    return { traces: [...traces, ...mouvements.flatMap((m) => l.flatMap((x) => traitsDe(transformer(x.source, m))))], boites: [] };
  }

  /* ---------------- Viser ---------------- */

  private viser(x: number, y: number, t: Touches): Visee2d {
    const { regard } = this.vue;
    const { demande, ortho, accrochage } = this.session.lire();
    if (demande?.attend === 'point') {
      const suivi = this.visee?.suivi ?? null;
      if (!t.maj && !this.verrou?.fixe) this.verrou = null;
      else if (t.maj && !this.verrou && suivi) this.verrou = { suivi, fixe: false };
    }
    return viseeDe(this.planche, demande, { p: regard.auPapier(x, y), k: regard.k, doigt: t.doigt, maj: t.maj, verrou: this.verrou?.suivi ?? null }, { ortho, accrochage });
  }

  private pointer(x: number, y: number, t: Touches): void {
    this.ici = { x, y, t };
    const { demande } = this.session.lire();
    // Avec Maj, on retire de la sélection : une poignée sous la main n'y change rien.
    this.surPoignee = demande || this.fenetre || t.maj ? null : this.poigneeSous(x, y, t.doigt);
    const v = this.viser(x, y, t);
    this.visee = v;
    this.session.viser(v);
    this.sur.surVisee(v);
    if (demande?.attend !== 'point') this.sur.surCurseur(this.surPoignee ? 'move' : v.sous && demande?.attend !== 'fenetre' ? 'pointer' : 'default');
    this.redessiner();
  }

  private poigneeSous(x: number, y: number, doigt: boolean): PoigneeDObjet | null {
    let [mieux, dMin]: [PoigneeDObjet | null, number] = [null, PX_POIGNEE * (doigt ? 1.8 : 1)];
    const { regard } = this.vue;
    for (const q of this.poignees) {
      if (!separable(q, regard.k)) continue;
      const e = regard.aLEcran(q.p);
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < dMin) [mieux, dMin] = [q, d];
    }
    return mieux;
  }

  /** Direction tenue tant qu'on ne la lâche pas : une flèche du clavier la pose et la retire. */
  tenir(axe: 'x' | 'y' | 'z'): boolean {
    const { demande } = this.session.lire();
    if (demande?.attend !== 'point' || !demande.base) return false;
    const suivi = axe === 'x' ? HORIZONTALE : VERTICALE;
    this.verrou = this.verrou?.suivi !== suivi ? { suivi, fixe: true } : null;
    this.raviser();
    return true;
  }

  /** Une valeur, ou un texte, s'écrit à la ligne de commande. */
  ecrire(texte: string): void {
    if (texte === this.frappe) return;
    this.frappe = texte;
    if (this.session.lire().demande) this.redessiner();
  }

  /** Une touche, un réglage ou la vue a changé : le pointeur, lui, n'a pas bougé. */
  raviser(t: Partial<Touches> = {}): void {
    if (this.ici) this.pointer(this.ici.x, this.ici.y, { ...this.ici.t, ...t });
  }

  /* ---------------- Gestes de la souris ---------------- */

  occupe(): boolean {
    return this.vue.occupee;
  }

  survol(x: number, y: number, t: Touches): void {
    this.ici = { x, y, t };
    // ⚠ Une souris rapide rapporte mille positions par seconde : on n'en vise qu'une par image.
    if (this.image === 0)
      this.image = this.plusTard(() => {
        this.image = 0;
        this.raviser();
      });
  }

  sortie(): void {
    this.ici = null;
    this.visee = null;
    this.surPoignee = null;
    this.session.viser(null);
    this.sur.surVisee(null);
    this.redessiner();
  }

  clic(x: number, y: number, t: Touches): void {
    this.pointer(x, y, t);
    if (this.surPoignee) return this.attraper(this.surPoignee);
    if (this.visee) this.session.cliquer(this.visee, gesteDe(t));
  }

  private attraper(prise: PoigneeDObjet): void {
    const l = solidaires(prise, this.poignees);
    this.session.attraper(l);
    this.prises = l;
    this.redessiner();
  }

  /** Un texte se corrige d'un double-clic, là où il est. */
  doubleClic(x: number, y: number): boolean {
    if (this.session.lire().demande) return false;
    const { sous } = this.viser(x, y, SANS_TOUCHE);
    if (!sous || texteDe(sous.source) === null) return false;
    this.session.choisir([sous.cle]);
    this.session.lancer('editer');
    return true;
  }

  /** Dans une commande, le clic droit vaut Entrée ; au repos, il ouvre le menu, sur l'objet montré. */
  clicDroit(x: number, y: number): void {
    if (this.session.lire().demande) return this.session.taper('');
    const { sous } = this.viser(x, y, SANS_TOUCHE);
    if (sous && !this.session.selection().includes(sous.cle)) this.session.choisir([sous.cle]);
    this.sur.surMenu(x, y);
  }

  toutCadrer(): void {
    this.vue.regard.cadrer(null);
  }

  prend(x: number, y: number, t: Touches): Glisse | null {
    const { demande } = this.session.lire();
    if (!demande) {
      this.pointer(x, y, t);
      const prise = this.surPoignee;
      if (!prise) return this.tirerUneFenetre(x, y, t);
      this.attraper(prise);
      return this.suivreDUnTrait(x, y, 2 * GLISSE);
    }
    switch (demande.attend) {
      case 'selection':
      case 'fenetre':
        return this.tirerUneFenetre(x, y, t);
      case 'point':
        // Appuyer, tirer, lâcher : le trait va de l'un à l'autre, comme au crayon.
        if (demande.base) return this.suivreDUnTrait(x, y, 0);
        this.clic(x, y, t);
        return this.suivreDUnTrait(x, y, TIRE);
      case 'objet':
        return this.suivreDUnTrait(x, y, 0);
      case 'valeur':
        return null;
    }
  }

  /** Suit la main, et pose où elle lâche — si elle est allée assez loin pour l'avoir voulu. */
  private suivreDUnTrait(x: number, y: number, seuil: number): Glisse {
    return {
      suivre: (X, Y, t) => this.survol(X, Y, t),
      lacher: (X, Y, t) => {
        const attend = this.session.lire().demande?.attend;
        if ((attend === 'point' || attend === 'objet') && Math.hypot(X - x, Y - y) >= seuil) this.clic(X, Y, t);
      },
      abandonner: () => this.session.echapper(),
    };
  }

  private tirerUneFenetre(x: number, y: number, depart: Touches): Glisse {
    const tirer = (X: number, Y: number): Fenetre => (this.fenetre = fenetreEntre({ x, y }, { x: X, y: Y }));
    return {
      suivre: (X, Y, t) => {
        tirer(X, Y);
        this.survol(X, Y, t);
      },
      lacher: (X, Y, t) => {
        const f = tirer(X, Y);
        this.fenetre = null;
        this.ici = { x: X, y: Y, t };
        this.session.fenetre(this.surLePapier(f), f.capture, gesteDe({ ...t, maj: t.maj || depart.maj }));
        this.raviser();
      },
      abandonner: () => {
        this.fenetre = null;
        this.redessiner();
      },
    };
  }

  private surLePapier(f: Fenetre): Bbox {
    const [bas, haut] = [this.vue.regard.auPapier(f.x0, f.y1), this.vue.regard.auPapier(f.x1, f.y0)];
    return { min: bas, max: haut };
  }

  dispose(): void {
    this.cesser();
  }
}

const SANS_TOUCHE: Touches = { maj: false, ctrl: false, doigt: false };

/** Un clic ajoute, Maj retire, Ctrl et le doigt basculent. */
const gesteDe = (t: Touches): Geste => (t.maj ? 'retirer' : t.ctrl || t.doigt ? 'basculer' : 'ajouter');

/** Les quatre coins de ce qui contient ces boîtes. */
function coinsDe(l: readonly Bbox[]): Pt[] {
  const [x0, y0, x1, y1] = [Math.min(...l.map((b) => b.min.x)), Math.min(...l.map((b) => b.min.y)), Math.max(...l.map((b) => b.max.x)), Math.max(...l.map((b) => b.max.y))];
  return [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)];
}
