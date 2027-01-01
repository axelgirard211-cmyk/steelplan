import { describe, expect, it } from 'vitest';
import { plancheAVues } from '../../../core/drawing/__tests__/plancheAVues';
import { appliquerRetouches, type RetouchesDePlanche } from '../../../core/drawing/retouches';
import { pt, type DrawEntity } from '../../../core/drawing/scene';
import type { Sheet } from '../../../core/drawing/sheet';
import { deserializeProject, serializeProject } from '../../../core/io/serialize';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { sheetToSvg } from '../../../render2d/svgString';
import { COMMANDES, type Visee2d } from '../commandes/index';
import { poigneesDesObjets, solidaires } from '../commandes/poignees';
import { viseeDe } from '../viser';
import { cadre, essai, feuille, ligne, mot, rond, type Essai } from './essai';

/**
 * LES COMMANDES DES PLANCHES, MENÉES AU HASARD — la même main que sur le modèle
 * (`edition/__tests__/hasard.test.ts`) : des clics n'importe où, des réponses sans
 * rapport, des objets déjà retouchés que l'on reprend. ⚠ Tiré d'une graine : un échec
 * se rejoue à l'identique.
 */
function alea(graine: number): () => number {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOMS = COMMANDES.filter((c) => !['annuler', 'retablir', 'tout', 'zoom'].includes(c.nom)).map((c) => c.nom);
const SAISIES = ['', '', '', '500', '12', '90', '-30', '3', '@0,300', '@250,0', '100,200', '#200,150', 'O', 'N', 'C', 'P', 'H', 'V', 'A', 'R', 'D', 'T', 'U', '2P', '200x300', '20', '0', 'DE', 'M2', '2 × <>', 'P12', '1000<30', 'x200'];

/** Un dessin où il y a de tout, trois choses à chaque point. */
function dessin(): DrawEntity[] {
  const fond: DrawEntity = { kind: 'remplissage', contour: [pt(118, 98), pt(136, 98), pt(136, 104), pt(118, 104)], trous: [], gris: 1, layer: 'reperage' };
  return [
    cadre(100, 100, 160, 130),
    cadre(110, 110, 150, 120, 'cachee'),
    rond(130, 115, 4),
    rond(105, 105, 1),
    ligne(90, 115, 170, 115, 'axe'),
    ligne(130, 90, 130, 140, 'axe'),
    ligne(100, 130, 160, 100),
    ligne(160, 130, 200, 130),
    ligne(200, 130, 200, 100),
    { kind: 'arc', c: pt(200, 100), r: 12, a0: 0, a1: Math.PI / 2, layer: 'contour-fin' },
    { kind: 'polyligne', points: [pt(60, 60), pt(80, 60), pt(80, 90), pt(95, 95)], fermee: false, layer: 'contour' },
    { kind: 'hachure', contour: [pt(60, 100), pt(80, 100), pt(80, 120)], trous: [], pas: 2, angle: 45, layer: 'hachure' },
    fond,
    mot(120, 100, 'P12', 'reperage'),
    mot(60, 130, 'Nota : perçage Ø22'),
  ];
}

function mener(graine: number, combien: number): { readonly e: Essai; readonly trace: string[] } {
  const r = alea(graine * 7919);
  const un = <T,>(l: readonly T[]): T => l[Math.floor(r() * l.length)] as T;
  const planches: readonly Sheet[] = [feuille(dessin(), 20, 'un'), feuille([cadre(20, 20, 60, 40)], 5, 'deux'), plancheAVues('trois')];
  const e = essai(un(planches));
  const trace: string[] = [];
  /** Un pointeur mené là, vu comme l'écran le verrait. */
  const vise = (): Visee2d => {
    const x = e.planche().objets;
    const p = x.length > 0 && r() < 0.8 ? un(poigneesDesObjets(e.planche(), [un(x).cle]).map((q) => q.p)) ?? pt(100, 100) : pt(r() * 420, r() * 297);
    const pres = pt(p.x + (r() - 0.5) * 2, p.y + (r() - 0.5) * 2);
    const { demande, ortho, accrochage } = e.s.lire();
    return viseeDe(e.planche(), demande, { p: pres, k: 0.2, doigt: r() < 0.1, maj: r() < 0.1, verrou: null }, { ortho, accrochage });
  };
  for (let i = 0; i < combien; i++) {
    if (r() < 0.12) e.s.ouvrir(un(planches));
    const { objets } = e.planche();
    e.s.choisir(Array.from({ length: Math.floor(r() * 4) }, () => (objets.length > 0 ? un(objets).cle : '')));
    if (r() < 0.1) e.s.copierAuPressePapiers();
    if (r() < 0.1) e.s.basculerOrtho();
    const poignees = r() < 0.15 ? poigneesDesObjets(e.planche(), e.s.selection()) : [];
    const c = un(NOMS);
    trace.push(poignees.length > 0 ? 'poignée' : c);
    if (poignees.length > 0) e.s.attraper(solidaires(un(poignees), poignees));
    else e.s.lancer(c);
    const avant = e.depot.faites().length;
    for (let k = 0; k < 14; k++) {
      const { demande } = e.s.lire();
      if (!demande) break;
      const v = vise();
      e.s.viser(v);
      montrable(demande.apercu?.(v, 'mot'), trace.join(' > '));
      if (demande.attend === 'fenetre' && r() < 0.6) e.fenetre(v.brut.x, v.brut.y, v.brut.x + (r() - 0.5) * 60, v.brut.y + (r() - 0.5) * 60);
      else if (demande.attend !== 'valeur' && r() < 0.6) e.s.cliquer(v, 'ajouter');
      else e.s.taper(demande.options?.length && r() < 0.3 ? un(demande.options).mot : un(SAISIES));
    }
    e.s.echapper();
    if (e.depot.faites().length !== avant) verifier(e, trace.join(' > '));
  }
  return { e, trace };
}

/** Aucun aperçu ne se perd à l'infini, ni ne se dessine nulle part. */
const montrable = (x: unknown, ou: string): void => expect(JSON.stringify(x ?? null), ou).not.toMatch(/null,|:null[,}](?<!"fond":null[,}])/);

function verifier(e: Essai, ou: string): void {
  expect(e.journal(), ou).not.toMatch(/interrompu|impossible ici/);
  const planche = e.planche();
  const r = planche.retouches as RetouchesDePlanche;
  expect(new Set(r.ajouts.map((a) => a.id)).size, ou).toBe(r.ajouts.length);
  // Ce que l'on voit est ce qui s'imprimera, et tout s'y dessine.
  const imprimee = appliquerRetouches(planche.sheet, r).sheet;
  expect(planche.affichee.scene.entities, ou).toEqual(imprimee.scene.entities);
  expect(sheetToSvg(imprimee), ou).not.toMatch(/NaN|Infinity|undefined/);
  // ⚠ Le modèle n'a pas changé : aucun geste ne met rien « à revoir », pas même une cote.
  expect(planche.objets.filter((x) => x.aRevoir).map((x) => x.source), ou).toEqual([]);
  // La sélection ne garde que ce qui existe.
  for (const cle of e.s.selection()) expect(planche.objet(cle), ou).toBeDefined();
  // Enregistré puis rouvert, c'est la même planche.
  const relu = deserializeProject(serializeProject({ ...DEFAULT_PROJECT, retouches: [r] })).project.retouches;
  expect(relu, ou).toEqual(JSON.parse(JSON.stringify([r])));
}

describe('commandes des planches menées au hasard', () => {
  it.each([1, 2, 3, 5, 8, 13, 21, 34, 55, 89])('graine %i', (graine) => {
    const { e, trace } = mener(graine, 40);
    expect(e.depot.faites().length, trace.join(' > ')).toBeGreaterThan(5);
    // Et l'on revient au départ, retouche par retouche.
    while (e.depot.annuler() !== null);
    for (const id of ['un', 'deux', 'trois']) expect(e.depot.retouches(id)).toBeUndefined();
  });
});
