import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';
import { aPeindre } from '../degagement';
import { coinLibre, fenetreDe } from '../layout';
import { echelleAnnoncee } from '../scale';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';
import { coinsDe, pointsDe, textesBarres, textesSuperposes } from './textesSuperposes';

/**
 * LISIBILITÉ DU DOSSIER — toutes les planches des cinq gabarits, d'un bout à l'autre.
 *
 * ⚠ Ces défauts ne font échouer aucun calcul : un total écrit sur le numéro d'une
 * file, un repère plus large que sa bulle, « 1:0 » au cartouche. On ne les voyait
 * qu'en ouvrant la bonne planche du bon projet.
 */

type Cercle = Extract<DrawEntity, { kind: 'cercle' }>;
type Texte = Extract<DrawEntity, { kind: 'texte' }>;

/** Cercles qui portent un repère en leur centre. */
function bulles(s: Sheet): { cercle: Cercle; texte: Texte }[] {
  const textes = s.scene.entities.filter((e): e is Texte => e.kind === 'texte' && e.ancrage === 'centre' && e.ligneDeBase === 'milieu');
  return s.scene.entities.flatMap((e) => {
    if (e.kind !== 'cercle') return [];
    const texte = textes.find((t) => distance(t.at, e.c) < 0.1);
    return texte ? [{ cercle: e, texte }] : [];
  });
}

const distance = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

describe('lisibilité du dossier', () => {
  for (const t of TEMPLATES) {
    describe(t.id, () => {
      const p = t.build();
      const model = buildProject(p);
      const planches = buildSheets(model, p, buildBom(p, model), runChecks(p, model));

      it('n’écrit jamais un texte sur un autre', () => {
        expect(planches.flatMap((s) => textesSuperposes(s).map((x) => `${s.id} : ${x}`))).toEqual([]);
      });

      it('tient chaque repère dans sa bulle, et sépare les bulles', () => {
        let vues = 0;
        for (const s of planches) {
          const l = bulles(s);
          vues += l.length;
          for (const { cercle, texte } of l) {
            const portee = Math.max(...coinsDe(texte).map((q) => distance(q, cercle.c)));
            expect(portee, `${s.id} : « ${texte.texte} » sort de sa bulle`).toBeLessThan(cercle.r - 0.2);
          }
          for (const [i, a] of l.entries()) {
            for (const b of l.slice(i + 1)) {
              expect(distance(a.cercle.c, b.cercle.c), `${s.id} : ${a.texte.texte} et ${b.texte.texte}`).toBeGreaterThan(a.cercle.r + b.cercle.r);
            }
          }
        }
        expect(vues).toBeGreaterThan(50);
      });

      it('tient tout entière dans son cadre', () => {
        const sorties: string[] = [];
        for (const s of planches) {
          // La fenêtre de dessin, et le coin que le cartouche laisse à sa gauche.
          const coin = coinLibre(s.format);
          const zones = [fenetreDe(s.format), ...(coin ? [coin] : [])];
          for (const e of s.scene.entities) {
            if (e.layer === 'cadre' || e.layer === 'cartouche') continue;
            for (const q of pointsDe(e)) {
              const dehors = Math.min(...zones.map(({ min, max }) => Math.max(min.x - q.x, q.x - max.x, min.y - q.y, q.y - max.y)));
              if (dehors >= 3) sorties.push(`${s.id} : ${e.kind === 'texte' ? `« ${e.texte} »` : e.kind} sort de ${dehors.toFixed(1)} mm`);
            }
          }
        }
        expect([...new Set(sorties)]).toEqual([]);
      });

      it('annonce au cartouche l’échelle de la planche', () => {
        for (const s of planches) {
          const textes = s.scene.entities.filter((e): e is Texte => e.kind === 'texte' && e.layer === 'cartouche');
          const libelle = textes.find((e) => e.texte === 'ÉCHELLE') as Texte;
          const valeur = textes.find((e) => e.at.x === libelle.at.x && e !== libelle) as Texte;
          expect(valeur.texte, s.id).toBe(echelleAnnoncee(s));
          expect(valeur.texte, s.id).not.toBe('1:0');
        }
      });

      it('ne laisse aucun texte barré une fois peint, et ne perd aucun trait', () => {
        let barres = 0;
        for (const s of planches) {
          const avant = s.scene.entities;
          const apres = aPeindre(avant);
          barres += textesBarres(avant).length;
          expect(textesBarres(apres), s.id).toEqual([]);
          // Rien ne disparaît ni ne change : des fonds s'ajoutent, bulles et textes passent à la fin.
          const deja = new Set(avant);
          expect(apres.filter((e) => deja.has(e))).toHaveLength(avant.length);
          expect(apres.filter((e) => !deja.has(e)).every((e) => e.kind === 'remplissage' && e.gris === 1), s.id).toBe(true);
        }
        expect(barres, 'le contrôle voit bien les textes barrés des planches brutes').toBeGreaterThan(0);
      });
    });
  }
});
