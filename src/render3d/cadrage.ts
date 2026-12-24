import * as THREE from 'three';
import { DEMI_CHAMP, type Regard } from './regard';

/** Espace laissé libre autour de l'ouvrage (px). */
export interface Marges {
  readonly gauche: number;
  readonly droite: number;
  readonly haut: number;
  readonly bas: number;
}

/**
 * CADRAGE — place l'œil, sans changer son orientation, pour que tous les points
 * tiennent dans la vue, au plus près et bien centrés.
 *
 * ⚠ Viser le centre de la boîte ne centre pas l'image : en perspective, le coin le
 * plus proche paraît plus grand et descend plus bas que le plus lointain ne monte.
 * Le bâtiment se tenait au ras du bord inférieur, avec un tiers de vue vide
 * au-dessus. On résout donc le recul ET le centrage, dans chaque sens : un point
 * tient à l'écran si son écart à l'axe ne dépasse pas la demi-ouverture multipliée
 * par sa profondeur, ce qui borne la position de l'œil par des droites.
 *
 * ⚠ Le champ d'une caméra est fixé en HAUTEUR : dans une case en portrait, c'est
 * la largeur qui commande, et un long pan de trente mètres y débordait.
 */
export function cadrer(
  r: Regard,
  points: readonly THREE.Vector3[],
  vue: { readonly l: number; readonly h: number },
  marges: Marges,
): void {
  if (points.length === 0) return;
  const { droite, haut, vers } = r.axes();
  const p = points.map((q) => ({ x: q.dot(droite), y: q.dot(haut), z: q.dot(vers) }));
  // Demi-ouvertures utiles : un pixel de marge en retire autant de part et d'autre.
  const ouverture = (demi: number, marge: number, px: number): number => demi * Math.max(0.2, 1 - (2 * marge) / px);
  const demiLargeur = DEMI_CHAMP * (vue.l / vue.h);
  const [dessus, dessous] = [ouverture(DEMI_CHAMP, marges.haut, vue.h), ouverture(DEMI_CHAMP, marges.bas, vue.h)];
  const [aGauche, aDroite] = [ouverture(demiLargeur, marges.gauche, vue.l), ouverture(demiLargeur, marges.droite, vue.l)];

  const zs = p.map((q) => q.z);
  const milieu = (Math.min(...zs) + Math.max(...zs)) / 2;
  let [x, y, z] = [0, 0, 0];
  if (r.parallele) {
    const borne = (c: 'x' | 'y', signe: 1 | -1): number => signe * Math.max(...p.map((q) => signe * q[c]));
    z = Math.max((borne('x', 1) - borne('x', -1)) / (aGauche + aDroite), (borne('y', 1) - borne('y', -1)) / (dessus + dessous));
    x = (borne('x', 1) + borne('x', -1)) / 2 + ((aGauche - aDroite) * z) / 2;
    y = (borne('y', 1) + borne('y', -1)) / 2 + ((dessous - dessus) * z) / 2;
  } else {
    const appui = (c: 'x' | 'y', signe: 1 | -1, k: number): number => Math.max(...p.map((q) => signe * q[c] + k * q.z));
    z = Math.max(
      (appui('x', 1, aDroite) + appui('x', -1, aGauche)) / (aGauche + aDroite),
      (appui('y', 1, dessus) + appui('y', -1, dessous)) / (dessus + dessous),
      Math.max(...zs) + 100,
    );
    const centrer = (c: 'x' | 'y', plus: number, moins: number): number => {
      // Ce qui manque à un côté pour tout montrer ; négatif, c'est de la place libre.
      const manque = (o: number, signe: 1 | -1, k: number): number => Math.max(...p.map((q) => (signe * (q[c] - o)) / (z - q.z))) - k;
      // Un côté se libère quand l'axe s'y déplace, l'autre se remplit : l'équilibre
      // se trouve par moitiés.
      let [bas, sup] = [Math.min(...p.map((q) => q[c])), Math.max(...p.map((q) => q[c]))];
      for (let i = 0; i < 40; i++) {
        const o = (bas + sup) / 2;
        if (manque(o, 1, plus) > manque(o, -1, moins)) bas = o;
        else sup = o;
      }
      return (bas + sup) / 2;
    };
    x = centrer('x', aDroite, aGauche);
    y = centrer('y', dessus, dessous);
    z -= milieu;
  }
  r.distance = z;
  r.cible.set(0, 0, 0).addScaledVector(droite, x).addScaledVector(haut, y).addScaledVector(vers, milieu);
}

/**
 * Le modèle a-t-il changé d'ÉCHELLE au point de sortir du cadre ?
 *
 * ⚠ La vue ne se recadrait qu'au premier affichage : une portée passée de 20 à
 * 40 m laissait la moitié du bâtiment hors champ. Mais recadrer à CHAQUE
 * modification ferait perdre le nœud qu'on examine dès qu'on change une
 * épaisseur de platine. Seul un changement d'emprise notable — taille ou centre
 * déplacés d'un cinquième — déclenche le recadrage.
 */
export function changeDEchelle(avant: THREE.Box3, apres: THREE.Box3, seuil = 0.2): boolean {
  if (avant.isEmpty() || apres.isEmpty()) return false;
  const ta = avant.getSize(new THREE.Vector3()).length();
  const tb = apres.getSize(new THREE.Vector3()).length();
  const deplacement = avant.getCenter(new THREE.Vector3()).distanceTo(apres.getCenter(new THREE.Vector3()));
  return Math.abs(tb - ta) > seuil * ta || deplacement > seuil * ta;
}

/** Rien de cette boîte ne paraît-il à la caméra ? */
export function horsDeVue(boite: THREE.Box3, camera: THREE.Camera): boolean {
  const vers = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return !boite.isEmpty() && !new THREE.Frustum().setFromProjectionMatrix(vers).intersectsBox(boite);
}
