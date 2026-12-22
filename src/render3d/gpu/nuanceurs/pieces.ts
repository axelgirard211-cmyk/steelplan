import { ECHELLE_DEPOT } from '../../geometrie/cordon';
import { COUPE, LUMIERE, POSER, PRECISION, SORTIE } from './commun';

/**
 * Sous cette taille à l'écran (px), une pièce n'est plus que du bruit : on ne la
 * dessine pas. ⚠ Jugée à l'ORIGINE de la pièce, jamais sommet par sommet : un
 * triangle dont un seul sommet serait renvoyé « nulle part » traverserait l'écran.
 */
const TROP_FIN = 0.35;

export const SOMMET_SURFACE = /* glsl */ `${PRECISION}${POSER}
uniform mat4 viewMatrix, projectionMatrix;
/** Demi-hauteur de l'image en pixels, sur celle du champ à l'unité de distance. */
uniform float uEchelle;
out vec3 vMonde, vNormale, vLocale;
out float vOuvert;
flat out vec3 vTeinte;
flat out vec4 vMatiere;
void main() {
  Point p = poser();
  vMonde = p.monde; vNormale = p.normale; vLocale = p.locale; vOuvert = p.ouvert;
  vTeinte = p.teinte; vMatiere = p.matiere;
  mat4 m = projectionMatrix * viewMatrix;
  bool lisible = p.finesse * uEchelle > ${TROP_FIN} * (m * vec4(p.origine, 1.0)).w;
  gl_Position = p.vu && lisible ? m * vec4(p.monde, 1.0) : NULLE_PART;
}`;

/** Sommet nu : ombres, pochoirs de coupe, masques de sélection. */
export const SOMMET_NU = /* glsl */ `${PRECISION}${POSER}
uniform mat4 viewMatrix, projectionMatrix;
out vec3 vMonde;
void main() {
  Point p = poser();
  vMonde = p.monde;
  gl_Position = p.vu ? projectionMatrix * viewMatrix * vec4(p.monde, 1.0) : NULLE_PART;
}`;

export const SOMMET_ARETE = /* glsl */ `${PRECISION}
#define TRAITS
${POSER}
uniform mat4 viewMatrix, projectionMatrix;
uniform float uEchelle;
out vec3 vMonde;
out float vForce;
void main() {
  Point p = poser();
  vMonde = p.monde;
  vec4 q = projectionMatrix * viewMatrix * vec4(p.monde, 1.0);
  // Une pièce de trois pixels de large n'a pas besoin de ses arêtes : elles la
  // noirciraient, et tout un pan de lisses virerait au gris.
  // Un bout de barre passé derrière l'œil a une profondeur négative : il est tout près.
  float px = p.finesse * uEchelle / max(q.w, 1.0);
  vForce = smoothstep(1.0, 8.0, px) * 0.8 + smoothstep(0.6, 1.6, px) * 0.2;
  gl_Position = p.vu ? q : NULLE_PART;
}`;

const ACIER = /* glsl */ `
uniform vec3 cameraPosition;
/** Direction vers la caméra (xyz) quand la projection est parallèle (w = 1). */
uniform vec4 uVue;
uniform vec3 uTeinteSelection;
/** Fenêtres du studio : direction et resserrement ; et leur éclat. */
uniform vec4 uBoite[3];
uniform vec3 uEclat[3];

float lobe(vec3 d, vec4 boite, float rugosite) {
  float a = max(rugosite * rugosite, 0.03);
  float l = 2.0 / (a * a);
  float s = boite.w * l / (boite.w + l);
  return exp(s * (dot(d, boite.xyz) - 1.0)) * s / boite.w;
}
/** Ce que l'acier reflète : le sol, l'horizon, le ciel, et trois grandes fenêtres. */
vec3 reflets(vec3 d, float rugosite) {
  float flou = mix(0.08, 1.0, rugosite);
  vec3 e = mix(uSol * 0.75, uCiel * 1.1, smoothstep(-flou, flou, d.z));
  for (int k = 0; k < 3; k++) e += uEclat[k] * lobe(d, uBoite[k], rugosite);
  return e;
}
/** Part réfléchie, moyennée sur le grain de la surface. */
vec3 reflectance(vec3 f0, float rugosite, float nv) {
  vec4 q = rugosite * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y;
  vec2 ab = vec2(-1.04, 1.04) * a + q.zw;
  return f0 * ab.x + ab.y;
}
/** Éclat du soleil sur une surface rugueuse (GGX). */
vec3 eclat(vec3 n, vec3 v, vec3 l, float nl, float nv, float rugosite, vec3 f0) {
  vec3 h = normalize(l + v);
  float nh = max(dot(n, h), 0.0);
  float a = max(rugosite * rugosite, 0.03);
  float d = (nh * a - nh) * nh + 1.0;
  float vis = 0.5 / mix(2.0 * nl * nv, nl + nv, a);
  vec3 f = f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0);
  return min(f * (a / (d * d) * vis), vec3(4.0));
}
vec3 eclairer(vec3 p, vec3 n, vec3 v, vec3 base, float metal, float rugosite, float ouvert) {
  float nv = max(dot(n, v), 1e-3);
  vec3 f0 = mix(vec3(0.04), base, metal);
  // Au fond d'un trou bouché, rien n'entre.
  float jour = smoothstep(0.0, 0.1, ouvert);
  float nl = dot(n, uVersLumiere[0]);
  float s = nl > 0.0 ? soleilVu(p, n) * nl * jour : 0.0;
  vec3 e = (uAffinage > 0.5 ? cielTire(p, n) * jour : cielDiffus(n) * ouvert) + uSoleil * s;
  // Une lampe au front : la face qu'on regarde n'est jamais tout à fait éteinte.
  e += 0.1 * nv * jour;
  // Un creux reflète surtout ses propres parois.
  float creux = clamp(pow(nv + ouvert, exp2(-16.0 * rugosite - 1.0)) - 1.0 + ouvert, 0.0, 1.0);
  vec3 c = base * (1.0 - metal) * e + reflets(reflect(-v, n), rugosite) * reflectance(f0, rugosite, nv) * creux * jour;
  if (s > 0.0) c += uSoleil * s * eclat(n, v, uVersLumiere[0], nl, nv, rugosite, f0);
  return c;
}
/** Relief : incline la normale suivant la pente d'une hauteur, en mm par pixel. */
vec3 bosseler(vec3 n, vec2 pente) {
  vec3 sx = dFdx(vMonde), sy = dFdy(vMonde);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  return normalize(abs(det) * n - sign(det) * (pente.x * r1 + pente.y * r2));
}
float hasard(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
/** Fleurage du zinc : des cristaux d'un centimètre, chacun son gris. */
float cristal(vec2 p) {
  vec2 c = floor(p);
  float mini = 9.0, val = 0.0;
  for (int i = -1; i <= 1; i++)
    for (int j = -1; j <= 1; j++) {
      vec2 q = c + vec2(i, j);
      vec2 d = q + vec2(hasard(q), hasard(q + 17.0)) - p;
      float l = dot(d, d);
      if (l < mini) { mini = l; val = hasard(q + 5.0); }
    }
  return val;
}
`;

export const PIXEL_SURFACE = /* glsl */ `${PRECISION}
in vec3 vMonde, vNormale, vLocale;
in float vOuvert;
flat in vec3 vTeinte;
flat in vec4 vMatiere;
${SORTIE}${LUMIERE}${COUPE}${ACIER}
void main() {
#ifdef COUPER
  if (horsCoupe(vMonde)) discard;
#endif
  vec3 n = normalize(vNormale);
  vec3 v = uVue.w > 0.5 ? uVue.xyz : normalize(cameraPosition - vMonde);
  float metal = vMatiere.x, rugosite = vMatiere.y, ouvert = vOuvert, lueur = vMatiere.w;
  int motif = int(vMatiere.z + 0.5);
  vec3 base = vTeinte;
  // Pixels par millimètre : un grain plus fin que l'image n'est que du bruit.
  vec3 maille = fwidth(vLocale);
  float px = 1.0 / max(length(maille), 1e-4);
  if (motif == 2) {
    // Vagues de solidification, tous les quatre à cinq millimètres de dépôt.
    float u = vOuvert * ${ECHELLE_DEPOT}.0;
    ouvert = 0.75;
    float vague = 0.35 * smoothstep(0.6, 2.5, px);
    if (vague > 0.0) n = bosseler(n, -vague * 1.4 * sin(u * 1.4) * vec2(dFdx(u), dFdy(u)));
  } else if (motif == 1) {
    float grain = smoothstep(0.35, 1.2, px) * (1.0 - lueur);
    if (grain > 0.0) {
      // Le plan de la face : on écarte l'axe suivant lequel elle ne s'étend pas.
      vec2 q = maille.x <= maille.y && maille.x <= maille.z ? vLocale.yz : maille.y <= maille.z ? vLocale.xz : vLocale.xy;
      float g = (cristal(q / 11.0) - 0.5) * grain;
      base *= 1.0 + 0.16 * g;
      rugosite = clamp(rugosite + 0.14 * g, 0.08, 1.0);
    }
  }
  base = mix(base, uTeinteSelection, 0.55 * lueur);
  rendreSurface(eclairer(vMonde, n, v, base, metal * (1.0 - lueur), rugosite, ouvert));
}`;

/** Pièce estompée : son contour se lit, on voit au travers. */
export const PIXEL_FANTOME = /* glsl */ `${PRECISION}
in vec3 vMonde, vNormale;
uniform vec3 cameraPosition;
uniform vec4 uVue;
uniform vec3 uTeinteFantome;
${SORTIE}${COUPE}
void main() {
#ifdef COUPER
  if (horsCoupe(vMonde)) discard;
#endif
  vec3 v = uVue.w > 0.5 ? uVue.xyz : normalize(cameraPosition - vMonde);
  float bord = 1.0 - max(dot(normalize(vNormale), v), 0.0);
  float a = mix(0.07, 0.34, bord * bord * bord);
  rendreTeinte(vec4(uTeinteFantome * a, a));
}`;

export const PIXEL_ARETE = /* glsl */ `${PRECISION}
in vec3 vMonde;
in float vForce;
uniform vec4 uTrait;
${SORTIE}${COUPE}
void main() {
  // ⚠ Une arête vue exactement en bout n'a aucune longueur à l'image : sa profondeur
  // n'est plus un nombre, le test de profondeur la laisse passer, et elle perce la
  // pièce qui est devant.
  if (isnan(gl_FragCoord.z)) discard;
  float a = uTrait.a * vForce;
  rendreTeinte(vec4(uTrait.rgb * a, a));
#ifdef COUPER
  if (horsCoupe(vMonde)) discard;
#endif
}`;

/** Ombres et pochoirs : seule la profondeur compte. */
export const PIXEL_NU = /* glsl */ `${PRECISION}
in vec3 vMonde;
${COUPE}
layout(location = 0) out vec4 oImage;
void main() {
#ifdef COUPER
  if (horsCoupe(vMonde)) discard;
#endif
  oImage = vec4(1.0);
}`;

export const PIXEL_MASQUE = /* glsl */ `${PRECISION}
in vec3 vMonde;
uniform vec4 uMarque;
${COUPE}
layout(location = 0) out vec4 oImage;
void main() {
#ifdef COUPER
  if (horsCoupe(vMonde)) discard;
#endif
  oImage = uMarque;
}`;
