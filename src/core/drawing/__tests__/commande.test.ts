import { describe, expect, it } from 'vitest';
import type { BoltLine } from '../../bom/index';
import { calepinerProfil, type Coupe } from '../../bom/calepinage';
import { ATELIER_PAR_DEFAUT } from '../../model/atelier';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { fenetreDe } from '../layout';
import type { DrawEntity } from '../scene';
import type { Sheet } from '../sheet';
import { sheetsCalepinage } from '../sheets/calepinage';
import { sheetsCommande } from '../sheets/commande';
import { coinsDe, textesSuperposes } from './textesSuperposes';

const META = DEFAULT_PROJECT.meta;
const n = (k: number, mark: string, longueur: number): Coupe[] =>
  Array.from({ length: k }, () => ({ mark, longueur }));
const calepinage = (profil: string, ...coupes: Coupe[][]) => calepinerProfil(profil, 'S235', coupes.flat(), ATELIER_PAR_DEFAUT);

const textes = (sheets: readonly Sheet[]): Extract<DrawEntity, { kind: 'texte' }>[] =>
  sheets.flatMap((s) => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e] : [])));
/** Ligne d'un tableau : les cellules à la hauteur de celle dont on donne le texte. */
const ligne = (sheets: readonly Sheet[], cellule: string): string[] => {
  const t = textes(sheets);
  const y = t.find((e) => e.texte === cellule)?.at.y;
  return t.filter((e) => e.at.y === y).sort((a, b) => a.at.x - b.at.x).map((e) => e.texte);
};

const boulon = (designation: string, usage: string, count: number): BoltLine => ({
  designation,
  piece: 'boulon',
  diameter: 12,
  cls: '8.8',
  length: 40,
  grip: 20,
  count,
  usage,
  massUnit: 0.06,
  massTotal: 0.06 * count,
});

describe('commande matière — ce que lit l’acheteur', () => {
  it('compte les pièces de CHAQUE longueur, et non leur total sur deux longueurs', () => {
    // « 6 × (6270, 6722) » ne disait pas combien commander de chacune.
    const s = sheetsCommande([calepinage('IPE 240', n(4, 'PT1', 6270), n(2, 'PT2', 6722))], [], [], 0, META);
    expect(ligne(s, 'IPE 240')).toContain('2 × 6722 + 4 × 6270');
  });

  it('range la longueur à recouper avec les pièces à longueur, et non avec les barres du commerce', () => {
    const s = sheetsCommande([calepinage('L 80x80x8', n(16, 'EQ1', 120))], [], [], 0, META);
    expect(ligne(s, 'L 80x80x8').slice(2, 4)).toEqual(['—', '1 × 2000 à recouper']);
  });

  it('nomme les jarrets que leur profil ne peut pas donner : ils ne sont pas dans la commande', () => {
    const sans = textes(sheetsCommande([], [], [], 0, META)).map((e) => e.texte);
    expect(sans.filter((t) => /jarret/i.test(t))).toEqual([]);
    const avec = sheetsCommande([], [], [], 0, META, [{ mark: 'JA1', nombre: 12, profil: 'IPE 360' }, { mark: 'JA2', nombre: 1, profil: 'IPE 360' }]);
    expect(textes(avec).map((e) => e.texte)).toContain('Non commandés, plus hauts que leur profil et à reconstituer en tôle : 12 jarrets JA1 (IPE 360) ; 1 jarret JA2 (IPE 360)');
  });

  it('commande un boulon en une ligne, quel que soit le nombre de ses emplois', () => {
    // 90 + 91 = 181 boulons, + 5 % = 190,05 : 191. Ligne par ligne, on en commandait 95 + 96 sans le voir.
    const bolts = [boulon('M12×40 8.8', 'attaches de pannes', 90), boulon('M12×45 8.8', 'attaches de lisses', 160), boulon('M12×40 8.8', 'attaches de lisses', 91)];
    const s = sheetsCommande([], [], bolts, 0, META);
    expect(textes(s).filter((e) => e.texte === 'M12×40 8.8')).toHaveLength(1);
    expect(ligne(s, 'M12×40 8.8')).toEqual(['M12×40 8.8', 'attaches de pannes, attaches de lisses', '181', '191']);
    expect(ligne(s, 'M12×45 8.8').slice(2)).toEqual(['160', '168']);
  });
});

describe('calepinage de débit — ce que lit le scieur', () => {
  it('légende une suite de pièces courtes d’une seule étiquette, longueur comprise', () => {
    // Douze « CO1 » se superposaient au-dessus de la barre, sans leur longueur.
    const s = sheetsCalepinage([calepinage('IPE 360', n(1, 'TR1', 9809), n(12, 'CO1', 126))], { meta: META });
    const t = textes(s).map((e) => e.texte);
    expect(t).toContain('12 × CO1 · 126');
    expect(t).not.toContain('CO1');
    expect(t).toContain('TR1 · 9809');
  });

  it('dit qu’une longueur se commande sur mesure, en mètres à virgule', () => {
    const s = sheetsCalepinage([calepinage('IPE 500', n(18, 'CO1', 150))], { meta: META });
    expect(textes(s).map((e) => e.texte)).toContain('× 1 — longueur de 2,8 m');
  });

  it('montre deux jarrets tête-bêche dans leur longueur : leur nom, et la coupe qui les sépare', () => {
    const jarrets = (k: number, longueur: number, nombre: 1 | 2): Coupe[] => Array.from({ length: k }, () => ({ mark: 'JA1', longueur, jarrets: nombre }));
    // Au large, l'étiquette se lit dans la barre ; à l'étroit, au-dessus, une fois pour la suite.
    const large = sheetsCalepinage([calepinage('IPE 360', n(1, 'TR1', 9845), jarrets(1, 1588, 2))], { meta: META });
    const serre = sheetsCalepinage([calepinage('IPE 360', n(1, 'TR1', 9845), jarrets(3, 600, 2))], { meta: META });
    expect(textes(large).map((e) => e.texte)).toContain('2 JA1 tête-bêche · 1588');
    expect(textes(serre).map((e) => e.texte)).toContain('3 × 2 JA1 tête-bêche · 600');
    // La coupe biaise de chaque paire : d'une semelle à l'autre, d'un bout à l'autre de la longueur.
    const biaises = (sheets: readonly Sheet[]) =>
      sheets.flatMap((s) => s.scene.entities.flatMap((e) => (e.kind === 'ligne' && e.layer === 'contour-fin' && e.a.x !== e.b.x && e.a.y !== e.b.y ? [e] : [])));
    expect(biaises(serre)).toHaveLength(3);
    for (const e of biaises(serre)) expect(Math.abs(e.b.y - e.a.y)).toBeCloseTo(6, 6);
    // Un jarret seul garde son nom de pièce.
    const seul = sheetsCalepinage([calepinage('IPE 360', n(1, 'TR1', 9845), jarrets(1, 1588, 1))], { meta: META });
    expect(textes(seul).map((e) => e.texte)).toContain('JA1 · 1588');
  });

  it('débite repère par repère les pièces de même longueur, et réunit les barres pareilles', () => {
    // ⚠ Mêlées, elles donnaient autant d'étiquettes que de pièces, et chaque barre passait pour un schéma.
    const melees = Array.from({ length: 160 }, (_, i): Coupe => ({ mark: i % 2 === 0 ? 'AT2' : 'AT1', longueur: 120 }));
    const c = calepinage('L 100x100x10', melees);
    expect(c.schemas.map((x) => x.coupes.map((q) => q.mark).join(' '))).toEqual([
      ...[[80, 17], [0, 63]].map(([un, deux]) => [...Array(un as number).fill('AT1'), ...Array(deux as number).fill('AT2')].join(' ')),
    ]);
    const t = textes(sheetsCalepinage([c], { meta: META })).map((e) => e.texte);
    expect(t).toEqual(expect.arrayContaining(['80 × AT1 · 120', '17 × AT2 · 120', '63 × AT2 · 120']));
    // Deux barres de la même suite n'en font qu'une, à débiter deux fois.
    expect(calepinage('L 100x100x10', n(97, 'AT2', 120), n(97, 'AT2', 120)).schemas.map((x) => x.nombre)).toEqual([2]);
  });

  it('range sur plusieurs lignes les étiquettes de pièces toutes différentes, sans sortir de la feuille', () => {
    const s = sheetsCalepinage([calepinage('L 100x100x10', ...Array.from({ length: 90 }, (_, i) => n(1, `AT${i + 1}`, 120)))], { meta: META });
    const etiquettes = textes(s).filter((e) => /^AT\d+ · 120$/.test(e.texte));
    expect(etiquettes.map((e) => e.texte)).toEqual(Array.from({ length: 90 }, (_, i) => `AT${i + 1} · 120`));
    // De gauche à droite, puis à la ligne : l'ordre où elles sortent de la barre.
    const [xs, ys] = [etiquettes.map((e) => e.at.x), etiquettes.map((e) => e.at.y)];
    expect(ys.every((y, i) => i === 0 || y < ys[i - 1]! || (y === ys[i - 1] && xs[i]! > xs[i - 1]!))).toBe(true);
    expect(new Set(ys).size).toBeGreaterThan(1);
    const droite = fenetreDe('A3').max.x;
    expect(etiquettes.every((e) => Math.max(...coinsDe(e).map((q) => q.x)) <= droite)).toBe(true);
    expect(s.flatMap((x) => textesSuperposes(x))).toEqual([]);
  });

  it('coupe en fin de ligne, entre deux pièces, une longue commande à longueur', () => {
    const s = sheetsCalepinage([calepinage('IPE 160', ...Array.from({ length: 40 }, (_, i) => n(1, `PA${i + 1}`, 6000)))], { meta: META });
    const l = textes(s).filter((e) => e.gras && e.texte.includes('× 6000 mm'));
    expect(l.length).toBeGreaterThan(1);
    expect(l.map((e) => e.texte).join(' ')).toBe(`À commander à longueur : ${Array.from({ length: 40 }, (_, i) => `1 × PA${i + 1} × 6000 mm`).join(' ; ')}`);
    expect(l.every((e) => /mm( ;)?$/.test(e.texte) && Math.max(...coinsDe(e).map((q) => q.x)) <= fenetreDe('A3').max.x)).toBe(true);
  });

  it('annonce « à longueur » le profil dont aucune barre du commerce ne se débite', () => {
    const s = sheetsCalepinage([calepinage('IPE 160', n(75, 'PA1', 6000))], { meta: META });
    expect(textes(s).map((e) => e.texte.replace(/\s/g, ' '))).toContain('à longueur — 7 110 kg commandés — chute 0,0 %');
  });
});
