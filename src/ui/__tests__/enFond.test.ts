import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Reponse, Requete } from '../../core/fil/servir';
import { INTERROMPU, lancer, ouvrirFil, type Avancement } from '../enFond';

/** Un fil factice : il garde les demandes, le test y répond quand il veut. */
class FilFactice {
  static dernier: FilFactice;
  onmessage: ((e: { data: Reponse }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  recues: Requete<number>[] = [];
  arrete = false;
  constructor() {
    FilFactice.dernier = this;
  }
  postMessage(r: Requete<number>): void {
    this.recues.push(r);
  }
  terminate(): void {
    this.arrete = true;
  }
  repondre(r: Reponse): void {
    this.onmessage?.({ data: r });
  }
}

const jamais = (): Promise<never> => Promise.reject(new Error('le calcul sur place ne doit pas être chargé'));
const ouvrir = (): ReturnType<typeof ouvrirFil<number>> => ouvrirFil<number>(() => new FilFactice() as unknown as Worker, jamais);

describe('calcul sur un autre fil', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('rend à chacun sa réponse, même arrivée dans le désordre', async () => {
    vi.stubGlobal('Worker', FilFactice);
    const fil = ouvrir();
    const etapes: Avancement[] = [];
    const a = fil.demander<string>(1, (x) => etapes.push(x));
    const b = fil.demander<string>(2);
    const f = FilFactice.dernier;
    const [ra, rb] = f.recues;
    f.repondre({ rang: ra!.rang, type: 'progres', fait: 1, total: 3, libelle: 'poteaux' });
    f.repondre({ rang: rb!.rang, type: 'fin', resultat: 'deux' });
    f.repondre({ rang: ra!.rang, type: 'fin', resultat: 'un' });
    await expect(a).resolves.toBe('un');
    await expect(b).resolves.toBe('deux');
    expect(etapes).toEqual([{ fait: 1, total: 3, libelle: 'poteaux' }]);
  });

  it('un calcul en échec n’emporte que sa demande', async () => {
    vi.stubGlobal('Worker', FilFactice);
    const fil = ouvrir();
    const a = fil.demander(1);
    const b = fil.demander(2);
    const f = FilFactice.dernier;
    f.repondre({ rang: f.recues[0]!.rang, type: 'erreur', message: 'portée nulle' });
    f.repondre({ rang: f.recues[1]!.rang, type: 'fin', resultat: 5 });
    await expect(a).rejects.toThrow('portée nulle');
    await expect(b).resolves.toBe(5);
  });

  it('interrompre arrête le fil et le dit à qui attendait', async () => {
    vi.stubGlobal('Worker', FilFactice);
    const fil = ouvrir();
    const { resultat, interrompre } = lancer<number, string>(fil, 1);
    interrompre();
    await expect(resultat).rejects.toThrow(INTERROMPU);
    expect(FilFactice.dernier.arrete).toBe(true);
    await expect(fil.demander(2)).rejects.toThrow(INTERROMPU);
  });

  it('un module qui ne se charge pas ne laisse personne attendre', async () => {
    vi.stubGlobal('Worker', FilFactice);
    const fil = ouvrir();
    const a = fil.demander(1);
    FilFactice.dernier.onerror?.({ message: 'réseau coupé' });
    await expect(a).rejects.toThrow('réseau coupé');
  });

  it('sans fil d’exécution, calcule sur place, dans l’ordre', async () => {
    vi.stubGlobal('Worker', undefined);
    const ordre: number[] = [];
    const fil = ouvrirFil<number>(
      () => {
        throw new Error('pas de fil ici');
      },
      async () => (d) => {
        ordre.push(d);
        if (d === 2) throw new Error('deux échoue');
        return d * 10;
      },
    );
    const r = [fil.demander(1), fil.demander(2), fil.demander(3)];
    await expect(r[0]).resolves.toBe(10);
    await expect(r[1]).rejects.toThrow('deux échoue');
    await expect(r[2]).resolves.toBe(30);
    expect(ordre).toEqual([1, 2, 3]);
  });
});
