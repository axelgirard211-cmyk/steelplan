import { Conversation, type Question, type Tapee } from './conversation';
import type { CommandeNommee, Repertoire } from './repertoire';

/**
 * SESSION DE DESSIN — ce que l'on a choisi, la commande en cours, et ce qui se dit à
 * la ligne de commande. Le modèle en 3D et les plans en ont chacun une, et la main y
 * trouve les mêmes habitudes.
 *
 * Elle ne connaît ni React ni l'écran : lui l'écoute, et lui rapporte les gestes. Un
 * test la tient de la même façon, avec des réponses écrites d'avance.
 */
export interface EtatDeDessin<D extends Question> {
  readonly selection: readonly string[];
  /** Commande en cours, et ce qu'elle attend. */
  readonly commande: string | null;
  readonly demande: D | null;
  readonly journal: readonly string[];
  /** N'aller que dans les axes. */
  readonly ortho: boolean;
  readonly accrochage: boolean;
}

export const AU_DEPART: EtatDeDessin<never> = { selection: [], commande: null, demande: null, journal: [], ortho: false, accrochage: true };

/** Ce que les morceaux d'écran communs aux deux éditions attendent d'une session. */
export interface SessionALEcran {
  readonly ecouter: (f: () => void) => () => void;
  readonly lire: () => EtatDeDessin<Question>;
  readonly repertoire: Repertoire<CommandeNommee>;
  readonly derniereCommande: CommandeNommee | null;
  selection(): readonly string[];
  lancer(nom: string): void;
  taper(texte: string): void;
  echapper(): void;
  revenir(): void;
  retablir(): void;
  basculerOrtho(): void;
  basculerAccrochage(): void;
  /** Ctrl+C. */
  copierAuPressePapiers(): void;
}

/** Ce qu'un clic fait de l'objet qu'il désigne. */
export type Geste = 'ajouter' | 'retirer' | 'basculer';

const JOURNAL_MAXI = 200;

export abstract class SessionDeDessin<D extends Question, R extends { readonly type: string }, E extends EtatDeDessin<D>, C extends CommandeNommee> implements SessionALEcran {
  private etat: E;
  private readonly oreilles = new Set<() => void>();
  private conversation: Conversation<D, R | Tapee> | null = null;
  private derniere: C | null = null;
  private avant: readonly string[] = [];
  private profondeur = 0;
  private aDire = false;
  private presents: { readonly temoin: unknown; readonly de: readonly string[]; readonly l: readonly string[] } | null = null;

  protected constructor(
    depart: E,
    readonly repertoire: Repertoire<C>,
  ) {
    this.etat = depart;
  }

  /** Commence la conversation d'une commande. */
  protected abstract ouvrirLaCommande(c: C): Generator<D, void, R | Tapee>;
  /** Ceux de ces objets qui existent encore : une annulation a pu en emporter. */
  protected abstract existants(ids: readonly string[]): readonly string[];
  /** Ce dont dépend `existants` : tant qu'il ne change pas, rien n'a pu disparaître. */
  protected abstract temoin(): unknown;
  /** Rend le libellé de ce qui vient d'être défait, ou refait. */
  protected abstract defaire(): string | null;
  protected abstract refaire(): string | null;

  /** Ctrl+C : retient ce qui est choisi. */
  abstract copierAuPressePapiers(): void;

  /* ---------------- L'écran écoute ---------------- */

  readonly lire = (): E => this.etat;

  readonly ecouter = (f: () => void): (() => void) => {
    this.oreilles.add(f);
    return () => this.oreilles.delete(f);
  };

  protected changer(x: Partial<E>): void {
    this.etat = { ...this.etat, ...x };
    this.aDire = true;
    if (this.profondeur === 0) this.prevenir();
  }

  private noter(x: Partial<EtatDeDessin<D>>): void {
    this.changer(x as Partial<E>);
  }

  private prevenir(): void {
    if (!this.aDire) return;
    this.aDire = false;
    for (const f of this.oreilles) f();
  }

  /** Une commande change vingt choses d'un coup : l'écran ne l'apprend qu'à la fin. */
  protected dUnBloc(f: () => void): void {
    this.profondeur += 1;
    try {
      f();
    } finally {
      this.profondeur -= 1;
      if (this.profondeur === 0) this.prevenir();
    }
  }

  /* ---------------- Ce dont une commande dispose ---------------- */

  selection(): readonly string[] {
    const temoin = this.temoin();
    const de = this.etat.selection;
    if (this.presents === null || this.presents.temoin !== temoin || this.presents.de !== de) {
      const l = this.existants(de);
      this.presents = { temoin, de, l: l.length === de.length ? de : l };
    }
    return this.presents.l;
  }

  choisir(ids: Iterable<string>): void {
    const neuve = [...new Set(ids)];
    const ancienne = this.selection();
    const garde = new Set(neuve);
    if (ancienne.length > 0 && !ancienne.every((id) => garde.has(id))) this.avant = ancienne;
    this.noter({ selection: neuve });
  }

  /** La sélection d'avant. */
  precedente(): readonly string[] {
    return this.existants(this.avant);
  }

  /** Des objets ont changé de nom en changeant de forme : ce qui était choisi le reste. */
  protected renommer(suite: ReadonlyMap<string, readonly string[]>): void {
    const suivis = (l: readonly string[]): readonly string[] => (l.some((id) => suite.has(id)) ? l.flatMap((id) => suite.get(id) ?? [id]) : l);
    this.avant = suivis(this.avant);
    const l = suivis(this.etat.selection);
    if (l !== this.etat.selection) this.noter({ selection: l });
  }

  /** Écrit une ligne dans le journal. */
  dire(message: string): void {
    this.noter({ journal: [...this.etat.journal.slice(1 - JOURNAL_MAXI), message] });
  }

  annuler(): void {
    const l = this.defaire();
    this.dire(l === null ? 'Rien à annuler.' : `Annulé : ${l}.`);
  }

  retablir(): void {
    const l = this.refaire();
    this.dire(l === null ? 'Rien à rétablir.' : `Rétabli : ${l}.`);
  }

  /* ---------------- Les gestes ---------------- */

  protected prendre(ids: Iterable<string>, geste: Geste): void {
    const s = new Set(this.selection());
    for (const id of ids) {
      if (geste === 'retirer' || (geste === 'basculer' && s.has(id))) s.delete(id);
      else s.add(id);
    }
    this.choisir(s);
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
    const c = this.repertoire.trouver(t);
    if (c) this.lancer(c.nom);
    else if (/^(\?|AIDE|HELP)$/i.test(t)) this.aide();
    else this.dire(`Commande inconnue : « ${t} ». Tapez ? pour la liste.`);
  }

  lancer(nom: string): void {
    const c = this.repertoire.commande(nom);
    this.interrompre();
    if (!c.discrete) this.derniere = c;
    this.suivre(c.libelle, () => this.ouvrirLaCommande(c));
  }

  /** Celle que relance Entrée au repos. */
  get derniereCommande(): C | null {
    return this.derniere;
  }

  /** On passe à autre chose : ni la sélection, ni la commande en cours n'y valent. */
  protected oublier(): void {
    this.dUnBloc(() => {
      this.interrompre();
      this.avant = [];
      this.noter({ selection: [] });
    });
  }

  /** Ce que l'on éditait n'est plus là : le journal non plus n'en parle plus. */
  vider(): void {
    this.dUnBloc(() => {
      this.oublier();
      this.noter({ journal: [] });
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

  basculerOrtho(): void {
    this.noter({ ortho: !this.etat.ortho });
  }

  basculerAccrochage(): void {
    this.noter({ accrochage: !this.etat.accrochage });
  }

  /* ---------------- Le fil d'une commande ---------------- */

  protected suivre(nom: string, ouvrir: () => Generator<D, void, R | Tapee>): void {
    this.dUnBloc(() => {
      this.noter({ commande: nom });
      this.garder(nom, () => {
        this.conversation = new Conversation(ouvrir());
      });
      this.montrer();
    });
  }

  protected repondre(r: R | Tapee): void {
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
    this.noter(demande ? { demande } : { demande: null, commande: null });
  }

  protected interrompre(): void {
    this.conversation?.abandonner();
    this.conversation = null;
    if (this.etat.demande) this.noter({ demande: null, commande: null });
  }

  private aide(): void {
    for (const c of this.repertoire.commandes) if (!c.discrete) this.dire(`${c.alias[0] as string} — ${c.libelle} : ${c.aide}`);
  }
}

/** « Déplacer — point de base » plutôt que toute l'invite et ses exemples. */
const court = (invite: string): string => invite.replace(/ \[.*\]$/, '').replace(/ \(.*\)/, '').replace(/, ou .*$/, '');
