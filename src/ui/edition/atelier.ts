import type * as THREE from 'three';
import type { StructuralModel } from '../../core/build/types';
import type { BoltPlacement } from '../../core/build/bolts';
import { boulonsDe, estUnBoulon } from '../../core/edition3d/ensemble';
import { lexique } from '../../core/edition3d/lexique';
import { planDuBatiment, planPar, planQuiFaitFace, type PlanDeTravail } from '../../core/edition3d/plan';
import { AXES_DU_BATIMENT, viseeLibre, type PieceVisee, type Suivi, type Visee } from '../../core/edition3d/visee';
import { dot, scale, v3, type Vec3 } from '../../core/math/vec3';
import type { Traceur } from '../../render3d/calque';
import type { Champ } from '../../render3d/champ';
import { enVec3, enVecteur, pieceSous, reperesDe, type Repere } from '../../render3d/edition/accrochage';
import { boulonSous, boulonsVisibles } from '../../render3d/edition/boulons';
import { Dessin, RIEN } from '../../render3d/edition/dessin';
import { fenetreEntre, type Fenetre } from '../../render2d/cadre';
import { aboutsDansLaFenetre, dansLaFenetre, piecesDansLaFenetre } from '../../render3d/edition/fenetre';
import { viserUnPoint, type Quete } from '../../render3d/edition/viseur';
import type { Files } from '../../render3d/files';
import { GLISSE } from '../../render2d/gestes';
import type { Glisse, SurSouris, Touches } from '../dao/souris';
import { poigneesDe, solidaires, type Poignee } from './commandes/poignees';
import { nommer } from './nommer';
import type { Geste, Session } from './session';

/**
 * ATELIER — la main sur le modèle.
 *
 * Il traduit des pixels en gestes de la session : ce que vise le pointeur selon ce
 * que la commande attend, une fenêtre, une poignée que l'on tire ; et il dit à la vue
 * ce qu'il faut montrer. ⚠ Il ne connaît ni React ni la carte graphique : un essai le
 * tient avec un champ et des pixels, et refait les gestes d'une vraie main.
 */
export interface SceneDAtelier {
  readonly champ: Champ;
  readonly occupee: boolean;
  choisir(ids: readonly string[]): void;
  survoler(ids: readonly string[]): void;
  demanderCalque(): void;
  ajouterTraceur(t: Traceur): () => void;
  approcherDe(x: number, y: number): boolean;
  recadrer(): void;
}

export interface SurAtelier {
  /** Ce que vise le pointeur a changé : pour la barre d'état. */
  surVisee(v: Visee | null, sous: string | null): void;
  /** Clic droit au repos. */
  surMenu(x: number, y: number): void;
  /** Forme du pointeur. */
  surCurseur(forme: string): void;
}

/** Au-delà, les poignées cachent les pièces. */
const PIECES_A_POIGNEES = 30;
/** Portée d'une poignée (px). */
const PX_POIGNEE = 9;
/** Un trait tiré d'un seul geste : en deçà, la main a tremblé (px). */
const TIRE = 14;

export class Atelier implements SurSouris {
  private readonly dessin: Dessin;
  private readonly retirerDessin: () => void;
  private readonly cesser: () => void;
  private m: StructuralModel;
  private reperes: readonly Repere[] = [];
  private poignees: readonly Poignee[] = [];
  private prises: readonly Poignee[] = [];
  private surPoignee: Poignee | null = null;
  private fenetre: Fenetre | null = null;
  /** Dernière place du pointeur dans la vue ; `null` s'il en est sorti. */
  private ici: { readonly x: number; readonly y: number; readonly t: Touches } | null = null;
  private vise: { readonly v: Visee; readonly sous: string | null } | null = null;
  private boulonsSurvoles: readonly BoltPlacement[] = [];
  /** Ce qui se tape à la ligne de commande : lu près du pointeur, là où l'on regarde. */
  private frappe = '';
  /** Points que la palette montre du doigt : le bout, le trou dont on y lit la cote. */
  private signales: readonly Vec3[] = [];
  /** Direction tenue par Maj, ou par une flèche. */
  private verrou: { readonly suivi: Suivi; readonly fixe: boolean } | null = null;
  private image = 0;
  private derniereSelection: readonly string[] | null = null;

  constructor(
    private readonly scene: SceneDAtelier,
    private readonly session: Session,
    private readonly sur: SurAtelier,
    /** Reporte à la prochaine image ce qui suit le pointeur ; tout de suite, dans un essai. */
    private readonly plusTard: (f: () => void) => number = (f) => requestAnimationFrame(f),
  ) {
    this.m = session.modele();
    this.dessin = new Dessin(scene.champ, (id) => boulonsDe(this.m).get(id));
    this.retirerDessin = scene.ajouterTraceur(this.dessin);
    this.cesser = session.ecouter(() => this.suivreLaSession());
  }

  /** La vue montre ce modèle : ses points d'accrochage changent avec lui. */
  poser(m: StructuralModel, files: Files): void {
    this.m = m;
    this.reperes = reperesDe(m, files);
    this.derniereSelection = null;
    this.suivreLaSession();
  }

  /* ---------------- Ce que la session a changé ---------------- */

  private suivreLaSession(): void {
    const choix = this.session.selection();
    const { demande } = this.session.lire();
    if (choix !== this.derniereSelection) {
      this.derniereSelection = choix;
      this.scene.choisir(choix);
    }
    if (!demande?.base) this.verrou = null;
    if (!demande) this.prises = [];
    this.poignees = demande || choix.length > PIECES_A_POIGNEES ? [] : poigneesDe(this.session.projet(), this.m, choix);
    this.surPoignee = null;
    this.sur.surCurseur(demande?.attend === 'point' ? 'crosshair' : 'default');
    // La demande a changé sous un pointeur immobile : l'aperçu suit quand même.
    if (this.ici) this.pointer(this.ici.x, this.ici.y, this.ici.t);
    else this.redessiner();
  }

  private redessiner(): void {
    const { demande, selection } = this.session.lire();
    const { vise } = this;
    const boulons = boulonsDe(this.m);
    const v = vise?.v ?? null;
    const montre = demande?.attend === 'point' || demande?.attend === 'piece';
    let apercu = null;
    if (demande?.apercu && (v || demande.attend === 'valeur' || demande.attend === 'abouts')) {
      try {
        apercu = demande.apercu(v ?? viseeLibre(demande.base ?? v3(0, 0, 0)));
      } catch {
        // Un aperçu impossible ici — deux points confondus — ne se montre pas ; la commande, elle, dira pourquoi.
      }
    }
    this.scene.survoler([...(apercu?.surligne ?? []), ...this.aSurvoler()]);
    this.dessin.etat = {
      ...RIEN,
      selection,
      boulons: { choisis: selection.flatMap((id) => boulons.get(id) ?? []), survoles: this.boulonsSurvoles },
      poignees: this.poignees,
      poigneeSurvolee: this.surPoignee,
      poigneesPrises: this.prises,
      fenetre: this.fenetre,
      visee: montre && this.ici && vise && !this.ici.t.doigt ? { v: vise.v, souris: this.ici, nomSous: vise.sous } : null,
      frappe: demande ? this.frappe : '',
      base: demande?.attend === 'point' ? (demande.base ?? null) : null,
      apercu: apercu ?? (this.signales.length > 0 ? { points: this.signales } : null),
    };
    this.scene.demanderCalque();
  }

  private aSurvoler(): readonly string[] {
    const s = this.vise?.v.sous;
    const attend = this.session.lire().demande?.attend;
    if (!s || this.surPoignee || this.fenetre || attend === 'point' || attend === 'valeur' || estUnBoulon(s.id)) return [];
    return [s.id, ...(s.avec ?? [])];
  }

  /* ---------------- Viser ---------------- */

  /** Ce que désigne un pixel, selon ce que la commande attend. */
  private viser(x: number, y: number, t: Touches): Visee {
    const { demande: d, ortho, accrochage } = this.session.lire();
    const { champ } = this.scene;
    if (d?.attend === 'point') {
      const suivi = this.vise?.v.suivi ?? null;
      if (!t.maj && !this.verrou?.fixe) this.verrou = null;
      else if (t.maj && !this.verrou && suivi) this.verrou = { suivi, fixe: false };
      const q: Quete = {
        base: d.base ?? null,
        axes: d.axes ?? [],
        impose: d.plan ?? null,
        plan: this.session.planDuPointeur(),
        planChoisi: this.session.planFixe() !== null,
        accrochage,
        ortho: ortho || (t.maj && !this.verrou),
        verrou: this.verrou?.suivi ?? null,
      };
      return viserUnPoint(champ, this.m, this.reperes, x, y, q);
    }
    // Une pièce, et l'endroit où on la montre ; un boulon ou un cordon, quand on choisit.
    const aChoisir = !d || d.attend === 'selection';
    const touche = champ.viser(x, y, !aChoisir);
    const boulon = aChoisir ? boulonSous(champ, this.m, x, y) : null;
    const sous: PieceVisee | null = boulon && (!touche || boulon.t < touche.t) ? boulon.sous : touche && pieceSous(champ, touche);
    if (sous) return { p: sous.point, nature: 'face', sous, suivi: null };
    const { p } = viserUnPoint(champ, this.m, [], x, y, { base: null, axes: [], impose: null, plan: this.session.planDuPointeur(), planChoisi: true, accrochage: false, ortho: false, verrou: null });
    return viseeLibre(p);
  }

  private pointer(x: number, y: number, t: Touches): void {
    this.ici = { x, y, t };
    const { demande } = this.session.lire();
    // Avec Maj, on retire de la sélection : une poignée sous la main n'y change rien.
    this.surPoignee = demande || this.fenetre || t.maj ? null : this.poigneeSous(x, y);
    const v = this.viser(x, y, t);
    const id = v.sous?.id ?? null;
    this.vise = { v, sous: id === null ? null : nommer(this.m, id) };
    const boulon = !this.surPoignee && !this.fenetre && id !== null && estUnBoulon(id) ? boulonsDe(this.m).get(id) : undefined;
    this.boulonsSurvoles = boulon ? [boulon] : [];
    this.session.viser(v);
    this.sur.surVisee(v, this.vise.sous);
    if (demande?.attend !== 'point') this.sur.surCurseur(this.surPoignee ? 'move' : id !== null ? 'pointer' : 'default');
    this.redessiner();
  }

  private poigneeSous(x: number, y: number): Poignee | null {
    const projeter = this.scene.champ.projeter();
    let mieux: { readonly q: Poignee; readonly e: number } | null = null;
    for (const q of this.poignees) {
      const e = projeter(enVecteur(q.p));
      const d = e ? Math.hypot(e.x - x, e.y - y) : Infinity;
      if (d <= PX_POIGNEE && d < (mieux?.e ?? Infinity)) mieux = { q, e: d };
    }
    return mieux?.q ?? null;
  }

  /** Direction tenue tant qu'on ne la lâche pas : une flèche du clavier la pose et la retire. */
  tenir(axe: 'x' | 'y' | 'z' | null): boolean {
    const { demande } = this.session.lire();
    if (demande?.attend !== 'point' || !demande.base) return false;
    const suivi = AXES_DU_BATIMENT.find((s) => s.axe === axe) ?? null;
    this.verrou = suivi && this.verrou?.suivi !== suivi ? { suivi, fixe: true } : null;
    this.raviser();
    return true;
  }

  /** Une valeur s'écrit à la ligne de commande. */
  ecrire(texte: string): void {
    if (texte === this.frappe) return;
    this.frappe = texte;
    if (this.session.lire().demande) this.redessiner();
  }

  signaler(points: readonly Vec3[]): void {
    this.signales = points;
    this.redessiner();
  }

  /** Une touche ou un réglage a changé : le pointeur, lui, n'a pas bougé. */
  raviser(t: Partial<Touches> = {}): void {
    if (this.ici) this.pointer(this.ici.x, this.ici.y, { ...this.ici.t, ...t });
  }

  /* ---------------- Gestes de la souris ---------------- */

  occupe(): boolean {
    return this.scene.occupee;
  }

  survol(x: number, y: number, t: Touches): void {
    this.ici = { x, y, t };
    // ⚠ Une souris rapide rapporte mille positions par seconde : on n'en vise qu'une par image.
    if (this.image === 0)
      this.image = this.plusTard(() => {
        this.image = 0;
        if (this.ici) this.pointer(this.ici.x, this.ici.y, this.ici.t);
      });
  }

  sortie(): void {
    this.ici = null;
    this.vise = null;
    this.surPoignee = null;
    this.boulonsSurvoles = [];
    this.session.viser(null);
    this.sur.surVisee(null, null);
    this.redessiner();
  }

  clic(x: number, y: number, t: Touches): void {
    this.pointer(x, y, t);
    const prise = this.surPoignee;
    if (prise) return this.attraper(prise);
    if (this.vise) this.session.cliquer(this.vise.v, gesteDe(t));
  }

  private attraper(prise: Poignee): void {
    const l = solidaires(prise, this.poignees);
    this.session.attraper(l);
    this.prises = l;
    this.redessiner();
  }

  doubleClic(x: number, y: number): boolean {
    return this.session.lire().demande === null && this.scene.approcherDe(x, y);
  }

  /** Dans une commande, le clic droit vaut Entrée ; au repos, il ouvre le menu, sur la pièce montrée. */
  clicDroit(x: number, y: number): void {
    if (this.session.lire().demande) return this.session.taper('');
    const { sous } = this.viser(x, y, { maj: false, ctrl: false, doigt: false });
    if (sous && !this.session.selection().includes(sous.id)) this.session.choisir([sous.id, ...(sous.avec ?? [])]);
    this.sur.surMenu(x, y);
  }

  toutCadrer(): void {
    this.scene.recadrer();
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
      case 'abouts':
        return this.tirerUneFenetre(x, y, t);
      case 'point':
        // Appuyer, tirer, lâcher : le trait va de l'un à l'autre, comme au crayon.
        if (demande.base) return this.suivreDUnTrait(x, y, 0);
        this.clic(x, y, t);
        return this.suivreDUnTrait(x, y, TIRE);
      case 'piece':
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
        if ((attend === 'point' || attend === 'piece') && Math.hypot(X - x, Y - y) >= seuil) this.clic(X, Y, t);
      },
      abandonner: () => this.session.echapper(),
    };
  }

  private tirerUneFenetre(x: number, y: number, depart: Touches): Glisse {
    const tirer = (X: number, Y: number): Fenetre => (this.fenetre = fenetreEntre({ x, y }, { x: X, y: Y }));
    const fermer = (): void => {
      this.fenetre = null;
      this.boulonsSurvoles = [];
    };
    return {
      suivre: (X, Y, t) => {
        tirer(X, Y);
        this.survol(X, Y, t);
      },
      lacher: (X, Y, t) => {
        const f = tirer(X, Y);
        fermer();
        this.ici = { x: X, y: Y, t };
        this.session.fenetre(this.designer(f), gesteDe({ ...t, maj: t.maj || depart.maj }));
        this.redessiner();
      },
      abandonner: () => {
        fermer();
        this.redessiner();
      },
    };
  }

  private designer(f: Fenetre): Parameters<Session['fenetre']>[0] {
    const { champ } = this.scene;
    if (this.session.lire().demande?.attend === 'abouts') {
      const { bouts, entieres } = aboutsDansLaFenetre(champ, this.m.members, f);
      // Une tôle ne s'étire pas par un bout : elle suit si la fenêtre la contient.
      const tenues = piecesDansLaFenetre(champ, { ...f, capture: false }).filter((id) => !lexique(this.m).barres.has(id));
      return { pieces: [...entieres, ...tenues], bouts };
    }
    const pieces = piecesDansLaFenetre(champ, f);
    // Les boulons suivent les pièces qu'ils serrent : on ne les prend que seuls.
    if (pieces.length > 0) return { pieces, bouts: [] };
    return { pieces: dansLaFenetre(champ, boulonsVisibles(champ, this.m), ([, b]) => enVecteur(b.at), f).map(([id]) => id), bouts: [] };
  }

  /* ---------------- Ce que la vue répond aux commandes ---------------- */

  /**
   * Le plan que l'on regarde de face. Avec un point, il y passe. Sans : le sol, dès que
   * l'on regarde d'un peu haut ; de côté, la façade ou le pignon du bâtiment.
   */
  planDeFace(par: Vec3 | null): PlanDeTravail {
    const vers = enVec3(this.scene.champ.regard.axes().vers);
    if (par) return planQuiFaitFace(vers, par);
    if (vers.z > PLONGEE) return planDuBatiment('horizontal', v3(0, 0, 0));
    const face = planQuiFaitFace(vers, this.devant(vers));
    // Ses coordonnées partent de l'origine, comme celles que lit la barre d'état.
    return planPar(face, scale(face.n, dot(face.o, face.n)));
  }

  /** Bord du bâtiment le plus proche de l'œil : le portique ou le long pan de devant. */
  private devant(vers: Vec3): Vec3 {
    let mieux: Vec3 = v3(0, 0, 0);
    let d = -Infinity;
    for (const b of this.m.members) {
      for (const p of [b.start, b.end]) {
        const e = p.x * vers.x + p.y * vers.y;
        // Les poteaux d'abord : ce sont eux qui tiennent les files.
        if (b.role === 'poteau' && e > d) [mieux, d] = [p, e];
      }
    }
    return v3(mieux.x, mieux.y, 0);
  }

  /** Points qui bornent ces pièces : ce qu'il faut cadrer. */
  bornes(ids: readonly string[]): THREE.Vector3[] {
    const { champ } = this.scene;
    const boulons = boulonsDe(this.m);
    return ids.flatMap((id) => {
      const b = boulons.get(id);
      if (b) return [enVecteur(b.at)];
      const p = champ.piece(id);
      if (!p) return [];
      const { min, max } = p.solide;
      const { x, y, z, o } = p.pose;
      return [min[0], max[0]].flatMap((i) =>
        [min[1], max[1]].flatMap((j) => [min[2], max[2]].map((k) => enVecteur(o).addScaledVector(enVecteur(x), i).addScaledVector(enVecteur(y), j).addScaledVector(enVecteur(z), k))),
      );
    });
  }

  dispose(): void {
    this.cesser();
    this.retirerDessin();
  }
}

/** On regarde « d'un peu haut » à partir d'une quinzaine de degrés. */
const PLONGEE = 0.26;

/** Un clic ajoute, Maj retire, Ctrl et le doigt basculent. */
const gesteDe = (t: Touches): Geste => (t.maj ? 'retirer' : t.ctrl || t.doigt ? 'basculer' : 'ajouter');
