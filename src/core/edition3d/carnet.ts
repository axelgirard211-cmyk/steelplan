import type { Vec3 } from '../math/vec3';
import type { FreeMember, ProjectParams } from '../model/project';
import { FAMILLES_DE_FICHES, numeroLibre, PREFIXE, type JarretLibre, type Retouches3d, type SoudureLibre, type ToleLibre } from '../model/retouches3d';

/** Ce qu'une commande change du projet : les barres ajoutées et les retouches ; les ouvertures aussi, quand c'est l'une d'elles que l'on mène. */
export type Retouche = Pick<ProjectParams, 'freeMembers' | 'retouches3d'> & Partial<Pick<ProjectParams, 'ouvertures'>>;

/** Cette retouche ne change rien : ce sont les pièces ajoutées et les fiches que le projet a déjà. */
export const sansEffet = (p: ProjectParams, r: Retouche): boolean =>
  r.freeMembers === p.freeMembers && (Object.keys(p.retouches3d) as (keyof Retouches3d)[]).every((k) => r.retouches3d[k] === p.retouches3d[k]);

export type FamilleDeFiches = (typeof FAMILLES_DE_FICHES)[number];
export type Fiche<K extends FamilleDeFiches> = Retouches3d[K][string];

/**
 * CARNET DE RETOUCHES : ce qu'une commande écrit, avant de le rendre d'un bloc.
 *
 * Une commande touche des centaines de pièces à la fois. Recopier les fiches du
 * projet à chacune serait quadratique ; le carnet les ouvre une fois, et ne rend
 * de nouvelles listes que pour ce qui a changé.
 */
export class Carnet {
  readonly barres: Ajoutees<FreeMember>;
  readonly toles: Ajoutees<ToleLibre>;
  readonly jarrets: Ajoutees<JarretLibre>;
  readonly soudures: Ajoutees<SoudureLibre>;
  private readonly ouvertes = new Map<FamilleDeFiches, Record<string, unknown>>();

  constructor(private readonly p: ProjectParams) {
    const r = p.retouches3d;
    this.barres = new Ajoutees(p.freeMembers, PREFIXE.barre, 'L');
    this.toles = new Ajoutees(r.tolesLibres, PREFIXE.tole, 'T');
    this.jarrets = new Ajoutees(r.jarretsLibres, PREFIXE.jarret, 'J');
    this.soudures = new Ajoutees(r.souduresLibres, PREFIXE.soudure, 'S');
  }

  lire<K extends FamilleDeFiches>(famille: K, id: string): Fiche<K> | undefined {
    return (this.ouvertes.get(famille) ?? this.p.retouches3d[famille])[id] as Fiche<K> | undefined;
  }

  /** Pose la fiche d'une pièce. Vide, elle disparaît : la pièce est rendue au générateur. */
  poser<K extends FamilleDeFiches>(famille: K, id: string, fiche: Lacunaire<Fiche<K>> | null): void {
    let l = this.ouvertes.get(famille);
    if (!l) this.ouvertes.set(famille, (l = { ...this.p.retouches3d[famille] }));
    const nette = fiche === null ? null : nettoyer(fiche);
    if (nette === null) delete l[id];
    else l[id] = nette;
  }

  /** La fiche, avec ces champs changés ; `undefined` en retire un. */
  completer<K extends FamilleDeFiches>(famille: K, id: string, champs: Partial<Lacunaire<Fiche<K>>>): void {
    this.poser(famille, id, { ...(this.lire(famille, id) ?? {}), ...champs } as Lacunaire<Fiche<K>>);
  }

  rendre(): Retouche {
    const r = this.p.retouches3d;
    return {
      freeMembers: this.barres.rendre(),
      retouches3d: {
        ...r,
        ...Object.fromEntries(this.ouvertes),
        tolesLibres: this.toles.rendre(),
        jarretsLibres: this.jarrets.rendre(),
        souduresLibres: this.soudures.rendre(),
      },
    };
  }
}

/** Les pièces ajoutées d'une sorte, par identifiant de modèle (« LIBRE-L3 »). */
export class Ajoutees<T extends { readonly id: string }> {
  private readonly l: Map<string, T>;
  private touchee = false;

  constructor(
    private readonly origine: readonly T[],
    private readonly prefixe: string,
    private readonly serie: string,
  ) {
    this.l = new Map(origine.map((x) => [`${prefixe}${x.id}`, x]));
  }

  lire(id: string): T | undefined {
    return this.l.get(id);
  }

  toutes(): IterableIterator<[string, T]> {
    return this.l.entries();
  }

  poser(id: string, x: T): void {
    this.l.set(id, x);
    this.touchee = true;
  }

  retirer(id: string): boolean {
    return this.l.delete(id) && (this.touchee = true);
  }

  /** Ajoute une pièce sous le premier numéro libre, et rend son identifiant de modèle. */
  ajouter(x: Omit<T, 'id'>): string {
    const n = this.libre();
    const id = `${this.prefixe}${n}`;
    this.poser(id, { ...x, id: n } as T);
    return id;
  }

  private dernier = 0;

  /** ⚠ Jamais deux fois le même, même après un retrait : une copie en série n'a pas à relire toute la liste. */
  private libre(): string {
    let n = this.dernier === 0 ? numeroLibre(this.serie, [...this.l.values()].map((x) => x.id)) : `${this.serie}${this.dernier + 1}`;
    while (this.l.has(`${this.prefixe}${n}`)) n = `${this.serie}${Number(n.slice(this.serie.length)) + 1}`;
    this.dernier = Number(n.slice(this.serie.length));
    return n;
  }

  rendre(): readonly T[] {
    return this.touchee ? [...this.l.values()] : this.origine;
  }
}

/** La même fiche, dont un champ peut être explicitement absent. */
export type Lacunaire<T> = { readonly [K in keyof T]?: T[K] | undefined };

/** Sans champ absent ni retouche nulle ; `null` si elle ne dit plus rien. */
function nettoyer<T extends object>(fiche: T): T | null {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fiche)) {
    if (v === undefined || v === false && k !== 'continu') continue;
    if ((k === 'debut' || k === 'fin' || k === 'deplacement') && nul(v as Vec3)) continue;
    out[k] = v;
  }
  if ((out['entailles'] as unknown[] | undefined)?.length === 0) delete out['entailles'];
  const { rebouches, ajoutes } = out as { rebouches?: unknown[]; ajoutes?: unknown[] };
  if (rebouches && ajoutes && rebouches.length + ajoutes.length === 0) return null;
  return Object.keys(out).length === 0 ? null : (out as T);
}

const nul = (v: Vec3): boolean => Math.abs(v.x) < 5e-4 && Math.abs(v.y) < 5e-4 && Math.abs(v.z) < 5e-4;

/**
 * Au millionième de millimètre : ce que le fichier garde, sans la poussière des flottants.
 *
 * ⚠ Le micron n'y suffit pas. D'un bâtiment tourné d'un angle quelconque, chaque about s'arrondit
 * de son côté : deux lisses pareilles, à un trou au demi-millimètre près, prenaient deux repères.
 */
export const nanometre = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
export const auNanometre = (q: Vec3): Vec3 => ({ x: nanometre(q.x), y: nanometre(q.y), z: nanometre(q.z) });
