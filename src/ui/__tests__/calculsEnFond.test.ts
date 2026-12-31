import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Demande } from '../../core/fil/calculs';
import type { Reponse, Requete } from '../../core/fil/servir';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import { calculerDeFront } from '../calculsEnFond';

/** Des fils factices : le test répond à chacun quand il veut. */
class FilFactice {
  static tous: FilFactice[] = [];
  onmessage: ((e: { data: Reponse }) => void) | null = null;
  recues: Requete<Demande>[] = [];
  arrete = false;
  constructor() {
    FilFactice.tous.push(this);
  }
  postMessage(r: Requete<Demande>): void {
    this.recues.push(r);
  }
  terminate(): void {
    this.arrete = true;
  }
  /** Répond à sa dernière demande. */
  async rendre(resultat: unknown): Promise<void> {
    this.onmessage?.({ data: { rang: this.recues[this.recues.length - 1]!.rang, type: 'fin', resultat } });
    await new Promise((ok) => setTimeout(ok, 0));
  }
}

const projet = DEFAULT_PROJECT;
const entrees = (['juste', 'nuance', 'pieds', 'pannes'] as const).map((id) => ({ projet, id }));

describe('plusieurs calculs de front', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FilFactice.tous = [];
  });

  it('les distribue aux fils et les rend dans l’ordre demandé', async () => {
    vi.stubGlobal('Worker', FilFactice);
    const rendus: [number, unknown][] = [];
    const { fini } = calculerDeFront('variante', entrees, { progres: () => undefined, fini: (rang, issue) => rendus.push([rang, issue]) }, 2);
    const [a, b] = FilFactice.tous as [FilFactice, FilFactice];
    expect(FilFactice.tous).toHaveLength(2);
    // Le second finit le premier : il prend la suite, et son résultat attend son tour.
    await b.rendre('nuance');
    expect(rendus).toEqual([]);
    expect(b.recues.map((r) => (r.demande as { id: string }).id)).toEqual(['nuance', 'pieds']);
    await a.rendre('juste');
    expect(rendus).toEqual([
      [0, { resultat: 'juste' }],
      [1, { resultat: 'nuance' }],
    ]);
    await b.rendre('pieds');
    await a.rendre('pannes');
    await fini;
    expect(rendus.map(([rang]) => rang)).toEqual([0, 1, 2, 3]);
    expect(FilFactice.tous.every((f) => f.arrete)).toBe(true);
  });

  it('une variante en échec le dit et n’arrête pas les autres', async () => {
    vi.stubGlobal('Worker', FilFactice);
    const rendus: unknown[] = [];
    const { fini } = calculerDeFront('variante', entrees.slice(0, 2), { progres: () => undefined, fini: (_, issue) => rendus.push(issue) }, 1);
    const a = FilFactice.tous[0] as FilFactice;
    a.onmessage?.({ data: { rang: a.recues[0]!.rang, type: 'erreur', message: 'portée nulle' } });
    await new Promise((ok) => setTimeout(ok, 0));
    await a.rendre('nuance');
    await fini;
    expect(rendus).toEqual([{ erreur: 'portée nulle' }, { resultat: 'nuance' }]);
  });

  it('interrompre arrête tous les fils et ne rend plus rien', async () => {
    vi.stubGlobal('Worker', FilFactice);
    const rendus: unknown[] = [];
    const { fini, interrompre } = calculerDeFront('variante', entrees, { progres: () => undefined, fini: (_, issue) => rendus.push(issue) }, 3);
    interrompre();
    await fini;
    expect(rendus).toEqual([]);
    expect(FilFactice.tous.every((f) => f.arrete)).toBe(true);
  });
});
