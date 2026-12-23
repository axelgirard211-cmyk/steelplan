import { describe, expect, it } from 'vitest';
import { objetTientAuTableau } from '../../drawing/layout';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { indicesDe } from '../../model/etats';
import type { ProjectParams } from '../../model/project';
import { validateProject } from '../../model/validate';
import { diffuser, prochainIndice, retirerDiffusion } from '../diffusion';

const D: ProjectParams = { ...DEFAULT_PROJECT, meta: { ...DEFAULT_PROJECT.meta, dessinateur: 'AG' } };
const poteau = (p: ProjectParams, id: string): ProjectParams => ({ ...p, frame: { ...p.frame, columnProfile: id } });

describe('diffusion d’un indice', () => {
  it('inscrit l’indice, le porte au cartouche et garde le projet tel qu’il part', () => {
    const p = diffuser(D, '2026-12-22');
    expect(p.meta.indice).toBe('A');
    expect(p.meta.date).toBe('2026-12-22');
    expect(p.meta.revisions).toEqual([{ indice: 'A', date: '2026-12-22', objet: '', auteur: 'AG' }]);
    const [a] = indicesDe(p);
    expect(a?.nom).toBe('A');
    expect(a?.projet.meta).toEqual(p.meta);
    expect(a?.projet.frame).toEqual(D.frame);
    // Tableau et cartouche d'accord : le contrôle de saisie n'a rien à redire.
    expect(validateProject(p).filter((i) => i.path.startsWith('meta'))).toEqual([]);
  });

  it('écrit l’objet de l’indice suivant d’après ce qui a changé', () => {
    const p = diffuser(poteau(diffuser(D, '2026-12-01'), 'IPE 450'), '2026-12-22');
    expect(p.meta.revisions.map((r) => [r.indice, r.objet])).toEqual([
      ['A', ''],
      ['B', 'poteaux IPE 400 → IPE 450'],
    ]);
    // La copie de l'indice A n'a pas suivi : c'est elle que l'atelier a en main.
    expect(indicesDe(p).map((e) => e.projet.frame.columnProfile)).toEqual(['IPE 400', 'IPE 450']);
  });

  it('garde un objet que la planche imprime en entier', () => {
    const p = diffuser(D, '2026-12-01');
    const change: ProjectParams = {
      ...poteau(p, 'IPE 450'),
      grid: { ...p.grid, span: 22000, eaveHeight: 6500 },
      secondary: { ...p.secondary, purlins: { ...p.secondary.purlins, profile: 'IPE 180', spacing: 1500 } },
    };
    const objet = diffuser(change, '2026-12-22').meta.revisions[1]!.objet;
    expect(objetTientAuTableau(objet)).toBe(true);
    expect(objet).toMatch(/autres réglages$|réglages modifiés$/);
  });

  it('saute I et O, que l’on lirait comme des chiffres', () => {
    let p = D;
    for (let i = 0; i < 10; i += 1) p = diffuser(p, '2026-12-22');
    expect(p.meta.revisions.map((r) => r.indice).join('')).toBe('ABCDEFGHJK');
    expect(prochainIndice(p)).toBe('L');
  });

  it('retire la dernière diffusion avec sa copie, et revient à la précédente', () => {
    const a = diffuser(D, '2026-12-01');
    const b = diffuser(poteau(a, 'IPE 450'), '2026-12-22');
    const r = retirerDiffusion(b);
    expect(r.meta.revisions).toEqual(a.meta.revisions);
    expect(r.meta.indice).toBe('A');
    expect(r.meta.date).toBe('2026-12-01');
    expect(r.etats).toEqual(a.etats);
    // L'ouvrage, lui, n'est pas défait : on retire l'envoi, pas le travail.
    expect(r.frame.columnProfile).toBe('IPE 450');
    expect(retirerDiffusion(D)).toBe(D);
  });
});
