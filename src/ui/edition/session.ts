import type { StructuralModel } from '../../core/build/types';
import type { Retouche } from '../../core/edition3d/carnet';
import { boulonsDe, estUnBoulon } from '../../core/edition3d/ensemble';
import { lexique } from '../../core/edition3d/lexique';
import type { Designation } from '../../core/edition3d/mouvoir';
import { direLesOuvertures } from '../../core/edition3d/ouvertures';
import type { PlanDeTravail } from '../../core/edition3d/plan';
import { Refus } from '../../core/edition3d/refus';
import type { Visee } from '../../core/edition3d/visee';
import type { Vec3 } from '../../core/math/vec3';
import type { ProjectParams } from '../../core/model/project';
import { AU_DEPART, SessionDeDessin, type EtatDeDessin, type Geste } from '../dao/session';
import { enPhrase } from '../format';
import { REPERTOIRE, type Commande3d, type Demande, type Poste, type Reglages, type Reponse } from './commandes/index';
import { tirer, type Poignee } from './commandes/poignees';

/**
 * SESSION D'ÉDITION 3D — une session de dessin (`dao/session.ts`) sur le modèle : ses
 * pièces, ce que vise le pointeur dans l'espace, et les retouches que l'on y écrit.
 * Les commandes la reçoivent pour `Poste`.
 */

/** D'où vient le projet, et où va ce que l'on en change. */
export interface Depot {
  projet(): ProjectParams;
  modele(): StructuralModel;
  /** Pourquoi le projet ainsi retouché ne donnerait pas de modèle ; vide s'il en donne un. */
  refus(r: Retouche): readonly string[];
  ecrire(libelle: string, r: Retouche): void;
  /** Rend le libellé de ce qui vient d'être défait, ou refait. */
  annuler(): string | null;
  retablir(): string | null;
}

/** Ce que la vue sait faire pour une commande. */
export interface VueDeSession {
  isoler(ids: readonly string[]): void;
  masquer(ids: readonly string[]): void;
  toutAfficher(): void;
  cadrer(ids: readonly string[] | null): void;
  /** Le plan que l'on regarde de face, passant par ce point s'il est donné ; sinon celui du bâtiment : le sol, une façade, un pignon. */
  planDeFace(par: Vec3 | null): PlanDeTravail;
  /** Une commande vient de changer le modèle : ce qu'elle a tracé se voit, même parmi des pièces isolées. */
  accueillir(avant: StructuralModel, apres: StructuralModel): void;
}

export interface EtatDeSession extends EtatDeDessin<Demande> {
  readonly reglages: Reglages;
  readonly planFixe: PlanDeTravail | null;
}

export type { Geste } from '../dao/session';

const REGLAGES: Reglages = {
  profil: 'IPE 200',
  nuance: 'S275',
  role: 'libre',
  rotation: 0,
  epaisseur: 10,
  percage: 18,
  traversant: true,
  equerre: false,
  jeu: 0,
  raccord: 'onglet',
  decalage: 1000,
};

export class Session extends SessionDeDessin<Demande, Reponse, EtatDeSession, Commande3d> implements Poste {
  private papiers: { readonly ids: readonly string[]; readonly base: Vec3 } | null = null;
  private pointeur: Visee | null = null;
  /** Dernier point cliqué : là où tombe le suivant, montré dans le vide. */
  private dernierPoint: Vec3 | null = null;

  constructor(
    private readonly depot: Depot,
    readonly vue: VueDeSession,
    reglages: Partial<Reglages> = {},
  ) {
    super({ ...AU_DEPART, reglages: { ...REGLAGES, ...reglages }, planFixe: null }, REPERTOIRE);
  }

  protected ouvrirLaCommande(c: Commande3d): Generator<Demande, void, Reponse> {
    return c.faire(this);
  }

  protected temoin(): StructuralModel {
    return this.modele();
  }

  protected existants(ids: readonly string[]): readonly string[] {
    return existants(this.modele(), ids);
  }

  protected defaire(): string | null {
    return this.depot.annuler();
  }

  protected refaire(): string | null {
    return this.depot.retablir();
  }

  /* ---------------- Poste ---------------- */

  projet(): ProjectParams {
    return this.depot.projet();
  }

  modele(): StructuralModel {
    return this.depot.modele();
  }

  executer<T extends Retouche>(libelle: string, faire: (p: ProjectParams, m: StructuralModel) => T | null): T | null {
    const [p, m] = [this.projet(), this.modele()];
    let r: T | null;
    let refus: readonly string[];
    try {
      r = faire(p, m);
      refus = r ? this.depot.refus(r) : [];
    } catch (e) {
      this.dire(e instanceof Refus ? `${libelle} : refusé. ${e.message}` : `${libelle} : impossible ici (${e instanceof Error ? e.message : String(e)}).`);
      return null;
    }
    if (!r) return null;
    if (refus.length > 0) {
      this.dire(`${libelle} : refusé. ${refus[0] as string}`);
      return null;
    }
    this.depot.ecrire(libelle, r);
    this.dire(`✓ ${libelle}`);
    for (const x of direLesOuvertures(p, this.projet())) this.dire(x);
    this.vue.accueillir(m, this.modele());
    this.signaler(m, this.modele());
    return r;
  }

  /** Ce que la retouche a défait au passage : un nœud ouvert, un trou resté sans vis-à-vis. */
  private signaler(avant: StructuralModel, apres: StructuralModel): void {
    if (avant === apres) return;
    const connus = new Set(avant.constats.map((c) => `${c.piece}|${c.message}`));
    const neufs = [...new Set(apres.constats.filter((c) => !connus.has(`${c.piece}|${c.message}`)).map((c) => c.message))];
    const montres = neufs.length > 3 ? 2 : 3;
    for (const x of neufs.slice(0, montres)) this.dire(`⚠ ${enPhrase(x)}`);
    if (neufs.length > montres) this.dire(`⚠ Et ${neufs.length - montres} autres remarques, dans la liste des retouches.`);
  }

  visee(): Visee | null {
    return this.pointeur;
  }

  /**
   * ⚠ Il ne dépend que de la vue. Pris au droit du point de départ, ou du dernier clic, il changeait
   * d'une valeur à l'autre : dans la vue d'ouverture, « 0,0 » puis « 40000,15000 » levait le
   * bâtiment de quinze mètres au lieu de l'avancer.
   */
  plan(): PlanDeTravail {
    return this.lire().planFixe ?? this.vue.planDeFace(null);
  }

  /** Où tombe un point montré dans le vide : au droit du point de départ, face à l'œil. */
  planDuPointeur(): PlanDeTravail {
    return this.lire().planFixe ?? this.vue.planDeFace(this.lire().demande?.base ?? this.dernierPoint);
  }

  planFixe(): PlanDeTravail | null {
    return this.lire().planFixe;
  }

  fixerPlan(planFixe: PlanDeTravail | null): void {
    this.changer({ planFixe });
  }

  reglages(): Reglages {
    return this.lire().reglages;
  }

  regler(x: Partial<Reglages>): void {
    this.changer({ reglages: { ...this.lire().reglages, ...x } });
  }

  pressePapiers(): { readonly ids: readonly string[]; readonly base: Vec3 } | null {
    return this.papiers;
  }

  /* ---------------- Les gestes ---------------- */

  /** Où vise le pointeur. Rien ne se redessine pour autant : la vue le lit quand elle en a besoin. */
  viser(v: Visee | null): void {
    this.pointeur = v;
  }

  /** Un clic. `v.sous` manque dans le vide. */
  cliquer(v: Visee, geste: Geste): void {
    const d = this.lire().demande;
    this.pointeur = v;
    if (d && d.attend !== 'selection') {
      if (d.attend === 'valeur') return;
      if (d.attend === 'point') this.dernierPoint = v.p;
      return this.repondre({ type: 'point', visee: v });
    }
    if (v.sous) this.prendre([v.sous.id, ...(v.sous.avec ?? [])], geste);
    else if (!d && geste !== 'retirer') this.choisir([]);
  }

  /** Une fenêtre tirée : des pièces, et les abouts qu'elle contient. */
  fenetre(d: Designation, geste: Geste): void {
    const demande = this.lire().demande;
    if (demande?.attend === 'abouts') return this.repondre({ type: 'abouts', designation: d });
    if (!demande || demande.attend === 'selection') this.prendre(d.pieces, geste);
  }

  /** Attrape des poignées ; elles se posent au clic suivant. */
  attraper(l: readonly Poignee[]): void {
    this.interrompre();
    this.suivre('Poignée', () => tirer(this, l));
  }

  override vider(): void {
    this.dUnBloc(() => {
      super.vider();
      this.papiers = null;
      this.dernierPoint = null;
      this.pointeur = null;
      this.changer({ planFixe: null });
    });
  }

  copierAuPressePapiers(): void {
    const ids = this.selection();
    if (ids.length === 0) return this.dire('Copier : choisissez d’abord des pièces.');
    this.papiers = { ids, base: coinBas(this.modele(), ids) };
    this.dire(`${ids.length} objet${ids.length > 1 ? 's' : ''} copié${ids.length > 1 ? 's' : ''}. Ctrl+V pour les poser.`);
  }
}

function existants(m: StructuralModel, ids: readonly string[]): readonly string[] {
  const lx = lexique(m);
  return ids.filter((id) => (estUnBoulon(id) ? boulonsDe(m).has(id) : lx.barres.has(id) || lx.toles.has(id) || lx.jarrets.has(id) || lx.cordons.has(id)));
}

/** Coin bas d'une sélection : par là qu'on la tient quand on la colle. */
function coinBas(m: StructuralModel, ids: readonly string[]): Vec3 {
  const lx = lexique(m);
  const pts = ids.flatMap((id): readonly Vec3[] => {
    const b = lx.barres.get(id);
    const h = lx.jarrets.get(id);
    const q = lx.toles.get(id)?.origin ?? lx.cordons.get(id)?.at ?? boulonsDe(m).get(id)?.at;
    return b ? [b.start, b.end] : h ? [h.root, h.tip] : q ? [q] : [];
  });
  const mini = (k: keyof Vec3): number => Math.min(...pts.map((q) => q[k]));
  // Un vrai point de la sélection, le plus bas puis le plus près de l'origine : il se vise.
  return pts.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  function dist(q: Vec3): number {
    return Math.hypot(q.x - mini('x'), q.y - mini('y'), q.z - mini('z'));
  }
}
