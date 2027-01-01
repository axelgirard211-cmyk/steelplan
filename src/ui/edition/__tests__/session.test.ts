import { describe, expect, it } from 'vitest';
import { v3 } from '../../../core/math/vec3';
import { RANGEES } from '../outils';
import { COMMANDES, REPERTOIRE } from '../commandes/index';
import { AVEC_ICONE } from '../../dao/icones';
import { enPhrase } from '../../format';
import { essai } from './essai';
import { ajoutees, auRepos, avecUneBarre } from './relire';

describe('barre d’outils', () => {
  it('montre toutes les commandes qui attendent quelque chose, une fois, avec leur icône', () => {
    const noms = RANGEES.flatMap((r) => r.noms);
    expect(new Set(noms).size).toBe(noms.length);
    for (const c of COMMANDES) if (!c.discrete) expect(noms, c.nom).toContain(c.nom);
    for (const n of noms) {
      expect(COMMANDES.some((c) => c.nom === n), n).toBe(true);
      expect(AVEC_ICONE.has(n), `icône de ${n}`).toBe(true);
    }
  });
});

describe('suggestions', () => {
  const noms = (t: string): string[] => REPERTOIRE.suggerer(t).map((c) => c.nom);

  it('met d’abord la commande dont on a tapé l’alias, puis celles qui commencent ainsi', () => {
    expect(noms('d')[0]).toBe('deplacer');
    expect(noms('d')).toContain('decaler');
    expect(noms('co')[0]).toBe('copier');
    expect(noms('Étir')[0]).toBe('etirer');
  });

  it('retrouve une commande par ce qu’elle fait', () => {
    expect(noms('boulon')).toContain('percer');
    expect(noms('cordon')).toContain('souder');
  });

  it('se tait devant une cote', () => {
    for (const t of ['', '3', '@200,0', '-15', '?']) expect(noms(t), t).toEqual([]);
  });
});

describe('session', () => {
  it('un autre projet s’ouvre : tout ce qui tenait au premier est oublié, sauf les réglages', () => {
    const e = avecUneBarre();
    e.s.regler({ profil: 'HEA 160' });
    e.s.choisir(['2-PG']);
    e.s.copierAuPressePapiers();
    e.s.choisir(['LIBRE-L1']);
    e.tape('D', '0,0,0');
    let fois = 0;
    e.s.ecouter(() => (fois += 1));
    e.s.vider();
    expect(fois).toBe(1);
    expect(e.s.lire()).toMatchObject({ selection: [], commande: null, demande: null, journal: [], planFixe: null });
    expect(e.s.pressePapiers()).toBeNull();
    expect(e.s.precedente()).toEqual([]);
    expect(e.s.reglages().profil).toBe('HEA 160');
  });

  it('Ctrl+Z reprend le dernier point d’un tracé, puis défait la dernière modification', () => {
    const e = essai();
    e.tape('B', '0,-5000,0', '@3000,0,0', '@0,-3000,0');
    expect(ajoutees(e)).toHaveLength(2);
    e.s.revenir();
    expect(ajoutees(e)).toHaveLength(1);
    expect(e.s.lire().commande).toBe('Barre');
    e.tape('');
    auRepos(e);
    e.s.revenir();
    expect(ajoutees(e)).toHaveLength(0);
  });

  it('Ctrl+Z au milieu d’une commande la quitte, et défait ce qui précédait', () => {
    const e = avecUneBarre();
    e.s.choisir(['LIBRE-L1']);
    e.tape('D', '0,0,0');
    e.s.revenir();
    auRepos(e);
    expect(ajoutees(e)).toHaveLength(0);
  });

  it('note chaque modification au journal, même faite d’un clic', () => {
    const e = essai();
    e.tape('B');
    e.clic(v3(0, -5000, 0));
    e.clic(v3(4000, -5000, 0));
    e.tape('');
    expect(e.s.lire().journal).toEqual(['✓ Tracer IPE 200']);
    e.s.annuler();
    expect(e.s.lire().journal.at(-1)).toBe('Annulé : Tracer IPE 200.');
  });

  it('dit ce qu’une modification a défait, sans noyer le journal', () => {
    const remarques = (...ids: string[]): string[] => {
      const e = essai();
      e.s.choisir(ids);
      e.tape('D', '0,0,0', '@0,0,700');
      return e.s.lire().journal.filter((l) => l.startsWith('⚠'));
    };
    // Un poteau levé quitte sa traverse et sa console : deux phrases, en entier.
    const un = remarques('2-PG');
    expect(un).toHaveLength(2);
    for (const x of un) expect(x).toMatch(/^⚠ Le poteau .* ne se rejoignent plus/);
    // Quatre poteaux : deux phrases, et le compte des autres.
    const quatre = remarques('2-PG', '2-PD', '3-PG', '3-PD');
    expect(quatre).toHaveLength(3);
    expect(quatre[2]).toBe('⚠ Et 6 autres remarques, dans la liste des retouches.');
  });

  it('une remarque se lit comme une phrase, sans toucher aux repères', () => {
    expect(enPhrase('la pièce 2-PG n’existe plus.')).toBe('La pièce 2-PG n’existe plus.');
    expect(enPhrase('éclisse seule')).toBe('Éclisse seule.');
    expect(enPhrase('2-PG : barre retirée')).toBe('2-PG : barre retirée.');
  });

  it('la vue ne se redessine qu’une fois par commande, si riche soit-elle', () => {
    const e = essai();
    e.s.choisir(['2-PG']);
    e.tape('CO', '0,0,0');
    let fois = 0;
    e.s.ecouter(() => (fois += 1));
    e.clic(v3(0, -3000, 0));
    expect(fois).toBe(1);
  });
});
