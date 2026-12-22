import type { StructuralModel } from '../../core/build/types';
import type { Retouche } from '../../core/edition3d/carnet';
import { boulonsDe, estUnBoulon } from '../../core/edition3d/ensemble';
import { lexique } from '../../core/edition3d/lexique';
import type { Designation } from '../../core/edition3d/mouvoir';
import type { PlanDeTravail } from '../../core/edition3d/plan';
import type { Visee } from '../../core/edition3d/visee';
import type { Vec3 } from '../../core/math/vec3';
import type { ProjectParams } from '../../core/model/project';
import { Conversation, commande, COMMANDES, trouverCommande, type Commande3d, type Demande, type Faire, type Poste, type Reglages, type Reponse } from './commandes/index';
import { tirer, type Poignee } from './commandes/poignees';

/**
 * SESSION D'ÉDITION 3D — ce que l'on a choisi, la commande en cours, et ce qui se dit
 * à la ligne de commande.
 *
 * Elle ne connaît ni React ni la 3D. L'écran l'écoute et lui rapporte les gestes ;
 * les commandes la reçoivent pour `Poste`. Un test la tient de la même façon, avec
 * des réponses écrites d'avance.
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
  /** Le plan que l'on regarde de face, passant par ce point s'il est donné. */
  planDeFace(par: Vec3 | null): PlanDeTravail;
  /** Une commande vient de changer le modèle : ce qu'elle a tracé se voit, même parmi des pièces isolées. */
  accueillir(avant: StructuralModel, apres: StructuralModel): void;
}

export interface EtatDeSession {
  readonly selection: readonly string[];
  /** Commande en cours, et ce qu'elle attend. */
  readonly commande: string | null;
  readonly demande: Demande | null;
  readonly journal: readonly string[];
  readonly reglages: Reglages;
  readonly planFixe: PlanDeTravail | null;
  /** N'aller que dans les axes. */
  readonly ortho: boolean;
  readonly accrochage: boolean;
}

/** Ce qu'un clic fait de la pièce qu'il désigne. */
export type Geste = 'ajouter' | 'retirer' | 'basculer';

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

const JOURNAL_MAXI = 200;

export class Session implements Poste {
  private etat: EtatDeSession;
  private readonly oreilles = new Set<() => void>();
  private conversation: Conversation | null = null;
  private derniere: Commande3d | null = null;
  private avant: readonly string[] = [];
  private papiers: { readonly ids: readonly string[]; readonly base: Vec3 } | null = null;
  private pointeur: Visee | null = null;
  /** Dernier point donné : là où passe le plan de travail d'un point libre. */
  private dernierPoint: Vec3 | null = null;
  private profondeur = 0;
  private aDire = false;

  constructor(
    private readonly depot: Depot,
    readonly vue: VueDeSession,
    reglages: Partial<Reglages> = {},
  ) {
    this.etat = { selection: [], commande: null, demande: null, journal: [], reglages: { ...REGLAGES, ...reglages }, planFixe: null, ortho: false, accrochage: true };
  }

  /* ---------------- L'écran écoute ---------------- */

  readonly lire = (): EtatDeSession => this.etat;

  readonly ecouter = (f: () => void): (() => void) => {
    this.oreilles.add(f);
    return () => this.oreilles.delete(f);
  };

  private changer(x: Partial<EtatDeSession>): void {
    this.etat = { ...this.etat, ...x };
    this.aDire = true;
    if (this.profondeur === 0) this.prevenir();
  }

  private prevenir(): void {
    if (!this.aDire) return;
    this.aDire = false;
    for (const f of this.oreilles) f();
  }

  /** Une commande change vingt choses d'un coup : l'écran ne l'apprend qu'à la fin. */
  private dUnBloc(f: () => void): void {
    this.profondeur += 1;
    try {
      f();
    } finally {
      this.profondeur -= 1;
      if (this.profondeur === 0) this.prevenir();
    }
  }

  /* ---------------- Poste ---------------- */

  projet(): ProjectParams {
    return this.depot.projet();
  }

  modele(): StructuralModel {
    return this.depot.modele();
  }

  /** Les objets choisis qui existent encore : une annulation a pu en emporter. */
  selection(): readonly string[] {
    const m = this.modele();
    if (this.presents?.m === m && this.presents.de === this.etat.selection) return this.presents.l;
    const l = existants(m, this.etat.selection);
    this.presents = { m, de: this.etat.selection, l: l.length === this.etat.selection.length ? this.etat.selection : l };
    return this.presents.l;
  }
  private presents: { readonly m: StructuralModel; readonly de: readonly string[]; readonly l: readonly string[] } | null = null;

  choisir(ids: Iterable<string>): void {
    const neuve = [...new Set(ids)];
    const ancienne = this.selection();
    const garde = new Set(neuve);
    if (ancienne.length > 0 && !ancienne.every((id) => garde.has(id))) this.avant = ancienne;
    this.changer({ selection: neuve });
  }

  precedente(): readonly string[] {
    return existants(this.modele(), this.avant);
  }

  executer<T extends Retouche>(libelle: string, faire: (p: ProjectParams, m: StructuralModel) => T | null): T | null {
    const [p, m] = [this.projet(), this.modele()];
    let r: T | null;
    let refus: readonly string[];
    try {
      r = faire(p, m);
      refus = r ? this.depot.refus(r) : [];
    } catch (e) {
      this.dire(`${libelle} : impossible ici (${e instanceof Error ? e.message : String(e)}).`);
      return null;
    }
    if (!r) return null;
    if (refus.length > 0) {
      this.dire(`${libelle} : refusé. ${refus[0] as string}`);
      return null;
    }
    this.depot.ecrire(libelle, r);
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
    for (const x of neufs.slice(0, montres)) this.dire(`⚠ ${enTete(x)}`);
    if (neufs.length > montres) this.dire(`⚠ Et ${neufs.length - montres} autres remarques, dans la liste des retouches.`);
  }

  dire(message: string): void {
    this.changer({ journal: [...this.etat.journal.slice(1 - JOURNAL_MAXI), message] });
  }

  visee(): Visee | null {
    return this.pointeur;
  }

  plan(): PlanDeTravail {
    return this.etat.planFixe ?? this.vue.planDeFace(this.etat.demande?.base ?? this.dernierPoint);
  }

  planFixe(): PlanDeTravail | null {
    return this.etat.planFixe;
  }

  fixerPlan(planFixe: PlanDeTravail | null): void {
    this.changer({ planFixe });
  }

  reglages(): Reglages {
    return this.etat.reglages;
  }

  regler(x: Partial<Reglages>): void {
    this.changer({ reglages: { ...this.etat.reglages, ...x } });
  }

  annuler(): void {
    const l = this.depot.annuler();
    this.dire(l === null ? 'Rien à annuler.' : `Annulé : ${l}.`);
  }

  retablir(): void {
    const l = this.depot.retablir();
    this.dire(l === null ? 'Rien à rétablir.' : `Rétabli : ${l}.`);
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
    const d = this.etat.demande;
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
    const demande = this.etat.demande;
    if (demande?.attend === 'abouts') return this.repondre({ type: 'abouts', designation: d });
    if (!demande || demande.attend === 'selection') this.prendre(d.pieces, geste);
  }

  private prendre(ids: Iterable<string>, geste: Geste): void {
    const s = new Set(this.selection());
    for (const id of ids) {
      if (geste === 'retirer' || (geste === 'basculer' && s.has(id))) s.delete(id);
      else s.add(id);
    }
    this.choisir(s);
  }

  /** Attrape des poignées ; elles se posent au clic suivant. */
  attraper(l: readonly Poignee[]): void {
    this.interrompre();
    this.suivre('Poignée', (poste) => tirer(poste, l));
  }

  /** Ce qui a été tapé, puis validé. Vide, c'est Entrée : la valeur proposée, ou la dernière commande au repos. */
  taper(texte: string): void {
    const t = texte.trim();
    if (this.etat.demande) {
      if (t !== '') this.dire(`${court(this.etat.demande.invite)} : ${t}`);
      return this.repondre(t === '' ? { type: 'entree' } : { type: 'saisie', texte: t });
    }
    if (t === '') {
      if (this.derniere) this.lancer(this.derniere.nom);
      return;
    }
    const c = trouverCommande(t);
    if (c) this.lancer(c.nom);
    else if (/^(\?|AIDE|HELP)$/i.test(t)) this.aide();
    else this.dire(`Commande inconnue : « ${t} ». Tapez ? pour la liste.`);
  }

  lancer(nom: string): void {
    const c = commande(nom);
    this.interrompre();
    if (!c.discrete) this.derniere = c;
    this.suivre(c.libelle, c.faire);
  }

  /** Celle que relance Entrée au repos. */
  get derniereCommande(): Commande3d | null {
    return this.derniere;
  }

  /** Un autre projet s'est ouvert : ni sélection, ni commande, ni plan ne lui appartiennent. Les réglages, si. */
  vider(): void {
    this.dUnBloc(() => {
      this.interrompre();
      this.avant = [];
      this.papiers = null;
      this.dernierPoint = null;
      this.pointeur = null;
      this.changer({ selection: [], journal: [], planFixe: null });
    });
  }

  /** Ctrl+Z : le dernier point d'un tracé en cours ; sinon la commande s'arrête, et la dernière modification se défait. */
  revenir(): void {
    if (this.etat.demande?.options?.some((o) => o.mot === 'U')) return this.taper('U');
    this.interrompre();
    this.annuler();
  }

  /** Échap : quitte la commande ; au repos, lâche la sélection. */
  echapper(): void {
    if (this.conversation) {
      this.interrompre();
      this.dire('Annulé.');
    } else if (this.etat.selection.length > 0) this.choisir([]);
  }

  copierAuPressePapiers(): void {
    const ids = this.selection();
    if (ids.length === 0) return this.dire('Copier : choisissez d’abord des pièces.');
    this.papiers = { ids, base: coinBas(this.modele(), ids) };
    this.dire(`${ids.length} objet${ids.length > 1 ? 's' : ''} copié${ids.length > 1 ? 's' : ''}. Ctrl+V pour les poser.`);
  }

  basculerOrtho(): void {
    this.changer({ ortho: !this.etat.ortho });
  }

  basculerAccrochage(): void {
    this.changer({ accrochage: !this.etat.accrochage });
  }

  /* ---------------- Le fil d'une commande ---------------- */

  private suivre(nom: string, faire: Faire): void {
    this.dUnBloc(() => {
      this.changer({ commande: nom });
      this.garder(nom, () => {
        this.conversation = new Conversation(faire(this));
      });
      this.montrer();
    });
  }

  private repondre(r: Reponse): void {
    const c = this.conversation;
    if (!c) return;
    this.dUnBloc(() => {
      this.garder(this.etat.commande ?? '', () => c.repondre(r));
      this.montrer();
    });
  }

  /** Une commande qui casse s'arrête et le dit ; ce qu'elle avait fait reste fait. */
  private garder(nom: string, f: () => void): void {
    try {
      f();
    } catch (e) {
      this.conversation = null;
      this.dire(`${nom} : interrompu (${e instanceof Error ? e.message : String(e)}).`);
    }
  }

  private montrer(): void {
    const demande = this.conversation?.demande ?? null;
    if (!demande) this.conversation = null;
    this.changer(demande ? { demande } : { demande: null, commande: null });
  }

  private interrompre(): void {
    this.conversation?.abandonner();
    this.conversation = null;
    if (this.etat.demande) this.changer({ demande: null, commande: null });
  }

  private aide(): void {
    for (const c of COMMANDES) if (!c.discrete) this.dire(`${c.alias[0] as string} — ${c.libelle} : ${c.aide}`);
  }
}

/** Une phrase commence par une majuscule, même quand un autre l'a écrite pour la citer. */
export const enTete = (x: string): string => x.replace(/^\p{Ll}/u, (c) => c.toUpperCase());

/** « Déplacer — point de base » plutôt que toute l'invite et ses exemples. */
const court = (invite: string): string => invite.replace(/ \[.*\]$/, '').replace(/ \(.*\)/, '').replace(/, ou .*$/, '');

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
