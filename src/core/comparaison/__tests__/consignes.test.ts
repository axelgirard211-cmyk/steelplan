import { describe, expect, it } from 'vitest';
import { fenetreDe } from '../../drawing/layout';
import { largeurTexte } from '../../drawing/metriques';
import { sheetsModification } from '../../drawing/sheets/modification';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { consignes, resumer } from '../consignes';
import { changementsToCsv } from '../csv';
import { changements } from '../changements';

const D = DEFAULT_PROJECT;
const platine: ProjectParams = {
  ...D,
  connections: { ...D.connections, columnBase: { ...D.connections.columnBase, thickness: 30 } },
};
const pannes: ProjectParams = { ...D, secondary: { ...D.secondary, purlins: { ...D.secondary.purlins, spacing: 1500 } } };
const cP = changements(D, platine);
const kP = consignes(cP.pieces);
const cN = changements(D, pannes);
const kN = consignes(cN.pieces);

describe('consignes d’atelier', () => {
  it('range la platine épaissie à refaire, et le poteau à reprendre à la soudure', () => {
    expect(kP.aFabriquer.length).toBeGreaterThan(0);
    for (const x of kP.aFabriquer) expect(x.quoi).toContain('épaisseur 25 → 30 mm (+5)');
    expect(kP.aReprendre.map((x) => x.designation)).toContain('Poteau');
    // Autant de platines en trop que de platines à refaire : celles déjà débitées ne servent plus.
    const n = (l: readonly { nombre: number }[]): number => l.reduce((s, x) => s + x.nombre, 0);
    expect(n(kP.enTrop)).toBe(n(kP.aFabriquer));
  });

  it('retrouve le compte des pièces : gardées, faites, écartées', () => {
    for (const [c, k] of [[cP, kP], [cN, kN]] as const) {
      const depart = c.pieces.pieces.reduce((s, x) => s + (x.avant?.quantite ?? 0), 0);
      const arrivee = c.pieces.pieces.reduce((s, x) => s + (x.apres?.quantite ?? 0), 0);
      const faites = k.aFabriquer.reduce((s, x) => s + x.nombre, 0);
      const enTrop = k.enTrop.reduce((s, x) => s + x.nombre, 0);
      expect(depart - enTrop + faites).toBe(arrivee);
    }
  });

  it('résume en une phrase, et dit franchement quand rien ne change', () => {
    expect(resumer(cN, kN)).toMatch(/^\d+ repères? à fabriquer \(\d+ pièces, [\d  ]+ kg\).* planches à réémettre sur \d+\.$/);
    const rien = changements(D, D);
    expect(resumer(rien, consignes(rien.pieces))).toBe('Rien ne change : ni pièce, ni planche.');
  });

  it('écrit une ligne de CSV par geste, au format français', () => {
    const csv = changementsToCsv(cP, kP);
    const lignes = csv.trim().split('\r\n');
    expect(lignes[0]).toContain('Geste;Repère;Désignation');
    expect(lignes.length).toBe(
      1 + cP.parametres.length + kP.aFabriquer.length + kP.aReprendre.length + kP.aRenumeroter.length + kP.enTrop.length + cP.pieces.boulonnerie.length + cP.planches.planches.length,
    );
    expect(csv).toMatch(/À fabriquer;[^;]+;[^;]+;[^;]+;\d+;\d+,\d;/);
  });
});

describe('fiche de modification', () => {
  const planches = sheetsModification(cN, kN, 'l’indice A', 'l’état en cours', D.meta);
  const textes = planches.flatMap((s) => s.scene.entities.filter((e) => e.kind === 'texte'));

  it('porte chaque pièce à lancer et chaque planche à remplacer', () => {
    const ecrits = new Set(textes.map((t) => t.texte));
    for (const x of kN.aFabriquer) expect(ecrits).toContain(x.repere);
    // Un titre long se plie sur deux lignes : on compare mot à mot.
    const mots = new Set([...ecrits].flatMap((t) => t.split(' ')));
    for (const x of cN.planches.planches) for (const m of x.titre.split(' ')) expect(mots, x.titre).toContain(m);
    expect([...ecrits].some((t) => t.includes('§'))).toBe(false);
  });

  it('ne laisse aucun texte sortir de la fenêtre ni passer sous le cartouche', () => {
    const f = fenetreDe('A3');
    for (const t of textes.filter((x) => x.layer !== 'cartouche')) {
      const l = largeurTexte(t.texte, t.hauteur, t.gras);
      const x0 = t.ancrage === 'droite' ? t.at.x - l : t.at.x;
      expect(x0, t.texte).toBeGreaterThanOrEqual(f.min.x - 0.1);
      expect(x0 + l, t.texte).toBeLessThanOrEqual(f.max.x + 0.1);
      expect(t.at.y, t.texte).toBeGreaterThanOrEqual(f.min.y - 0.1);
    }
  });
});
