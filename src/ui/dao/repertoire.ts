import { sansAccent } from './conversation';

/**
 * RÉPERTOIRE DE COMMANDES — sous les noms qu'un dessinateur tape sans y penser : ceux
 * d'AutoCAD en français, et leurs équivalents anglais.
 */
export interface CommandeNommee {
  readonly nom: string;
  readonly libelle: string;
  /** Le premier est celui que l'on montre. */
  readonly alias: readonly string[];
  readonly aide: string;
  /** Elle n'a pas de bouton : elle se tape, ou se passe d'elle-même. */
  readonly discrete?: true;
}

const cle = (s: string): string => sansAccent(s.trim().replace(/^[_'.-]+/, ''));

export class Repertoire<C extends CommandeNommee> {
  private readonly parNom: ReadonlyMap<string, C>;

  constructor(readonly commandes: readonly C[]) {
    this.parNom = new Map(commandes.flatMap((c) => [c.nom, c.libelle, ...c.alias].map((a) => [cle(a), c] as const)));
  }

  /** La commande de ce nom ; une erreur si elle n'existe pas : c'est un bouton mal écrit. */
  commande(nom: string): C {
    const c = this.commandes.find((x) => x.nom === nom);
    if (!c) throw new Error(`commande inconnue : ${nom}`);
    return c;
  }

  /** La commande que désigne ce qui a été tapé : un alias, ou le début d'un seul nom. */
  trouver(texte: string): C | null {
    const t = cle(texte);
    if (t === '') return null;
    const exacte = this.parNom.get(t);
    if (exacte) return exacte;
    const debuts = new Set([...this.parNom].filter(([k]) => t.length >= 3 && k.startsWith(t)).map(([, c]) => c));
    const [seule] = debuts;
    return debuts.size === 1 && seule ? seule : null;
  }

  /**
   * Les commandes que ce début peut désigner, la plus probable d'abord : celle dont
   * c'est l'alias, puis celles dont un nom commence ainsi, puis celles qui en parlent.
   */
  suggerer(texte: string, maxi = 7): C[] {
    const t = cle(texte);
    if (!/^[A-Z]/.test(t)) return [];
    const exacte = this.parNom.get(t);
    const rang = (c: C): number => {
      if (c === exacte) return 0;
      if (cle(c.libelle).startsWith(t)) return 1;
      if (c.alias.some((a) => cle(a).startsWith(t))) return 2;
      return t.length >= 3 && cle(`${c.libelle} ${c.aide}`).includes(t) ? 3 : Infinity;
    };
    return this.commandes
      .map((c) => ({ c, r: rang(c) }))
      .filter((x) => x.r < Infinity)
      .sort((a, b) => a.r - b.r)
      .slice(0, maxi)
      .map((x) => x.c);
  }
}
