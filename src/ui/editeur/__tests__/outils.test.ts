import { describe, expect, it } from 'vitest';
import { AVEC_ICONE } from '../../dao/icones';
import { COMMANDES, REPERTOIRE } from '../commandes/index';
import { MENU, RANGEES } from '../outils';

describe('les outils de l’éditeur de planches', () => {
  const boutons = RANGEES.flatMap((r) => r.noms);

  it('chaque commande a son bouton, une fois ; des discrètes, seules annuler et rétablir en ont un', () => {
    expect(new Set(boutons).size).toBe(boutons.length);
    const attendus = [...COMMANDES.filter((c) => !c.discrete).map((c) => c.nom), 'annuler', 'retablir'];
    expect([...boutons].sort()).toEqual(attendus.sort());
  });

  it('chaque bouton a son dessin', () => {
    expect(boutons.filter((nom) => !AVEC_ICONE.has(nom))).toEqual([]);
  });

  it('le menu du clic droit ne propose que des commandes qui existent', () => {
    for (const l of [...MENU.surLaSelection, ...MENU.dansLeVide]) for (const nom of l) expect(REPERTOIRE.commande(nom).nom).toBe(nom);
  });
});
