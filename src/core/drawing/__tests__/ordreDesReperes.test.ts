import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { parFamille } from '../../build/marks';
import { runChecks } from '../../checks/index';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';
import type { Sheet } from '../sheet';
import { elementsAFabriquer, piecesDeDebit } from '../sheets/element';
import { sheetsOrdreDeMontage } from '../sheets/ordreDeMontage';

/**
 * L'ORDRE DES REPÈRES — dans une liste ou dans un classeur, TR1B se cherche entre TR1A et TR1C.
 *
 * ⚠ Les plans d'atelier sortaient PO1A, TR1B, TR1A, PO1B… puis TR1I avant TR1D : à la
 * masse près, chaque élément pour soi. Retrouver un plan demandait de tout feuilleter.
 */

const lettres = (r: string): string => r.replace(/\d.*$/, '');

/** Les familles que l'on quitte puis retrouve, et les repères qui passent devant leur suivant. */
function desordres(reperes: readonly string[]): string[] {
  const vues = new Set<string>();
  const out: string[] = [];
  for (const [i, r] of reperes.entries()) {
    const avant = reperes[i - 1];
    if (avant === undefined) continue;
    if (lettres(avant) !== lettres(r)) {
      vues.add(lettres(avant));
      if (vues.has(lettres(r))) out.push(`${r} loin des siens`);
    } else if (avant.localeCompare(r, 'fr', { numeric: true }) > 0) out.push(`${avant} avant ${r}`);
  }
  return out;
}

/** La première colonne d'une liste : ce qui est écrit à l'aplomb de son titre, de haut en bas, soudures à part. */
function colonneDesReperes(s: Sheet): string[] {
  const textes = s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e] : []));
  const x = textes.find((t) => t.texte === 'Repère' || t.texte === 'Rep.')?.at.x;
  const fin = textes.find((t) => t.texte === 'SOUDURES')?.at.y ?? -Infinity;
  return textes
    .filter((t) => t.at.x === x && t.at.y > fin && /^[A-Z]{2}\d+[A-Z]*$/.test(t.texte))
    .sort((a, b) => b.at.y - a.at.y)
    .map((t) => t.texte);
}

describe('ordre des repères', () => {
  it('réunit les familles dans l’ordre où elles se présentent, et y compte comme on lit', () => {
    // Les variantes se numérotent de A à Z puis AA : la vingt-septième vient après la vingt-sixième.
    expect(parFamille(['TR1B', 'PO10', 'TR1A', 'PO2', 'CV1', 'PO1AA', 'PO1Z', 'PO1'], (r) => r)).toEqual([
      ['TR1A', 'TR1B'],
      ['PO1', 'PO1Z', 'PO1AA', 'PO2', 'PO10'],
      ['CV1'],
    ]);
  });

  for (const t of TEMPLATES) {
    it(`${t.id} : listes, plans de pièce et plans d’assemblage se suivent par repère`, () => {
      const p = t.build();
      const m = buildProject(p);
      const bom = buildBom(p, m);
      const dossier = buildSheets(m, p, bom, runChecks(p, m));
      const planches = dossier.map((s) => s.id);
      const de = (prefixe: string): string[] => planches.flatMap((id) => (id.startsWith(prefixe) ? [id.slice(prefixe.length)] : []));
      const montage = dossier.filter((s) => s.id.startsWith('montage-ordre')).flatMap(colonneDesReperes);
      expect(desordres(bom.debit.map((l) => l.mark)), 'liste de débit').toEqual([]);
      expect(desordres(bom.toles.map((l) => l.mark)), 'liste des tôles').toEqual([]);
      expect(desordres(de('debit-')), 'plans de pièce').toEqual([]);
      expect(desordres(de('fabrication-')), 'plans d’assemblage').toEqual([]);
      expect(desordres(piecesDeDebit(m).map((x) => x.membre.mark)), 'lot DSTV').toEqual([]);
      expect(montage.length, 'ordre de montage').toBeGreaterThan(3);
      expect(desordres(montage), 'ordre de montage').toEqual([]);
      for (const s of dossier.filter((x) => x.kind === 'detail' || x.kind === 'fabrication')) {
        expect(colonneDesReperes(s).length, s.id).toBeGreaterThan(0);
        expect(desordres(colonneDesReperes(s)), s.id).toEqual([]);
      }
    });
  }

  it('monte dans l’ordre que le titre de la phase annonce, les goussets après les barres qu’ils tiennent', () => {
    // « Pannes, lisses et liernes » commençait par les lisses, un peu plus lourdes à la pièce.
    const familles = (id: string): string[] => {
      const p = TEMPLATES.find((t) => t.id === id)!.build();
      const m = buildProject(p);
      const montage = sheetsOrdreDeMontage(m, p, p.meta).flatMap(colonneDesReperes);
      return montage.map(lettres).filter((f, i, l) => f !== l[i - 1]);
    };
    expect(familles('vierge')).toEqual(['PO', 'PT', 'TR', 'CO', 'CV', 'PA', 'LI', 'LN']);
    // Les goussets de la poutre au vent partent soudés sur les membrures : ils ne se montent pas à part.
    expect(familles('ferme-treillis')).toEqual(['PO', 'PT', 'MS', 'MI', 'MO', 'DI', 'GO', 'CV', 'PA', 'LI', 'LN']);
  });

  it('commence par la famille la plus lourde : elle occupe l’atelier le plus longtemps', () => {
    for (const t of TEMPLATES) {
      const elements = elementsAFabriquer(buildProject(t.build()));
      const masses = parFamille(elements, (e) => e.repere).map((f) => f.reduce((s, e) => s + e.masseUnitaire * e.quantite, 0));
      expect(masses, t.id).toEqual([...masses].sort((a, b) => b - a));
    }
  });
});
