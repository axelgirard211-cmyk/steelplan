import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { LIBELLES, parametresModifies, resumerParametres } from '../parametres';

const D = DEFAULT_PROJECT;

/** Tous les réglages de l'ouvrage, feuille par feuille ; les retouches à la main comptent pour une. */
function feuilles(v: unknown, chemin = ''): string[] {
  if (chemin === 'retouches3d') return [chemin];
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
    return Object.entries(v).flatMap(([k, x]) => feuilles(x, chemin ? `${chemin}.${k}` : k));
  }
  return [chemin];
}

describe('réglages qui diffèrent d’un état à l’autre', () => {
  it('nomme chaque réglage de l’ouvrage en clair', () => {
    /*
     * ⚠ Un réglage ajouté au modèle sans libellé s'afficherait sous son nom de
     * code (« secondary.purlins.raideurPeau ») dans l'objet d'un indice, donc sur
     * une planche. Ce test oblige à le nommer le jour où on l'ajoute.
     */
    const ignores = ['version', 'meta', 'atelier', 'prix', 'devis', 'retouches', 'variante', 'etats'];
    const attendus = feuilles(D).filter((c) => !ignores.includes(c.split('.')[0] ?? ''));
    expect(attendus.filter((c) => !(c in LIBELLES))).toEqual([]);
    // Et aucun libellé ne survit à un réglage disparu.
    expect(Object.keys(LIBELLES).filter((c) => !attendus.includes(c))).toEqual([]);
  });

  it('ne trouve rien entre un projet et lui-même, ni sur le cartouche ou les prix', () => {
    expect(parametresModifies(D, D)).toEqual([]);
    const p: ProjectParams = {
      ...D,
      meta: { ...D.meta, nom: 'Autre', indice: 'C' },
      prix: { ...D.prix },
      variante: 'Treillis',
    };
    expect(parametresModifies(D, p)).toEqual([]);
  });

  it('dit l’avant et l’après avec les mots de la saisie', () => {
    const p: ProjectParams = {
      ...D,
      frame: { ...D.frame, columnProfile: 'IPE 450', baseFixity: 'encastre' },
      secondary: { ...D.secondary, purlins: { ...D.secondary.purlins, spacing: 1500 } },
    };
    const l = parametresModifies(D, p);
    expect(l.map((x) => [x.libelle, x.avant, x.apres])).toEqual([
      ['poteaux', 'IPE 400', 'IPE 450'],
      ['pieds de poteaux', 'articulés', 'encastrés'],
      ['entraxe des pannes', '1 800 mm', '1 500 mm'],
    ]);
    expect(resumerParametres(l)).toBe(
      'poteaux IPE 400 → IPE 450 ; pieds de poteaux articulés → encastrés ; entraxe des pannes 1 800 → 1 500 mm',
    );
    expect(resumerParametres(l, 1)).toBe('poteaux IPE 400 → IPE 450 et 2 autres réglages');
  });

  it('compte les retouches à la main au lieu de les détailler', () => {
    const p: ProjectParams = {
      ...D,
      retouches3d: {
        ...D.retouches3d,
        barres: { '0-PG': { profil: 'IPE 450' }, '1-PG': { efface: true } },
        trousDeBarre: { '0-PG': { rebouches: [], ajoutes: [{ s: 100, at: { y: 0, z: 0 }, d: 18, through: 'y' }] } },
        souduresLibres: [{ id: 'S1', type: 'angle', gorge: 4, longueur: 100, continu: true, entre: ['0-PG', '0-TG'], at: { x: 0, y: 0, z: 0 } }],
      },
    };
    const [x, ...reste] = parametresModifies(D, p);
    expect(reste).toEqual([]);
    expect(x).toMatchObject({ libelle: 'pièces retouchées à la main', rubrique: 'Édition du modèle 3D', avant: 'aucune', apres: '2 pièces, 1 ajout' });
  });

  it('tait le réglage d’un organe absent des deux côtés', () => {
    const p: ProjectParams = { ...D, truss: { ...D.truss, nPanels: 12, grade: 'S355' } };
    expect(D.truss.enabled).toBe(false);
    expect(parametresModifies(D, p)).toEqual([]);
    // Posé d'un seul côté, l'organe parle : on passe au treillis.
    const treillis: ProjectParams = { ...p, frame: { ...D.frame, enabled: false }, truss: { ...p.truss, enabled: true } };
    const chemins = parametresModifies(D, treillis).map((x) => x.chemin);
    expect(chemins).toContain('truss.enabled');
    expect(chemins).toContain('truss.nPanels');
  });

  it('compare les listes par leur contenu, pas par leur adresse', () => {
    const memes: ProjectParams = {
      ...D,
      bracing: { ...D.bracing, roof: { ...D.bracing.roof, bays: [...D.bracing.roof.bays] } },
    };
    expect(parametresModifies(D, memes)).toEqual([]);
    const autres: ProjectParams = { ...D, bracing: { ...D.bracing, roof: { ...D.bracing.roof, bays: [0, 4] } } };
    const [x] = parametresModifies(D, autres);
    expect([x?.avant, x?.apres]).toEqual(['travées courantes', 'travées 1, 5']);
  });
});
