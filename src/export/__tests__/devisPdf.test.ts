import { describe, expect, it } from 'vitest';
import { buildBom } from '../../core/bom/index';
import { valoriser } from '../../core/bom/valorisation';
import { buildProject } from '../../core/build/buildProject';
import { gabaritLibre } from '../../core/build/gabarit';
import { etablirDevis } from '../../core/devis/devis';
import { pagesDevis, type PageDevis } from '../../core/devis/miseEnPage';
import { dessinerVolume } from '../../core/drawing/volume';
import { ENTREPRISE_VIDE, type Logo } from '../../core/model/entreprise';
import { TEMPLATES } from '../../core/model/templates';
import { pageDevisToSvg } from '../../render2d/svgString';
import { versCp1252 } from '../glyphes';
import { devisToPdf } from '../pdf';

/** Un pixel bleu : la plus petite image PNG valide. */
const LOGO: Logo = {
  src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  largeur: 300,
  hauteur: 100,
};

function pages(i = 0, logo: Logo | null = null): PageDevis[] {
  const p = (TEMPLATES[i] as (typeof TEMPLATES)[number]).build();
  const model = buildProject(p);
  const bom = buildBom(p, model);
  const d = etablirDevis({
    projet: p,
    bom,
    charpente: model,
    gabarit: gabaritLibre(model),
    valorisation: valoriser(bom, p.finition, p.prix),
    entreprise: { ...ENTREPRISE_VIDE, raisonSociale: 'Atelier <Essai> & Fils', logo },
    aujourdhui: '2026-12-21',
  });
  return pagesDevis(d, (s, zone) => dessinerVolume(s, p.grid, model, bom.enveloppe.pans, zone));
}

describe('PDF du devis', () => {
  it('sort en A4 portrait, une page par page composée', async () => {
    const p = pages();
    const flux = await devisToPdf(p, null, { compresser: false }).text();
    const formats = [...flux.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(formats).toHaveLength(p.length);
    for (const [l, h] of formats) {
      expect(l).toBeCloseTo((210 / 25.4) * 72, 1);
      expect(h).toBeCloseTo((297 / 25.4) * 72, 1);
    }
    expect(flux).toContain('(PROJET DE DEVIS)');
    expect(flux).not.toContain('/Subtype /Image');
  });

  it('embarque le logo', async () => {
    const flux = await devisToPdf(pages(0, LOGO), LOGO.src, { compresser: false }).text();
    expect(flux).toContain('/Subtype /Image');
  });

  it('n’écrit que des caractères que la police du PDF possède', () => {
    TEMPLATES.forEach((t, i) => {
      for (const p of pages(i)) {
        for (const e of p.scene.entities) if (e.kind === 'texte') expect(versCp1252(e.texte), t.id).toBe(e.texte);
      }
    });
  });
});

describe('aperçu du devis', () => {
  it('échappe ce qui a été saisi et pose le logo', () => {
    const [p] = pages(0, LOGO);
    const svg = pageDevisToSvg(p as PageDevis, 'Devis <1>', LOGO.src);
    expect(svg).toContain('Atelier &lt;Essai&gt; &amp; Fils');
    expect(svg).not.toContain('<Essai>');
    expect(svg).toContain(`href="${LOGO.src}"`);
  });
});
