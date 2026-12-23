import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ListeLaterale } from '../ListeLaterale';
import { Tableau } from '../panels/Tableau';

const rendre = (e: Parameters<typeof renderToStaticMarkup>[0]): string => renderToStaticMarkup(e);

describe('liste latérale', () => {
  const rubriques = [
    { id: 'debit', libelle: 'Liste de débit', compte: 21 },
    { id: 'chiffrage', libelle: 'Chiffrage', compte: 0 },
    { id: 'devis', libelle: 'Devis client' },
  ];

  it('marque la rubrique ouverte, et elle seule', () => {
    const html = rendre(createElement(ListeLaterale, { rubriques, choisie: 'chiffrage', choisir: () => undefined }));
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="true"[^>]*><span>Chiffrage</);
  });

  it('n’affiche un compte que s’il y a quelque chose à compter', () => {
    const html = rendre(createElement(ListeLaterale, { rubriques, choisie: null, choisir: () => undefined }));
    expect(html).toContain('<span class="compte">21</span>');
    expect(html.match(/class="compte"/g)).toHaveLength(1);
    expect(html).not.toContain('aria-current="true"');
  });
});

describe('tableau de nomenclature', () => {
  const html = rendre(
    createElement(Tableau, {
      entetes: ['Colis', 'Profil', 'Repères', 'Masse'],
      lignes: [
        ['1', 'IPE 400', 'PO1A, PO1B, PO1C, PO1D, PO1E, PT1, PT2', '6 823,6 kg'],
        ['2', 'L 100×100×10', 'CV1', '1 097,6 kg'],
      ],
    }),
  );

  it('laisse passer à la ligne une colonne de phrases, pour que le tableau tienne à l’écran', () => {
    // Toute la colonne, en-tête compris : deux cellules d'une même colonne se présentent pareil.
    expect(html.match(/class="texte long"/g)).toHaveLength(3);
    expect(html).toMatch(/class="texte long">PO1A/);
  });

  it('garde d’un tenant un profil et un nombre', () => {
    expect(html).toContain('<td class="texte">L 100×100×10</td>');
    expect(html).toContain('<td>1 097,6 kg</td>');
  });
});
