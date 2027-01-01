import { findProfile } from '../catalog/index';
import { PLAFONDS } from './plafonds';
import type { ProjectParams } from './project';

/**
 * Contrôle des retouches 3D : leur nombre, et les profils qu'elles nomment.
 *
 * ⚠ Le nombre d'abord : la génération est synchrone, et un fichier annonçant un
 * million de trous figerait l'onglet avant d'afficher quoi que ce soit.
 *
 * Une retouche qui ne trouve plus sa pièce n'est PAS une erreur : on a pu retirer
 * une travée, et vouloir la remettre. Le modèle se génère sans elle, et le dit.
 */
export function verifierRetouches3d(p: ProjectParams, err: (path: string, message: string) => void): void {
  const r = p.retouches3d;
  const trous =
    [...Object.values(r.trousDeBarre), ...Object.values(r.trousDeTole)].reduce((n, x) => n + x.ajoutes.length, 0) +
    r.tolesLibres.reduce((n, t) => n + t.trous.length, 0) +
    Object.values(r.barres).reduce((n, b) => n + (b.entailles?.length ?? 0), 0);
  for (const [n, max, quoi] of [
    [r.tolesLibres.length, PLAFONDS.tolesLibres, 'tôles ajoutées'],
    [r.jarretsLibres.length, PLAFONDS.jarretsLibres, 'jarrets ajoutés'],
    [r.souduresLibres.length, PLAFONDS.souduresLibres, 'cordons ajoutés'],
    [trous, PLAFONDS.trousAjoutes, 'trous et grugeages ajoutés'],
  ] as const) {
    if (n > max) err('retouches3d', `Au plus ${max.toLocaleString('fr-FR')} ${quoi} à la main.`);
  }
  // ⚠ Le fichier relu refuse ce qui est au-delà : enregistré, le projet ne se rouvrirait plus.
  for (const m of p.freeMembers) if (tropLoin(m.start) || tropLoin(m.end)) err(`freeMembers.${m.id}`, `Barre libre ${m.id} : à plus d’un kilomètre du bâtiment.`);
  if (tropLoin(r)) err('retouches3d', 'Une pièce se trouverait à plus d’un kilomètre du bâtiment.');
  const nommes = [
    ...Object.entries(r.barres).map(([id, x]) => [id, x.profil] as const),
    ...Object.entries(r.jarrets).map(([id, x]) => [id, x.profil] as const),
    ...r.jarretsLibres.map((j) => [`JARRET-${j.id}`, j.profil] as const),
  ];
  for (const [id, profil] of nommes) {
    if (profil !== undefined && !findProfile(profil)) err(`retouches3d.${id}`, `Pièce ${id} : profil « ${profil} » absent du catalogue.`);
  }
}

/** Une cote démesurée, où qu'elle soit dans cette fiche. */
function tropLoin(x: unknown): boolean {
  if (typeof x === 'number') return Math.abs(x) > PLAFONDS.eloignement;
  return x !== null && typeof x === 'object' && Object.values(x).some(tropLoin);
}
