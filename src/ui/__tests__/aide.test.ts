import { describe, expect, it } from 'vitest';
import { aideDuChamp, NB_AIDES } from '../aide';

describe('aide des paramètres', () => {
  it('explique les paramètres techniques', () => {
    expect(NB_AIDES).toBeGreaterThan(60);
    expect(aideDuChamp('Platine traverse–poteau — pince', 'pince', 'Assemblages')).toMatch(/1,2 d0/);
    expect(aideDuChamp('Classe d’exécution', 'Classe d’exécution', 'Atelier')).toMatch(/EN 1090-2/);
  });

  it('départage les homonymes par leur fiche', () => {
    // « Traverses » : un profil dans le portique, une limite de flèche dans les charges.
    expect(aideDuChamp('Traverses', 'Traverses', 'Charges et critères')).toMatch(/Flèche/);
    expect(aideDuChamp('Traverses', 'Traverses', 'Portique')).toBeNull();
    expect(aideDuChamp('Pannes', 'Pannes', 'Ossature secondaire')).toMatch(/couverture/);
    expect(aideDuChamp('Pannes', 'Pannes', 'Charges et critères')).toMatch(/Flèche/);
  });

  it('préfère l’aide du libellé complet à celle de la seule ligne', () => {
    const pannes = aideDuChamp('Pannes — entraxe demandé', 'entraxe demandé', 'Ossature secondaire');
    const lisses = aideDuChamp('Lisses de bardage — entraxe demandé', 'entraxe demandé', 'Ossature secondaire');
    expect(pannes).toMatch(/rampant/);
    expect(lisses).not.toBe(pannes);
  });

  it('dit entre quoi se mesurent la portée et la hauteur à l’égout : des axes, comme sur les plans', () => {
    // ⚠ Elle annonçait des nus extérieurs : le bâtiment fait une hauteur de poteau de plus.
    expect(aideDuChamp('Portée', 'Portée', 'Trame — paramètres')).toMatch(/d’axe en axe/);
    expect(aideDuChamp('Hauteur à l’égout', 'Hauteur à l’égout', 'Trame — paramètres')).toMatch(/axes/);
  });

  it('explique les réglages propres à une ferme, au pignon et aux fondations', () => {
    expect(aideDuChamp('Portée par — entrait droit', 'entrait droit', 'Toiture')).toMatch(/remonte/);
    expect(aideDuChamp('Portée par — hauteur au faîtage', 'hauteur au faîtage', 'Toiture')).toMatch(/membrures/);
    expect(aideDuChamp('Poteaux de pignon distincts', 'Poteaux de pignon distincts', 'Portique')).toMatch(/rive/);
    expect(aideDuChamp('Potelets de pignon — nombre par pignon', 'nombre par pignon', 'Ossature secondaire')).toMatch(/pair/);
    expect(aideDuChamp('Pied de poteau — béton de la fondation', 'béton de la fondation', 'Assemblages')).toMatch(/pression/);
    expect(aideDuChamp('Traverse en deux tronçons', 'Traverse en deux tronçons', 'Assemblages')).toMatch(/platines/);
    expect(aideDuChamp('Traverse en deux tronçons — place du joint', 'place du joint', 'Assemblages')).toMatch(/égout/);
  });

  it('ne dit rien d’un champ qu’elle ne connaît pas', () => {
    expect(aideDuChamp('Client', 'Client', 'Cartouche et indices')).toBeNull();
  });
});
