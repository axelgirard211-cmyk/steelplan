import { estAnnotation } from '../drawing/annotations';
import { PRISES, type Prise } from '../drawing/attaches';
import { FORMATS, type SheetFormat } from '../drawing/layout';
import type { FeuilleAjoutee } from '../drawing/planchesAjoutees';
import { POSTES } from '../drawing/postes';
import type { Ajout, EntiteDessin, RetouchesDePlanche } from '../drawing/retouches';
import { ECHELLES } from '../drawing/scale';
import { LAYER_STYLES, type Layer, type Pt, type Saut } from '../drawing/scene';
import type { VueEmportee } from '../drawing/vues2d';
import { borne, booleen, echec, facultatif, liste, nombre, objet, parmi, texte } from './lecture';

/**
 * RELECTURE DES RETOUCHES — à la frontière du système.
 *
 * ⚠ Une retouche est une entité de dessin venue d'un fichier : un nombre
 * manquant y devient un NaN, et un NaN dans un tracé SVG ou PDF fait disparaître
 * la planche entière à l'impression. Chaque champ est donc contrôlé, et un
 * fichier corrompu est refusé avec l'endroit fautif plutôt qu'à moitié dessiné.
 */

function point(v: unknown, path: string): Pt {
  const o = objet(v, path);
  return { x: nombre(o['x'], `${path}.x`), y: nombre(o['y'], `${path}.y`) };
}

const points = (v: unknown, path: string): Pt[] => liste(v, path).map((p, i) => point(p, `${path}[${i}]`));

function calque(v: unknown, path: string): Layer {
  if (typeof v !== 'string' || !Object.hasOwn(LAYER_STYLES, v)) throw echec(path, 'un calque connu', v);
  return v as Layer;
}

const dimension = (v: unknown, path: string): number => borne(v, path, 1e-6, 1e6);

function entite(v: unknown, path: string): EntiteDessin {
  const o = objet(v, path);
  const e = nature(o, path);
  return estAnnotation(e) ? e : { ...e, ...facultatif(o, 'echelle', path, dimension), ...facultatif(o, 'vue', path, texte) };
}

function nature(o: Readonly<Record<string, unknown>>, path: string): EntiteDessin {
  const layer = (): Layer => calque(o['layer'], `${path}.layer`);
  const n = (k: string): number => nombre(o[k], `${path}.${k}`);
  const p = (k: string): Pt => point(o[k], `${path}.${k}`);
  const ecrit = (): string => texte(o['texte'], `${path}.texte`);
  // ⚠ Les dossiers d'avant ne disaient pas à quelle échelle une cote mesure : elle se relira là où elle est.
  const echelleDeCote = (): number => (o['echelle'] === undefined || o['echelle'] === 0 ? 0 : dimension(o['echelle'], `${path}.echelle`));
  switch (o['kind']) {
    case 'ligne':
      return { kind: 'ligne', a: p('a'), b: p('b'), layer: layer() };
    case 'polyligne':
      return { kind: 'polyligne', points: points(o['points'], `${path}.points`), fermee: booleen(o['fermee'], `${path}.fermee`), layer: layer() };
    case 'cercle':
      return { kind: 'cercle', c: p('c'), r: dimension(o['r'], `${path}.r`), ...facultatif(o, 'reel', path, dimension), layer: layer() };
    case 'arc':
      return { kind: 'arc', c: p('c'), r: dimension(o['r'], `${path}.r`), a0: n('a0'), a1: n('a1'), layer: layer() };
    case 'texte':
      return {
        kind: 'texte',
        at: p('at'),
        texte: ecrit(),
        hauteur: borne(o['hauteur'], `${path}.hauteur`, 0.1, 500),
        ancrage: parmi(o['ancrage'], ['gauche', 'centre', 'droite'] as const, `${path}.ancrage`),
        ligneDeBase: parmi(o['ligneDeBase'], ['bas', 'milieu', 'haut'] as const, `${path}.ligneDeBase`),
        rotation: n('rotation'),
        gras: booleen(o['gras'], `${path}.gras`),
        layer: layer(),
      };
    case 'hachure':
      return {
        kind: 'hachure',
        contour: points(o['contour'], `${path}.contour`),
        trous: liste(o['trous'], `${path}.trous`).map((t, i) => points(t, `${path}.trous[${i}]`)),
        pas: borne(o['pas'], `${path}.pas`, 0.1, 1e4),
        angle: n('angle'),
        layer: 'hachure',
      };
    case 'remplissage':
      return {
        kind: 'remplissage',
        contour: points(o['contour'], `${path}.contour`),
        trous: liste(o['trous'], `${path}.trous`).map((t, i) => points(t, `${path}.trous[${i}]`)),
        gris: n('gris'),
        layer: layer(),
      };
    case 'cote':
      return { kind: 'cote', a: p('a'), b: p('b'), decalage: n('decalage'), texte: ecrit(), layer: 'cotation', ...facultatif(o, 'direction', path, nombre), echelle: echelleDeCote(), ...facultatif(o, 'saut', path, point) };
    case 'cote-rayon':
      return {
        kind: 'cote-rayon',
        c: p('c'),
        r: dimension(o['r'], `${path}.r`),
        ...facultatif(o, 'reel', path, dimension),
        vers: p('vers'),
        diametre: booleen(o['diametre'], `${path}.diametre`),
        texte: ecrit(),
        layer: 'cotation',
        echelle: echelleDeCote(),
      };
    case 'cote-angle':
      return { kind: 'cote-angle', sommet: p('sommet'), a: p('a'), b: p('b'), r: borne(o['r'], `${path}.r`, 1e-3, 1e6), texte: ecrit(), layer: 'cotation' };
    case 'repere':
      return { kind: 'repere', points: points(o['points'], `${path}.points`), texte: ecrit(), hauteur: borne(o['hauteur'], `${path}.hauteur`, 0.1, 500), layer: 'texte' };
    default:
      throw echec(`${path}.kind`, 'une nature d’entité connue', o['kind']);
  }
}

/**
 * Cette entité se relirait-elle, une fois enregistrée ? ⚠ À demander AVANT de l'écrire :
 * un texte agrandi cinq cents fois serait refusé à l'ouverture, et le projet avec lui.
 */
export function seRelit(e: EntiteDessin): boolean {
  try {
    entite(JSON.parse(JSON.stringify(e)), '');
    return true;
  } catch {
    return false;
  }
}

function ajout(v: unknown, path: string): Ajout {
  const o = objet(v, path);
  return {
    id: texte(o['id'], `${path}.id`),
    entite: entite(o['entite'], `${path}.entite`),
    origine: o['origine'] === undefined ? '' : texte(o['origine'], `${path}.origine`),
    ...facultatif(o, 'tient', path, (l, q) => liste(l, q).map((x, i): Prise | null => (x === null ? null : parmi(x, PRISES, `${q}[${i}]`)))),
  };
}

const formats = Object.keys(FORMATS) as SheetFormat[];
const postes = POSTES.map((x) => x.id);

function feuille(v: unknown, path: string): FeuilleAjoutee {
  const o = objet(v, path);
  const echelle = nombre(o['echelle'], `${path}.echelle`);
  if (echelle !== 0 && !ECHELLES.includes(echelle)) throw echec(`${path}.echelle`, `0, ou une échelle normalisée (${ECHELLES.join(', ')})`, echelle);
  return {
    format: parmi(o['format'], formats, `${path}.format`),
    echelle,
    postes: liste(o['postes'] ?? [], `${path}.postes`).map((x, i) => parmi(x, postes, `${path}.postes[${i}]`)),
    ...facultatif(o, 'modele', path, texte),
  };
}

function saut(v: unknown, path: string): Saut {
  const o = objet(v, path);
  const [x0, x1] = [nombre(o['x0'], `${path}.x0`), nombre(o['x1'], `${path}.x1`)];
  // ⚠ On divise par ce qu'il occupe du papier.
  if (!(x1 - x0 > 1e-6)) throw echec(`${path}.x1`, `plus que x0 (${x0})`, x1);
  return { x0, x1, reel: borne(o['reel'], `${path}.reel`, 0, 1e7) };
}

/** ⚠ Ses deux coins disent où elle est : confondus, on ne saurait plus la mesurer. */
function deuxPoints(a: Pt, b: Pt, path: string): readonly [Pt, Pt] {
  if (!(Math.hypot(b.x - a.x, b.y - a.y) > 1e-6)) throw echec(path, 'deux points distincts', [a, b]);
  return [a, b];
}

function vueEmportee(v: unknown, path: string): VueEmportee {
  const o = objet(v, path);
  const zone = objet(o['zone'], `${path}.zone`);
  const [min, max] = deuxPoints(point(zone['min'], `${path}.zone.min`), point(zone['max'], `${path}.zone.max`), `${path}.zone`);
  const coins = liste(o['coins'], `${path}.coins`);
  return {
    id: texte(o['id'], `${path}.id`),
    echelle: dimension(o['echelle'], `${path}.echelle`),
    sauts: liste(o['sauts'], `${path}.sauts`).map((s, i) => saut(s, `${path}.sauts[${i}]`)),
    zone: { min, max },
    coins: deuxPoints(point(coins[0], `${path}.coins[0]`), point(coins[1], `${path}.coins[1]`), `${path}.coins`),
    ...(booleen(o['retournee'] ?? false, `${path}.retournee`) ? { retournee: true } : {}),
  };
}

export function lireRetouches(raw: unknown, path: string): RetouchesDePlanche[] {
  return liste(raw, path).map((v, i) => {
    const p = `${path}[${i}]`;
    const o = objet(v, p);
    return {
      planche: texte(o['planche'], `${p}.planche`),
      ...facultatif(o, 'titre', p, texte),
      ...facultatif(o, 'feuille', p, feuille),
      ajouts: liste(o['ajouts'] ?? [], `${p}.ajouts`).map((a, j) => ajout(a, `${p}.ajouts[${j}]`)),
      masques: liste(o['masques'] ?? [], `${p}.masques`).map((m, j) => texte(m, `${p}.masques[${j}]`)),
      ...facultatif(o, 'vues', p, (l, q) => liste(l, q).map((x, j) => vueEmportee(x, `${q}[${j}]`))),
    };
  });
}
