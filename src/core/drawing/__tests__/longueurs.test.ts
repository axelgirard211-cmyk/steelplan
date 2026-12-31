import { describe, expect, it } from 'vitest';
import { lotDstv } from '../../../export/dstv';
import { calepiner } from '../../bom/calepinage';
import { colisage } from '../../bom/colisage';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { fiches } from '../../comparaison/fiches';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { getProfile } from '../../catalog/index';
import { sectionOutline } from '../../geometry/section';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';
import type { DrawEntity } from '../scene';
import { elementsAFabriquer, piecesDeDebit } from '../sheets/element';
import type { Sheet } from '../sheet';

/**
 * UNE SEULE LONGUEUR, D'UNE POINTE À L'AUTRE.
 *
 * ⚠ Une traverse coupée d'aplomb aux deux bouts s'écrivait 9 809 mm partout, sa
 * longueur à l'axe ; posée sur l'établi, elle en mesure 9 845. Et les trous se
 * cotaient depuis le point où la coupe rencontre l'axe : un point au milieu de
 * l'âme, où aucun mètre ne s'accroche.
 */

type Texte = Extract<DrawEntity, { kind: 'texte' }>;
type Ligne = Extract<DrawEntity, { kind: 'ligne' }>;

/** Encombrement, remesuré ici sur chaque point de la section. */
function mesurer(m: Member): { s0: number; longueur: number } {
  const f = memberFrame(m);
  const contour = sectionOutline(getProfile(m.profileId)).outer;
  const s0 = Math.min(...contour.map((q) => fibreAbscissa(f, m.start, m.cutStart, q)));
  const s1 = Math.max(...contour.map((q) => fibreAbscissa(f, m.start, m.cutEnd, q)));
  return { s0, longueur: s1 - s0 };
}

const textes = (s: Sheet): Texte[] => s.scene.entities.filter((e): e is Texte => e.kind === 'texte');

/** Valeur écrite en face d'une rubrique de la fiche technique. */
function rubrique(s: Sheet, nom: string): string | undefined {
  const titre = textes(s).find((t) => t.texte === `${nom} :`);
  return titre && textes(s).find((t) => t !== titre && Math.abs(t.at.y - titre.at.y) < 0.1 && t.at.x > titre.at.x)?.texte;
}

/**
 * Emprise de la barre dans l'élévation : ses traits de contour, suivis de proche en
 * proche depuis le plus haut trait debout. Les traits de coupe et les flèches de
 * vue, du même calque, ne les touchent pas.
 */
function elevation(s: Sheet): { x0: number; x1: number; y1: number } {
  const titres = textes(s).filter((t) => / — 1:\d/.test(t.texte) && t.gras).sort((a, b) => b.at.y - a.at.y);
  const i = titres.findIndex((t) => /ÉLÉVATION|VUE DE FACE/.test(t.texte));
  const haut = (titres[i] as Texte).at.y;
  const bas = titres.slice(i + 1).find((t) => t.at.y < haut - 5)?.at.y ?? -Infinity;
  const traits = s.scene.entities.filter((e): e is Ligne => e.kind === 'ligne' && e.layer === 'contour' && e.a.y < haut && e.a.y > bas);
  const debout = (e: Ligne): number => Math.abs(e.b.y - e.a.y);
  const plusHaut = Math.max(...traits.map(debout));
  const barre = new Set(traits.filter((e) => debout(e) > 0.6 * plusHaut));
  const touche = (a: Ligne, b: Ligne): boolean => [a.a, a.b].some((p) => [b.a, b.b].some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-6));
  for (let avant = -1; avant < barre.size; ) {
    avant = barre.size;
    for (const e of traits) if ([...barre].some((b) => touche(b, e))) barre.add(e);
  }
  const points = [...barre].flatMap((e) => [e.a, e.b]);
  return { x0: Math.min(...points.map((q) => q.x)), x1: Math.max(...points.map((q) => q.x)), y1: Math.max(...points.map((q) => q.y)) };
}

describe('une seule longueur, d’une pointe à l’autre', () => {
  for (const t of TEMPLATES) {
    describe(t.id, () => {
      const p = t.build();
      const model = buildProject(p);
      const bom = buildBom(p, model);
      const planches = buildSheets(model, p, bom, runChecks(p, model));
      const pieces = piecesDeDebit(model);
      const vraie = new Map(pieces.map(({ membre }) => [membre.mark, Math.round(mesurer(membre).longueur)]));

      it('est la même sur la liste, le plan, le colis, la barre à commander et le fichier machine', () => {
        const lues: [string, string, number][] = [
          ...bom.debit.map((l): [string, string, number] => ['liste de débit', l.mark, l.length]),
          ...calepiner(model, p.atelier).flatMap((c) =>
            [...c.schemas.flatMap((s) => s.coupes), ...c.aLongueur].map((x): [string, string, number] => ['barre à commander', x.mark, x.longueur]),
          ),
          ...colisage(model).colis.flatMap((c) =>
            c.lignes.flatMap((l): [string, string, number][] => {
              const e = elementsAFabriquer(model).find((x) => x.repere === l.mark);
              return e ? [['colis', e.membre.mark, l.longueur]] : [];
            }),
          ),
          ...lotDstv(pieces, { meta: p.meta }).fichiers.map((f): [string, string, number] => ['fichier machine', f.nom.replace('.nc1', ''), Number(f.contenu.split('\n')[9])]),
          ...fiches(model, bom).filter((f) => f.genre === 'barre').map((f): [string, string, number] => ['comparaison', f.repere, f.grandeurs.find((g) => g.nom === 'longueur')?.valeur ?? 0]),
        ];
        const sources = new Set<string>();
        for (const [source, mark, valeur] of lues) {
          // Un jarret n'est pas une barre : il a sa propre longueur.
          if (!vraie.has(mark)) continue;
          sources.add(source);
          expect(Math.round(valeur), `${source}, ${mark}`).toBe(vraie.get(mark));
        }
        expect(sources.size).toBe(5);
      });

      it('se lit sur le plan de pièce et sur la fiche de contrôle', () => {
        for (const { membre } of pieces) {
          const s = planches.find((x) => x.id === `debit-${membre.mark}`) as Sheet;
          const L = vraie.get(membre.mark);
          expect(rubrique(s, 'Longueur hors tout'), s.id).toBe(`${L} mm`);
          expect(textes(s).filter((x) => x.hauteur === 3).map((x) => x.texte), s.id).toContain(`${L}`);
        }
        const controle = planches.filter((s) => s.id.startsWith('controle')).flatMap(textes).map((x) => x.texte);
        for (const e of elementsAFabriquer(model)) expect(controle, e.repere).toContain(`${vraie.get(e.membre.mark)} mm`);
      });

      it('se lit dans la nomenclature d’un nœud et dans celle d’un élément, jarrets compris', () => {
        // ⚠ Le jarret s'y donnait « 1518 × 340 » d'un côté, « h racine 340 » de l'autre, et 1 588 à la scie.
        const aLaScie = new Map(bom.debit.map((l) => [l.mark, Math.round(l.length)]));
        const lus = new Set<string>();
        for (const s of planches.filter((x) => x.kind === 'detail' || x.kind === 'fabrication')) {
          const tous = textes(s);
          const titre = tous.find((x) => x.texte === 'Rep.') as Texte;
          // Sous la nomenclature d'un élément, ses soudures commencent aussi par un repère.
          const fin = tous.find((x) => x.texte === 'SOUDURES')?.at.y ?? -Infinity;
          for (const mark of tous.filter((x) => x.at.x === titre.at.x && x.at.y > fin && aLaScie.has(x.texte))) {
            const ligne = tous.filter((x) => Math.abs(x.at.y - mark.at.y) < 0.01 && x.at.x > mark.at.x);
            expect(ligne.map((x) => /^L = (\d+)/.exec(x.texte)?.[1]), `${s.id}, ${mark.texte}`).toContain(`${aLaScie.get(mark.texte)}`);
            lus.add(mark.texte);
          }
        }
        for (const h of model.haunches) expect(lus, `jarret ${h.mark}`).toContain(h.mark);
      });

      it('se cote d’une pointe à l’autre du dessin', () => {
        const jarrets = new Set(model.haunches.map((h) => `debit-${h.mark}`));
        for (const s of planches.filter((x) => (x.kind === 'debit' && !jarrets.has(x.id)) || x.kind === 'fabrication')) {
          const mark = s.kind === 'debit' ? s.id.replace('debit-', '') : (elementsAFabriquer(model).find((e) => `fabrication-${e.repere}` === s.id)?.membre.mark as string);
          const v = elevation(s);
          const cote = textes(s).filter((x) => x.texte === `${vraie.get(mark)}` && x.at.y > v.y1).sort((a, b) => a.at.y - b.at.y)[0];
          expect(cote, `${s.id} : cote de longueur`).toBeDefined();
          // Ses deux lignes d'attache montent des deux points extrêmes de la barre.
          const montantes = s.scene.entities.filter(
            (e): e is Ligne => e.kind === 'ligne' && e.layer === 'cotation' && Math.abs(e.a.x - e.b.x) < 1e-6 && Math.max(e.a.y, e.b.y) > (cote as Texte).at.y - 1,
          );
          const xs = montantes.map((e) => e.a.x);
          expect(xs.some((x) => Math.abs(x - v.x0) < 0.05), `${s.id} : attache à l'origine`).toBe(true);
          expect(xs.some((x) => Math.abs(x - v.x1) < 0.05), `${s.id} : attache à l'extrémité`).toBe(true);
        }
      });

      it('mesure chaque trou depuis la pointe de l’about d’origine', () => {
        for (const { membre } of pieces) {
          if (membre.holes.length === 0) continue;
          const s = planches.find((x) => x.id === `debit-${membre.mark}`) as Sheet;
          const { s0 } = mesurer(membre);
          const ecrites = new Set(textes(s).filter((x) => x.rotation === 90).map((x) => x.texte));
          for (const h of membre.holes) expect(ecrites, `${s.id} : trou à ${h.s - s0}`).toContain(`${Math.round(h.s - s0)}`);
        }
      });
    });
  }
});
