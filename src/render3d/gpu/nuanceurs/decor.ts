import { FOND, LUMIERE, PRECISION, SORTIE, VERS_ECRAN } from './commun';

export const SOMMET_ECRAN = /* glsl */ `${PRECISION}
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

export const PIXEL_FOND = /* glsl */ `${PRECISION}
in vec2 vUv;
${SORTIE}${FOND}
void main() { rendreTeinte(vec4(fond(), 1.0)); }`;

export const SOMMET_PLAN = /* glsl */ `${PRECISION}
in vec3 position;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
out vec3 vMonde;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vMonde = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

/**
 * Sol : la couleur du fond, assombrie par l'ombre du bâtiment, et sa grille.
 *
 * Il n'a pas de couleur propre, donc pas de bord : au loin, il EST le fond. La
 * maille de la grille suit l'échelle — un mètre de près, cinq puis vingt-cinq de
 * loin, l'une s'effaçant dans l'autre — et ses traits gardent un pixel de large.
 */
export const PIXEL_SOL = /* glsl */ `${PRECISION}
in vec3 vMonde;
${SORTIE}${LUMIERE}${FOND}
uniform vec4 uGrilleMajeure, uGrilleMineure;
/** Centre du bâtiment (xy), rayon plein et rayon d'effacement. */
uniform vec4 uEtendue;
/** Éclaircit le sol près du bâtiment : sur un fond sombre, son ombre s'y perdrait. */
uniform float uEclaircie;
/** Traits d'un pas donné. Ils s'effacent en se resserrant, avant de se toucher. */
float traits(float pas) {
  vec2 q = vMonde.xy / pas;
  vec2 d = fwidth(q);
  vec2 g = abs(fract(q - 0.5) - 0.5) / d;
  vec2 pris = clamp(1.0 - g, 0.0, 1.0) * smoothstep(8.0, 24.0, 1.0 / d);
  return max(pris.x, pris.y);
}
void main() {
  const vec3 n = vec3(0.0, 0.0, 1.0);
  float loin = 1.0 - smoothstep(uEtendue.z, uEtendue.w, distance(vMonde.xy, uEtendue.xy));
  if (loin <= 0.0) discard;
  float direct = uSoleil.g * uVersLumiere[0].z;
  float diffus = cielDiffus(n).g;
  float s = soleilVu(vMonde, n) * direct;
  float c = uAffinage > 0.5 ? cielTire(vMonde, n).g : diffus;
  // ⚠ Jamais écrêté : une image de l'affinage reçoit trois morceaux de ciel, tantôt
  // clairs, tantôt rasants. Couper les clairs assombrirait la moyenne, et tout le
  // sol virerait au gris quand la vue se pose.
  float jour = (s + c) / (direct + diffus);
  vec3 teinte = fond() * mix(1.0, uEclaircie, loin);
  teinte = mix(teinte, uGrilleMineure.rgb, traits(1000.0) * uGrilleMineure.a * loin);
  teinte = mix(teinte, uGrilleMajeure.rgb, max(traits(5000.0), traits(25000.0)) * uGrilleMajeure.a * loin);
  // L'ombre se pose sur la grille comme sur le sol.
  rendreTeinte(vec4(teinte * mix(1.0, 0.45 + 0.55 * jour, loin), 1.0));
}`;

/** Matière tranchée par la coupe : une teinte franche, hachurée à 45°. */
export const PIXEL_CAPUCHON = /* glsl */ `${PRECISION}
in vec3 vMonde;
uniform vec3 uHachure, uMatiere;
/** Diagonale du plan de coupe, et pas de la hachure (mm). */
uniform vec4 uDiagonale;
${SORTIE}
void main() {
  float t = dot(vMonde, uDiagonale.xyz);
  float ecart = uDiagonale.w / fwidth(t);
  float g = (0.5 - abs(fract(t / uDiagonale.w) - 0.5)) * ecart;
  // Au loin, les traits se serrent : la teinte moyenne prend le relais.
  float trait = clamp(1.3 - g, 0.0, 1.0) * smoothstep(2.0, 5.0, ecart);
  rendreTeinte(vec4(mix(uMatiere, uHachure, trait), 1.0));
}`;

export const PIXEL_TRANCHE = /* glsl */ `${PRECISION}
uniform vec3 uHachure;
${SORTIE}
void main() { rendreTeinte(vec4(uHachure * 0.6, 1.0)); }`;

/** Ajoute une image d'affinage à la somme. */
export const PIXEL_SOMME = /* glsl */ `${PRECISION}
in vec2 vUv;
uniform sampler2D uImage, uTeintes;
layout(location = 0) out vec4 oImage;
layout(location = 1) out vec4 oTeintes;
void main() { oImage = texture(uImage, vUv); oTeintes = texture(uTeintes, vUv); }`;

/** Moyenne des images, passage à l'écran, et fondu depuis l'image en mouvement. */
export const PIXEL_AFFINE = /* glsl */ `${PRECISION}
in vec2 vUv;
uniform sampler2D uImage, uTeintes, uAvant;
/** Inverse du nombre d'images sommées, et part de l'image affinée. */
uniform float uPoids, uFondu;
layout(location = 0) out vec4 oImage;
${VERS_ECRAN}
void main() {
  vec4 s = texture(uImage, vUv) * uPoids;
  vec4 t = texture(uTeintes, vUv) * uPoids;
  // Au bord d'une pièce, la moyenne ne porte que sur les images où elle est là.
  vec3 c = coder(epauler(s.rgb / max(s.a, 1e-4))) * (1.0 - t.a) + t.rgb;
  oImage = vec4(uFondu < 1.0 ? mix(texture(uAvant, vUv).rgb, c, uFondu) : c, 1.0);
}`;

/** Contour des pièces choisie (r) et survolée (g), tiré de leur silhouette. */
export const PIXEL_CONTOUR = /* glsl */ `${PRECISION}
in vec2 vUv;
uniform sampler2D uMasque;
/** Demi-largeur du trait, en fraction de l'image. */
uniform vec2 uPas;
uniform vec4 uTeinteChoix, uTeinteSurvol;
layout(location = 0) out vec4 oImage;
void main() {
  vec2 m = texture(uMasque, vUv).rg, haut = m, bas = m;
  for (int k = 0; k < 8; k++) {
    float a = float(k) * 0.7853981634;
    vec2 q = texture(uMasque, vUv + vec2(cos(a), sin(a)) * uPas).rg;
    haut = max(haut, q);
    bas = min(bas, q);
  }
  vec2 bord = (haut - bas) * vec2(uTeinteChoix.a, uTeinteSurvol.a);
  bord.g *= 1.0 - bord.r;
  oImage = vec4(uTeinteChoix.rgb * bord.r + uTeinteSurvol.rgb * bord.g, bord.r + bord.g);
}`;
