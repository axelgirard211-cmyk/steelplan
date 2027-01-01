import { describe, expect, it } from 'vitest';
import { buildBom } from '../../../core/bom/index';
import { buildProject } from '../../../core/build/buildProject';
import { ecarts, parId, projetsDEpreuve } from '../../../core/build/retouches/__tests__/outils';
import type { StructuralModel } from '../../../core/build/types';
import { runChecks } from '../../../core/checks/index';
import { buildSheets } from '../../../core/drawing/buildSheets';
import { boulonsDe } from '../../../core/edition3d/ensemble';
import { memberFrame } from '../../../core/geometry/member';
import { deserializeProject, serializeProject } from '../../../core/io/serialize';
import { add, EX, EY, EZ, scale, sub, v3 } from '../../../core/math/vec3';
import { COMMANDES } from '../commandes/index';
import { poigneesDe } from '../commandes/poignees';
import { essai, visee, type Essai } from './essai';

/**
 * LES COMMANDES, MENÉES AU HASARD.
 *
 * Une main qui essaie tout : des clics n'importe où, des réponses qui n'ont pas de
 * sens, des pièces déjà modifiées que l'on reprend. Rien de cela ne doit casser une
 * commande, doubler une pièce, ni donner un fichier qui se relirait autrement.
 *
 * ⚠ Le hasard est tiré d'une graine : un échec se rejoue à l'identique. C'est ainsi
 * qu'ont été trouvés le colisage qui tournait sans fin sur une tôle de trente tonnes,
 * et la pièce à plus d'un kilomètre qui rendait le projet impossible à rouvrir.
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

const PROJETS = projetsDEpreuve();
const NOMS = COMMANDES.filter((c) => !['annuler', 'retablir', 'echelle', 'tout'].includes(c.nom)).map((c) => c.nom);
const SAISIES = ['', '', '500', '12', '90', '-30', '3', 'z500', '@0,300,0', '@250,0,0', '100,200', '#3000,4000,2000', 'O', 'N', 'C', 'P', 'X', 'Z', 'R', 'E', 'IPE 200', 'S355', '200x300', '20', '5', 'DE', 'M2'];

function mener(graine: number, combien: number): { readonly e: Essai; readonly trace: string[]; readonly retouches: number } {
  const r = alea(graine * 7919);
  const un = <T,>(l: readonly T[]): T => l[Math.floor(r() * l.length)] as T;
  const [nom, p] = un(PROJETS);
  const e = essai(p);
  const trace = [nom];
  let retouches = 0;
  const unePiece = (): string => {
    const m = e.m();
    const k = r();
    return k < 0.6 ? un(m.members).id : k < 0.8 && m.plates.length > 0 ? un(m.plates).id : k < 0.9 ? un([...boulonsDe(m).keys()]) : un(m.welds).id;
  };
  const uneVisee = (): ReturnType<typeof visee> => {
    if (r() < 0.25) return visee(v3(Math.round(r() * 30000), Math.round(r() * 20000), Math.round(r() * 9000)));
    const b = un(e.m().members);
    const f = memberFrame(b);
    return visee(add(b.start, scale(sub(b.end, b.start), un([0, 1, 0.5, r()]))), b.id, un([f.az, f.ay, f.ax, EX, EY, EZ]), un(['sommet', 'extremite', 'milieu', 'face'] as const));
  };
  for (let i = 0; i < combien; i++) {
    const avant = e.depot.projet();
    e.s.choisir(Array.from({ length: 1 + Math.floor(r() * 4) }, unePiece));
    const prises = r() < 0.15 ? poigneesDe(avant, e.m(), e.s.selection()) : [];
    const c = un(NOMS);
    trace.push(prises.length > 0 ? 'poignée' : c);
    if (prises.length > 0) e.s.attraper([un(prises)]);
    else e.s.lancer(c);
    for (let k = 0; k < 14; k++) {
      const { demande } = e.s.lire();
      if (!demande) break;
      const v = uneVisee();
      e.s.viser(v);
      demande.apercu?.(v);
      if (demande.attend !== 'valeur' && r() < 0.6) e.s.cliquer(v, 'ajouter');
      else e.s.taper(demande.options?.length && r() < 0.3 ? un(demande.options).mot : un(SAISIES));
    }
    e.s.echapper();
    if (e.depot.projet() === avant) continue;
    retouches += 1;
    verifier(e, trace.join(' > '));
  }
  return { e, trace, retouches };
}

const ensemble = (m: StructuralModel): Record<string, unknown> => ({ barres: parId(m.members), toles: parId(m.plates), jarrets: parId(m.haunches), cordons: parId(m.welds) });

function verifier(e: Essai, ou: string): void {
  const m = e.m();
  expect(e.journal(), ou).not.toMatch(/interrompu|impossible ici/);
  const ids = [...m.members, ...m.plates, ...m.haunches, ...m.welds].map((x) => x.id);
  expect(new Set(ids).size, ou).toBe(ids.length);
  expect(Number.isFinite(m.stats.massKg) && Number.isFinite(m.stats.weldMetres), ou).toBe(true);
  // Enregistré puis rouvert, c'est le même ouvrage.
  const relu = buildProject(deserializeProject(serializeProject(e.depot.projet())).project);
  expect(ecarts(ensemble(relu), ensemble(m), '', 1e-3).slice(0, 3), ou).toEqual([]);
}

describe('commandes menées au hasard', () => {
  it.each([5, 12, 17, 29, 42, 1017])('graine %i', (graine) => {
    const { e, trace, retouches } = mener(graine, 12);
    expect(retouches, trace.join(' > ')).toBeGreaterThan(0);
    // Tout ce qui se tire du modèle se tire encore : nomenclatures, planches, contrôles.
    const [p, m] = [e.depot.projet(), e.m()];
    const bom = buildBom(p, m);
    expect(Number.isFinite(bom.totals.massTotal)).toBe(true);
    expect(buildSheets(m, p, bom).length).toBeGreaterThan(5);
    expect(runChecks(p, m).lines.length).toBeGreaterThan(0);
    // Et l'on revient au départ, retouche par retouche.
    while (e.depot.annuler() !== null);
    expect(e.depot.projet().retouches3d).toEqual(PROJETS.find(([nom]) => nom === trace[0])?.[1].retouches3d);
  });
});
