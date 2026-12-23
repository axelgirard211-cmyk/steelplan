import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rythme } from '../rythme';

/**
 * ⚠ La carte graphique ne doit travailler que lorsqu'il y a quelque chose à voir :
 * une boucle oubliée ne se remarque pas à l'écran, mais au ventilateur.
 */
describe('rythme des images', () => {
  let trames: ((t: number) => void)[] = [];
  let t = 0;
  let fait: string[] = [];
  let mouvements = 0;
  let passes = 0;
  let duree = 16;

  beforeEach(() => {
    vi.useFakeTimers();
    [trames, t, fait, mouvements, passes, duree] = [[], 0, [], 0, 0, 16];
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => trames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => (trames = []));
    vi.stubGlobal('window', { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const creer = (capable = true): Rythme =>
    new Rythme(
      {
        avancer: () => mouvements-- > 0,
        dessiner: () => fait.push('vive'),
        commencer: () => fait.push('commencer'),
        affiner: () => {
          fait.push('fine');
          return ++passes % 5 === 0;
        },
        presenter: () => fait.push('presenter'),
      },
      capable,
    );
  /** Laisse passer le temps, image par image, jusqu'à ce que plus rien ne bouge. */
  const vivre = (): string[] => {
    for (let k = 0; k < 200; k++) {
      const [f] = trames.splice(0, 1);
      t += duree;
      vi.advanceTimersByTime(duree);
      f?.(t);
    }
    return fait.splice(0);
  };

  it('ne dessine rien tant qu’on ne demande rien', () => {
    creer();
    expect(vivre()).toEqual([]);
  });

  it('dessine, attend le calme, affine, puis se tait', () => {
    creer().demander();
    expect(vivre()).toEqual(['vive', 'vive', 'commencer', 'fine', 'fine', 'fine', 'fine', 'fine']);
    expect(vivre()).toEqual([]);
  });

  it('suit un mouvement jusqu’au bout avant d’affiner', () => {
    mouvements = 3;
    creer().demander();
    const suite = vivre();
    expect(suite.slice(0, 5)).toEqual(['vive', 'vive', 'vive', 'vive', 'vive']);
    expect(suite.slice(5)).toEqual(['commencer', 'fine', 'fine', 'fine', 'fine', 'fine']);
  });

  it('au survol, repose l’image affinée sans la refaire', () => {
    const r = creer();
    r.demander();
    vivre();
    r.demanderCalque();
    expect(vivre()).toEqual(['presenter']);
  });

  it('renonce à affiner sur une machine trop lente, et n’essaie pas sans la carte qu’il faut', () => {
    duree = 200;
    const lent = creer();
    lent.demander();
    expect(vivre().at(-1)).toBe('vive');
    lent.demander();
    expect(vivre()).toEqual(['vive']);
    duree = 16;
    creer(false).demander();
    expect(vivre()).toEqual(['vive']);
  });

  it('ne dessine plus après l’arrêt', () => {
    const r = creer();
    r.demander();
    r.arreter();
    r.demander();
    expect(vivre()).toEqual([]);
  });
});
