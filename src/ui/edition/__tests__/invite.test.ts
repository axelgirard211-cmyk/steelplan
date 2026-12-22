import { describe, expect, it } from 'vitest';
import { COMMANDES } from '../commandes/index';
import { lireInvite } from '../../dao/invite';
import { essai } from './essai';

describe('invite d’une commande', () => {
  it('se découpe en un nom, une question, et ce que fait Entrée', () => {
    expect(lireInvite('Copier — point de destination, ou distance [Entrée pour finir]')).toEqual({ nom: 'Copier', question: 'Point de destination, ou distance', entree: 'finir' });
    expect(lireInvite('Plan de travail — point par où il passe [Entrée : l’origine]')).toEqual({ nom: 'Plan de travail', question: 'Point par où il passe', entree: 'l’origine' });
    expect(lireInvite('Déplacer — point de base')).toEqual({ nom: 'Déplacer', question: 'Point de base', entree: null });
    expect(lireInvite('Poignée')).toEqual({ nom: 'Poignée', question: '', entree: null });
  });

  it('chaque commande en pose une que l’écran sait lire', () => {
    for (const c of COMMANDES) {
      const e = essai();
      e.s.choisir(['2-PG']);
      e.s.lancer(c.nom);
      const { demande } = e.s.lire();
      if (!demande) continue;
      const i = lireInvite(demande.invite);
      expect(i.nom, demande.invite).not.toBe('');
      // Sans question, l'invite est un choix : ce sont ses boutons qui la posent.
      if (i.question === '') expect(demande.options?.length, demande.invite).toBeGreaterThan(1);
      expect(`${i.nom}${i.question}`, demande.invite).not.toMatch(/\[|\]|undefined|NaN/);
    }
  });
});
