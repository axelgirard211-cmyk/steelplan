import { describe, expect, it } from 'vitest';
import { optionDe } from '../conversation';
import { Souris, type Glisse, type SurSouris } from '../souris';

/** Une vue réduite à ce que la souris en connaît. */
class FausseVue extends EventTarget {
  getBoundingClientRect(): { left: number; top: number } {
    return { left: 100, top: 50 };
  }
  setPointerCapture(): void {}
}

interface Appui {
  readonly button?: number;
  readonly buttons?: number;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly pointerType?: string;
  readonly isPrimary?: boolean;
}

function essai({ tire = true, double = false } = {}) {
  const vue = new FausseVue();
  const dit: string[] = [];
  const glisse: Glisse = {
    suivre: (x, y) => dit.push(`suit ${x},${y}`),
    lacher: (x, y) => dit.push(`lâche ${x},${y}`),
    abandonner: () => dit.push('abandonne'),
  };
  const sur: SurSouris = {
    occupe: () => false,
    survol: (x, y) => dit.push(`survole ${x},${y}`),
    sortie: () => dit.push('sort'),
    clic: (x, y, t) => dit.push(`clic ${x},${y}${t.maj ? ' maj' : ''}${t.doigt ? ' doigt' : ''}`),
    doubleClic: (x, y) => {
      dit.push(`double ${x},${y}`);
      return double;
    },
    clicDroit: (x, y) => dit.push(`droit ${x},${y}`),
    prend: (x, y) => {
      dit.push(`prend ${x},${y}`);
      return tire ? glisse : null;
    },
    toutCadrer: () => dit.push('tout'),
  };
  const souris = new Souris(vue as unknown as HTMLElement, sur);
  const envoie = (type: string, x: number, y: number, t: number, a: Appui = {}): void => {
    const e = Object.assign(new Event(type), { clientX: 100 + x, clientY: 50 + y, button: 0, buttons: 1, altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, pointerType: 'mouse', isPrimary: true, pointerId: 1, ...a });
    Object.defineProperty(e, 'timeStamp', { value: t });
    vue.dispatchEvent(e);
  };
  const clique = (x: number, y: number, t: number, a: Appui = {}): void => {
    envoie('pointerdown', x, y, t, a);
    envoie('pointerup', x, y, t + 60, { ...a, buttons: 0 });
  };
  return { dit, envoie, clique, souris };
}

describe('ce que fait la main sur la vue', () => {
  it('un clic désigne, là où l’on a appuyé', () => {
    const e = essai();
    e.envoie('pointerdown', 10, 20, 0);
    e.envoie('pointermove', 12, 21, 20);
    e.envoie('pointerup', 12, 21, 60, { buttons: 0, shiftKey: true });
    expect(e.dit).toEqual(['clic 10,20 maj']);
  });

  it('le second de deux clics rapprochés va au double-clic, et n’en fait pas un de plus', () => {
    const e = essai({ double: true });
    e.clique(10, 20, 0);
    e.clique(11, 20, 200);
    expect(e.dit).toEqual(['clic 10,20', 'double 11,20']);
    // Le troisième repart de zéro.
    e.clique(11, 20, 400);
    expect(e.dit.at(-1)).toBe('clic 11,20');
  });

  it('sans rien à faire d’un double-clic, ce sont deux clics', () => {
    const e = essai();
    e.clique(10, 20, 0);
    e.clique(10, 20, 200);
    expect(e.dit).toEqual(['clic 10,20', 'double 10,20', 'clic 10,20']);
    e.dit.length = 0;
    // Trop loin, ou trop tard : deux clics ordinaires.
    e.clique(10, 20, 2000);
    e.clique(60, 20, 2200);
    e.clique(60, 20, 4000);
    expect(e.dit).toEqual(['clic 10,20', 'clic 60,20', 'clic 60,20']);
  });

  it('glisser tire ; Échap lâche sans poser', () => {
    const e = essai();
    e.envoie('pointerdown', 10, 20, 0);
    e.envoie('pointermove', 40, 20, 20);
    e.envoie('pointerup', 50, 20, 60, { buttons: 0 });
    expect(e.dit).toEqual(['prend 10,20', 'suit 40,20', 'lâche 50,20']);
    e.dit.length = 0;
    e.envoie('pointerdown', 10, 20, 1000);
    e.envoie('pointermove', 40, 20, 1020);
    expect(e.souris.abandonner()).toBe(true);
    e.envoie('pointerup', 50, 20, 1060, { buttons: 0 });
    expect(e.dit).toEqual(['prend 10,20', 'suit 40,20', 'abandonne']);
    expect(e.souris.abandonner()).toBe(false);
  });

  it('le bouton droit demande le menu, sauf s’il a déplacé la vue ; Alt la tient', () => {
    const e = essai();
    e.clique(10, 20, 0, { button: 2, buttons: 2 });
    e.envoie('pointerdown', 10, 20, 1000, { button: 2, buttons: 2 });
    e.envoie('pointerup', 90, 20, 1060, { button: 2, buttons: 0 });
    e.clique(10, 20, 2000, { altKey: true });
    expect(e.dit).toEqual(['droit 10,20']);
  });

  it('un second doigt annule le toucher', () => {
    const e = essai();
    e.clique(10, 20, 0, { pointerType: 'touch' });
    e.envoie('pointerdown', 10, 20, 1000, { pointerType: 'touch' });
    e.envoie('pointerdown', 80, 20, 1010, { pointerType: 'touch', isPrimary: false });
    e.envoie('pointerup', 10, 20, 1060, { pointerType: 'touch', buttons: 0 });
    expect(e.dit).toEqual(['clic 10,20 doigt']);
  });

  it('deux clics du milieu montrent tout', () => {
    const e = essai();
    e.clique(10, 20, 0, { button: 1, buttons: 4 });
    e.clique(10, 20, 200, { button: 1, buttons: 4 });
    expect(e.dit).toEqual(['tout']);
  });
});

describe('une option se tape par sa lettre, ou par son nom', () => {
  const options = [
    { mot: 'C', libelle: 'fermer' },
    { mot: 'U', libelle: 'annuler le dernier' },
    { mot: 'H', libelle: 'horizontale' },
    { mot: 'V', libelle: 'haut' },
  ];

  it('en entier ou par son début, s’il n’en désigne qu’une', () => {
    expect(optionDe(options, 'c')).toBe('C');
    expect(optionDe(options, 'Fermer')).toBe('C');
    expect(optionDe(options, 'f')).toBe('C');
    // « h » est la lettre d'une option avant d'être le début de deux noms.
    expect(optionDe(options, 'h')).toBe('H');
    expect(optionDe(options, 'ho')).toBe('H');
    expect(optionDe([{ mot: 'X', libelle: 'haut' }, { mot: 'Y', libelle: 'horizontale' }], 'h')).toBeNull();
    expect(optionDe(options, 'z')).toBeNull();
    expect(optionDe(options, ' ')).toBeNull();
    expect(optionDe(undefined, 'c')).toBeNull();
  });
});
