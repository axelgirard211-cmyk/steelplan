import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { buildBom } from '../../bom/index';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { boitesSeTouchent, coinsDuTexte } from '../geometrie2d';
import { coinLibre, FORMATS } from '../layout';
import { ECHELLES } from '../scale';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';
import { buildSheets } from '../buildSheets';
import { planchesDuPoste } from '../postes';

const PORTAIL: Ouverture = { id: 'P1', face: 'long-pan-droit', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 };
const PERCE: ProjectParams = {
  ...DEFAULT_PROJECT,
  ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items: [PORTAIL] },
};
const CAS: [string, ProjectParams][] = [...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]), ['percé', PERCE]];

const dossier = (p: ProjectParams): { sheets: Sheet[]; bom: ReturnType<typeof buildBom> } => {
  const M = buildProject(p);
  const bom = buildBom(p, M);
  return { sheets: buildSheets(M, p, bom), bom };
};
const textes = (s: Sheet): string[] => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));
const points = (e: DrawEntity): readonly Pt[] =>
  e.kind === 'ligne' ? [e.a, e.b] : e.kind === 'polyligne' ? e.points : e.kind === 'texte' ? [e.at] : e.kind === 'hachure' || e.kind === 'remplissage' ? e.contour : [e.c];

describe('planches de couverture et de bardage', () => {
  it.each(CAS)('%s : une planche par pan, à une échelle normalisée, et tous les repères posés', (_nom, p) => {
    const { sheets, bom } = dossier(p);
    const e = bom.enveloppe;
    for (const pan of e.pans) {
      const s = sheets.find((x) => x.id === `enveloppe-${pan.id}`);
      if (!s) throw new Error(`planche absente : ${pan.id}`);
      expect(ECHELLES).toContain(s.echelle);
      const t = textes(s);
      const attendus = e.poses.filter((x) => x.pan === pan.id);
      for (const r of new Set(attendus.map((x) => x.repere))) {
        // Un repère par élément posé, à sa place sur le pan.
        expect(t.filter((x) => x === r), `${pan.id} ${r}`).toHaveLength(attendus.filter((x) => x.repere === r).length);
      }
    }
  });

  it.each(CAS)('%s : rien ne sort de la feuille ni ne passe sous le cartouche', (_nom, p) => {
    const { sheets } = dossier(p);
    for (const s of sheets.filter((x) => x.kind === 'enveloppe')) {
      const f = FORMATS[s.format];
      const coin = coinLibre(s.format)!;
      for (const e of s.scene.entities) {
        if (e.layer === 'cartouche' || e.layer === 'cadre') continue;
        for (const q of e.kind === 'texte' ? coinsDuTexte(e) : points(e)) {
          expect(q.x, s.id).toBeGreaterThan(20);
          expect(q.x, s.id).toBeLessThan(f.largeur - 10);
          expect(q.y, s.id).toBeLessThan(f.hauteur - 10);
          // Le cartouche monte à 50 mm : tout est au-dessus, ou dans le coin qu'il laisse à gauche.
          if (q.y <= 50) {
            expect(q.x, `${s.id} ${e.kind === 'texte' ? e.texte : e.kind}`).toBeLessThan(coin.max.x + 0.5);
            expect(q.y, s.id).toBeGreaterThan(coin.min.y);
          }
        }
      }
    }
  });

  it.each(CAS)('%s : les notes de la commande n’ouvrent pas une planche à elles seules', (_nom, p) => {
    const pages = dossier(p).sheets.filter((x) => x.id.startsWith('enveloppe-commande'));
    expect(pages.length).toBeGreaterThan(0);
    for (const s of pages) expect(textes(s).some((t) => /^(ÉLÉMENTS À COMMANDER|FAÇONNÉS|FIXATIONS, )/.test(t)), s.id).toBe(true);
    expect(textes(pages[pages.length - 1] as Sheet).join(' ')).toMatch(/Fixations sans réserve.*Plus grande portée.*DTU 40\.35/);
  });

  it('dessine le long pan droit vu de l’extérieur : le portail y est retourné', () => {
    // Placé entre 7 et 11 m de la file 1, il se voit À DROITE du milieu quand on regarde le long pan droit du dehors.
    const { sheets } = dossier(PERCE);
    const s = sheets.find((x) => x.id === 'enveloppe-long-pan-droit') as Sheet;
    const at = s.scene.entities.find((e) => e.kind === 'texte' && e.texte === 'P1');
    const contour = s.scene.entities.filter((e) => e.kind === 'polyligne' && e.layer === 'contour').flatMap(points);
    const milieu = (Math.min(...contour.map((q) => q.x)) + Math.max(...contour.map((q) => q.x))) / 2;
    expect(at?.kind === 'texte' && at.at.x > milieu).toBe(true);
  });

  it('n’écrit aucun repère d’élément sur le bord d’une ouverture ni dedans', () => {
    // Vingt bords, décalés de 50 mm en 50 mm : l'élément d'un mètre est entamé partout.
    const portails = Array.from({ length: 10 }, (_, k): Ouverture => ({
      ...PORTAIL,
      id: `P${k + 1}`,
      face: k < 5 ? 'long-pan-gauche' : 'long-pan-droit',
      position: (k % 5) * 6000 + 1500 + 50 * k,
      largeur: 2500,
    }));
    const { sheets } = dossier({ ...PERCE, ouvertures: { ...PERCE.ouvertures, items: portails } });
    const boite = (pts: readonly Pt[]) => ({
      min: { x: Math.min(...pts.map((q) => q.x)), y: Math.min(...pts.map((q) => q.y)) },
      max: { x: Math.max(...pts.map((q) => q.x)), y: Math.max(...pts.map((q) => q.y)) },
    });
    for (const id of ['enveloppe-long-pan-gauche', 'enveloppe-long-pan-droit']) {
      const { entities } = sheets.find((x) => x.id === id)!.scene;
      const vides = entities.flatMap((e) => (e.kind === 'remplissage' && e.contour.length === 4 ? [boite(e.contour)] : []));
      expect(vides).toHaveLength(5);
      const reperes = entities.flatMap((e) => (e.kind === 'texte' && e.layer === 'reperage' ? [e] : []));
      expect(reperes.length).toBeGreaterThan(30);
      for (const r of reperes) for (const v of vides) expect(boitesSeTouchent(boite(coinsDuTexte(r)), v), `${id} ${r.texte} en ${r.at.x}, ${r.at.y}`).toBe(false);
    }
  });

  it('trace chaque lisse là où elle passe, et la cote', () => {
    const { sheets } = dossier(PERCE);
    const s = sheets.find((x) => x.id === 'enveloppe-pignon-ouest') as Sheet;
    const traits = s.scene.entities.flatMap((e) => (e.kind === 'ligne' && e.layer === 'axe' ? [Math.abs(e.b.x - e.a.x) * s.echelle] : []));
    // Quatre d'un angle à l'autre, et celle qui ne tient qu'aux potelets du milieu.
    expect(traits.map((x) => Math.round(x / 10) * 10)).toEqual([20_720, 20_720, 20_720, 20_720, 10_000]);
    expect(textes(s)).toEqual(expect.arrayContaining(['100', '1440', '2780', '4120', '5300']));
    // Au portail, la lisse coupée ne se cote qu'une fois.
    const d = sheets.find((x) => x.id === 'enveloppe-long-pan-droit') as Sheet;
    expect(textes(d).filter((x) => x === '1440')).toHaveLength(1);
  });

  it('dit les portées de la tôle, que le poseur compare à la fiche du fabricant', () => {
    const { sheets } = dossier(DEFAULT_PROJECT);
    const dit = (id: string): string => sheets.filter((x) => x.id.startsWith(id)).flatMap(textes).join(' ');
    expect(dit('enveloppe-long-pan-gauche')).toMatch(/1\s340 mm au plus d’une lisse à l’autre, 1\s386 mm au-dessus de la dernière/);
    expect(dit('enveloppe-versant-gauche')).toMatch(/1\s\d{3} mm au plus d’une panne à l’autre/);
    expect(dit('enveloppe-commande')).toMatch(/portée.*couverture 1\s\d{3} mm, bardage 1\s\d{3} mm/);
  });

  it('remet au poseur ses calepinages, la commande et les plans d’ensemble', () => {
    const { sheets } = dossier(DEFAULT_PROJECT);
    const ids = planchesDuPoste(sheets, 'enveloppe').map((x) => x.sheet.id);
    for (const id of ['plan', 'enveloppe-versant-gauche', 'enveloppe-pignon-est', 'enveloppe-commande']) expect(ids).toContain(id);
    expect(ids.some((x) => x.startsWith('debit-'))).toBe(false);
  });

  it('n’édite aucune planche quand il n’y a ni couverture ni bardage', () => {
    const e = DEFAULT_PROJECT.enveloppe;
    const nu = { ...DEFAULT_PROJECT, enveloppe: { couverture: { ...e.couverture, enabled: false }, bardage: { ...e.bardage, enabled: false } } };
    expect(dossier(nu).sheets.filter((s) => s.kind === 'enveloppe')).toEqual([]);
  });
});
