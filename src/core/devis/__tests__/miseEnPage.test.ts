import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { valoriser } from '../../bom/valorisation';
import { buildProject } from '../../build/buildProject';
import { gabaritLibre } from '../../build/gabarit';
import { largeurTexte } from '../../drawing/metriques';
import type { DrawEntity } from '../../drawing/scene';
import { dessinerVolume } from '../../drawing/volume';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { ENTREPRISE_VIDE } from '../../model/entreprise';
import type { ProjectParams } from '../../model/project';
import { etablirDevis, type Devis, type LotDuDevis } from '../devis';
import { PAGE_DEVIS, pagesDevis, type PageDevis } from '../miseEnPage';

type Texte = Extract<DrawEntity, { kind: 'texte' }>;
const textes = (p: PageDevis): Texte[] => p.scene.entities.filter((e): e is Texte => e.kind === 'texte');
const tout = (pages: readonly PageDevis[]): string[] => pages.flatMap((p) => textes(p).map((t) => t.texte));

function devis(p: ProjectParams = DEFAULT_PROJECT): Devis {
  const model = buildProject(p);
  const bom = buildBom(p, model);
  return etablirDevis({ projet: p, bom, charpente: model, gabarit: gabaritLibre(model), valorisation: valoriser(bom, p.finition, p.prix), entreprise: ENTREPRISE_VIDE, aujourdhui: '2026-12-21' });
}

/** ⚠ Un texte qui sort des marges ne se voit pas dans les données : il se coupe à l'impression. */
function verifierMarges(pages: readonly PageDevis[]): void {
  for (const [i, p] of pages.entries()) {
    for (const t of textes(p)) {
      const l = largeurTexte(t.texte, t.hauteur, t.gras);
      const x = t.at.x - (t.ancrage === 'droite' ? l : t.ancrage === 'centre' ? l / 2 : 0);
      expect(x, `page ${i + 1}, « ${t.texte} »`).toBeGreaterThan(15.5);
      expect(x + l, `page ${i + 1}, « ${t.texte} »`).toBeLessThan(PAGE_DEVIS.largeur - 15.5);
      expect(t.at.y, `page ${i + 1}, « ${t.texte} »`).toBeGreaterThan(6);
      expect(t.at.y + t.hauteur).toBeLessThan(PAGE_DEVIS.hauteur - 10);
    }
    // Entre le corps et le pied : rien à cheval sur le filet.
    const corps = textes(p).filter((t) => t.at.y > 19);
    for (const t of corps) expect(t.at.y, `page ${i + 1}, « ${t.texte} »`).toBeGreaterThan(22);
  }
}

describe('mise en page du devis', () => {
  it('tient dans les marges et numérote ses pages', () => {
    const pages = pagesDevis(devis());
    verifierMarges(pages);
    pages.forEach((p, i) => expect(textes(p).some((t) => t.texte.endsWith(`page ${i + 1} sur ${pages.length}`))).toBe(true));
  });

  it('laisse un blanc entre deux textes d’une même ligne', () => {
    // ⚠ « Passage libre » touchait « 19,60 m » : la colonne des intitulés avait une largeur écrite d'avance.
    for (const [i, p] of pagesDevis(devis()).entries()) {
      const lignes = textes(p).map((t) => {
        const l = largeurTexte(t.texte, t.hauteur, t.gras);
        const x = t.at.x - (t.ancrage === 'droite' ? l : t.ancrage === 'centre' ? l / 2 : 0);
        return { texte: t.texte, y: t.at.y, x0: x, x1: x + l };
      });
      for (const a of lignes) {
        const voisin = lignes.filter((b) => b.x0 > a.x0 && Math.abs(b.y - a.y) < 0.5).sort((b, c) => b.x0 - c.x0)[0];
        if (voisin) expect(voisin.x0 - a.x1, `page ${i + 1}, « ${a.texte} » et « ${voisin.texte} »`).toBeGreaterThan(0.9);
      }
    }
  });

  it('garde les totaux lisibles et la mention du régime de TVA', () => {
    const p = { ...DEFAULT_PROJECT, devis: { ...DEFAULT_PROJECT.devis, remise: 3, regimeTva: 'autoliquidation' as const } };
    const t = tout(pagesDevis(devis(p)));
    expect(t).toEqual(expect.arrayContaining(['Total HT avant remise', 'Total HT à payer']));
    expect(t).not.toContain('Total TTC');
    expect(t.some((x) => x.startsWith('Autoliquidation'))).toBe(true);
  });

  it('cache quantités et prix unitaires quand on le demande, pas les montants', () => {
    const d = devis({ ...DEFAULT_PROJECT, devis: { ...DEFAULT_PROJECT.devis, prixUnitaires: false } });
    const t = tout(pagesDevis(d));
    expect(t).not.toContain('Prix unitaire HT');
    expect(t.filter((x) => x === 'Montant HT')).toHaveLength(1);
  });

  it('coupe un tableau long entre deux lignes et en rappelle l’en-tête', () => {
    const d = devis();
    const modele = d.lots[0] as LotDuDevis;
    const long: LotDuDevis = { ...modele, lignes: Array.from({ length: 70 }, (_, i) => ({ ...(modele.lignes[0] as LotDuDevis['lignes'][number]), designation: `Ouvrage ${i + 1}` })) };
    const pages = pagesDevis({ ...d, lots: [long, long] });
    verifierMarges(pages);
    const avecLignes = pages.filter((p) => textes(p).some((t) => t.texte.startsWith('Ouvrage')));
    expect(avecLignes.length).toBeGreaterThan(2);
    for (const p of avecLignes) expect(textes(p).filter((t) => t.texte === 'Montant HT')).toHaveLength(1);
    // Aucune ligne perdue ni répétée.
    expect(tout(pages).filter((x) => x.startsWith('Ouvrage'))).toHaveLength(140);
  });

  /*
   * ⚠ Sur le devis d'exemple, le total ouvrait la deuxième page, loin des lots qu'il
   * additionne : une page remplacée, et rien ne se voyait.
   */
  it('ne laisse jamais le total seul en haut d’une page', () => {
    const d = devis();
    const modele = d.lots[0] as LotDuDevis;
    const lot = (n: number): LotDuDevis => ({ ...modele, titre: `Lot ${n}`, lignes: [{ ...(modele.lignes[0] as LotDuDevis['lignes'][number]), designation: `Ouvrage ${n}` }] });
    let surDeuxPages = 0;
    for (let n = 1; n <= 40; n += 1) {
      const pages = pagesDevis({ ...d, lots: Array.from({ length: n }, (_, i) => lot(i + 1)) });
      verifierMarges(pages);
      const page = pages.find((p) => textes(p).some((t) => t.texte === 'Total TTC')) as PageDevis;
      expect(textes(page).some((t) => t.texte === `Ouvrage ${n}`), `${n} lots`).toBe(true);
      if (page !== pages[0]) surDeuxPages += 1;
    }
    expect(surDeuxPages).toBeGreaterThan(10);
  });

  it('supporte des textes démesurés sans rien écrire hors de la page', () => {
    const mot = 'Constructions'.repeat(20);
    const long = 'Évacuation des déchets de chantier triés sur place vers le lieu de dépôt désigné. '.repeat(120);
    const d: Devis = {
      ...devis(),
      objet: long.slice(0, 600),
      client: ['Client', mot, long.slice(0, 400)],
      chantier: [mot],
      nonCompris: Array.from({ length: 90 }, (_, i) => `Exclusion ${i + 1}`),
      conditions: [['Déchets', long], ['Assurance', long.slice(0, 900)]],
      pied: long,
    };
    const pages = pagesDevis(d);
    verifierMarges(pages);
    expect(tout(pages).filter((x) => x.startsWith('Exclusion'))).toHaveLength(90);
  });

  it('pose le logo sur la première page seulement, sans le déformer', () => {
    const d = devis();
    const large = pagesDevis({ ...d, entreprise: { ...ENTREPRISE_VIDE, logo: { src: 'data:image/png;base64,AAAA', largeur: 800, hauteur: 200 } } });
    const z = large[0]?.logo;
    expect(z).not.toBeNull();
    const l = (z?.max.x ?? 0) - (z?.min.x ?? 0);
    const h = (z?.max.y ?? 0) - (z?.min.y ?? 0);
    expect(l / h).toBeCloseTo(4, 6);
    expect(l).toBeLessThanOrEqual(52);
    expect(h).toBeLessThanOrEqual(20);
    expect(large.slice(1).every((p) => p.logo === null)).toBe(true);
    expect(pagesDevis(d)[0]?.logo).toBeNull();
  });

  it('dessine le bâtiment à côté du descriptif, dans sa zone', () => {
    const p = DEFAULT_PROJECT;
    const model = buildProject(p);
    const bom = buildBom(p, model);
    const sans = pagesDevis(devis())[0]?.scene.entities.length ?? 0;
    const avec = pagesDevis(devis(), (s, zone) => {
      expect(zone.max.x).toBeLessThanOrEqual(PAGE_DEVIS.largeur - 16);
      expect(zone.max.y - zone.min.y).toBeGreaterThanOrEqual(40);
      dessinerVolume(s, p.grid, model, bom.enveloppe.pans, zone);
    });
    expect(avec[0]?.scene.entities.length ?? 0).toBeGreaterThan(sans + 100);
  });
});
