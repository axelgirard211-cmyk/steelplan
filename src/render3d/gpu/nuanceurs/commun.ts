import { ETAGE } from '../../geometrie/boulon';
import { LIRE_TABLE } from '../table';

/**
 * NUANCEURS — ce que la carte graphique calcule pour chaque sommet et chaque pixel.
 *
 * ⚠ Écrits ici, et non empruntés aux matériaux de `three`, pour trois raisons : la
 * place et l'état d'une pièce se lisent dans la table, pas dans une matrice par
 * objet ; l'environnement réfléchi est analytique et dressé suivant Z, là où celui
 * de la bibliothèque était couché ; et la même écriture sert à l'image en mouvement
 * et à l'image affinée, qui ne peuvent donc pas différer.
 */

export const PRECISION = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2DShadow;
`;

/** Plan de coupe : la matière où n·p dépasse w est retirée. */
export const COUPE = /* glsl */ `
uniform vec4 uCoupe;
bool horsCoupe(vec3 p) { return dot(p, uCoupe.xyz) > uCoupe.w; }
`;

/**
 * Place un sommet : pièce du lot, ou fixation instanciée (`BOULONS`). `vu` est faux
 * quand la pièce n'est pas dans l'état que cette passe dessine.
 */
export const POSER = /* glsl */ `
uniform float uEtat;
struct Point {
  vec3 monde; vec3 normale; vec3 locale; vec3 origine; mat3 repere; float ouvert;
  vec3 teinte; vec4 matiere; float finesse; bool vu;
};
#ifdef BOULONS
in vec3 position;
in vec4 normale;
in float rang;
uniform highp sampler2D uFixations;
uniform vec3 uBoulonTeinte;
uniform vec2 uBoulonMatiere;
vec4 fixation(int k) {
  int r = int(rang + 0.5);
  return texelFetch(uFixations, ivec2((r & 255) * 4 + k, r >> 8), 0);
}
Point poser() {
  Point p;
  vec4 f0 = fixation(0), f1 = fixation(1), f2 = fixation(2), f3 = fixation(3);
  float etage = floor(position.z / ${ETAGE}.0 + 0.5);
  float z = (position.z - etage * ${ETAGE}.0) * f0.w + (etage == 1.0 ? f1.w : etage == 2.0 ? f2.w : 0.0);
  mat3 repere = mat3(f2.xyz, cross(f1.xyz, f2.xyz), f1.xyz);
  p.locale = vec3(position.xy * f0.w, z);
  p.monde = f0.xyz + repere * p.locale;
  p.origine = f0.xyz;
  p.repere = repere;
  p.normale = repere * normale.xyz;
  p.ouvert = 1.0;
  p.teinte = uBoulonTeinte;
  p.matiere = vec4(uBoulonMatiere, 0.0, 0.0);
  p.finesse = f0.w;
  p.vu = f3.x == uEtat;
  return p;
}
#else
in vec4 position;
#ifdef TRAITS
const vec4 normale = vec4(0.0, 0.0, 1.0, 1.0);
#else
in vec4 normale;
#endif
${LIRE_TABLE}
Point poser() {
  Point p;
  int rang = int(position.w + 0.5);
  vec4 l0 = laCase(rang, 0), l1 = laCase(rang, 1), l2 = laCase(rang, 2), teinte = laCase(rang, 3);
  vec4 l = vec4(position.xyz, 1.0);
  p.locale = position.xyz;
  p.origine = vec3(l0.w, l1.w, l2.w);
  p.monde = vec3(dot(l0, l), dot(l1, l), dot(l2, l));
  p.repere = transpose(mat3(l0.xyz, l1.xyz, l2.xyz));
  p.normale = p.repere * normale.xyz;
  p.ouvert = normale.w;
  p.teinte = teinte.rgb;
  p.matiere = laCase(rang, 4);
  p.finesse = laCase(rang, 5).x;
  p.vu = teinte.a == uEtat;
  return p;
}
#endif
const vec4 NULLE_PART = vec4(2.0, 2.0, 2.0, 1.0);
`;

/**
 * Le ciel et le sol, le soleil et ses ombres.
 *
 * ⚠ La luminance du ciel est LINÉAIRE en z : son éclairement se calcule alors
 * exactement, d'une multiplication, et l'image en mouvement a la même clarté que
 * l'image affinée qui, elle, additionne des directions une à une.
 */
export const LUMIERE = /* glsl */ `
uniform vec3 uCiel, uSol, uSoleil;
uniform highp sampler2DShadow uOmbres;
/** 0 : soleil ; 1 à 3 : directions de ciel de l'image affinée. */
uniform mat4 uVersOmbre[4];
uniform vec4 uTuile[4];
uniform vec3 uVersLumiere[4];
/** Taille d'une maille de la carte d'ombres (mm). */
uniform float uMaille[4];
/** Redresse la somme des directions de ciel tirées, pour un plan horizontal libre. */
uniform float uGainCiel;

vec3 ciel(vec3 d) { return mix(uSol, uCiel, d.z * 0.5 + 0.5); }
/** Éclairement du ciel entier sur une face, divisé par π. */
vec3 cielDiffus(vec3 n) { return (uCiel + uSol) * 0.5 + (uCiel - uSol) * n.z / 3.0; }

vec3 dansLOmbre(int k, vec3 p, vec3 n) {
  // Décollé de la face d'un peu plus d'une maille, davantage en lumière rasante :
  // sinon elle s'ombre elle-même, et se zèbre.
  float c = clamp(dot(n, uVersLumiere[k]), 0.0, 1.0);
  vec3 q = p + n * uMaille[k] * (0.6 + 1.4 * sqrt(1.0 - c * c));
  return (uVersOmbre[k] * vec4(q, 1.0)).xyz;
}
float touche(int k, vec3 s) {
  vec4 t = uTuile[k];
  if (any(lessThan(s.xy, t.xy)) || any(greaterThan(s.xy, t.zw))) return 1.0;
  // Plus loin que tout ce qui porte ombre, le sol reste ombré : on borne la
  // profondeur, on ne l'écarte pas.
  return texture(uOmbres, vec3(s.xy, min(s.z, 1.0)));
}
/** Ombre du soleil adoucie sur cinq mailles, en neuf lectures filtrées. */
float ombreDouce(vec3 s, float maille) {
  vec2 uv = s.xy / maille;
  vec2 b = floor(uv + 0.5);
  vec2 st = uv + 0.5 - b;
  b = (b - 0.5) * maille;
  vec3 u = vec3(4.0 - 3.0 * st.x, 7.0, 1.0 + 3.0 * st.x);
  vec3 v = vec3(4.0 - 3.0 * st.y, 7.0, 1.0 + 3.0 * st.y);
  vec3 du = vec3((3.0 - 2.0 * st.x) / u.x - 2.0, (3.0 + st.x) / u.y, st.x / u.z + 2.0) * maille;
  vec3 dv = vec3((3.0 - 2.0 * st.y) / v.x - 2.0, (3.0 + st.y) / v.y, st.y / v.z + 2.0) * maille;
  float somme = 0.0;
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++) somme += u[i] * v[j] * touche(0, vec3(b + vec2(du[i], dv[j]), s.z));
  return somme / 144.0;
}
float soleilVu(vec3 p, vec3 n) {
  vec3 s = dansLOmbre(0, p, n);
  if (uAffinage > 0.5) return touche(0, s);
  return ombreDouce(s, 1.0 / float(textureSize(uOmbres, 0).x));
}
/** Un morceau de ciel n'est pas un point : son ombre s'étale sur quatre mailles. */
float ombreDuCiel(int k, vec3 s) {
  float m = 1.0 / float(textureSize(uOmbres, 0).x);
  return 0.25 * (touche(k, s + vec3(m, m, 0.0)) + touche(k, s + vec3(-m, m, 0.0))
               + touche(k, s + vec3(m, -m, 0.0)) + touche(k, s + vec3(-m, -m, 0.0)));
}
/**
 * Ciel vu à travers le bâtiment, dans les trois directions de cette image. Ce qui
 * le cache n'est pas noir : une tôle éclairée renvoie elle aussi du jour.
 */
vec3 cielTire(vec3 p, vec3 n) {
  vec3 e = vec3(0.0);
  for (int k = 1; k < 4; k++) {
    float c = dot(n, uVersLumiere[k]);
    if (c > 0.0) e += ciel(uVersLumiere[k]) * c * mix(0.35, 1.0, ombreDuCiel(k, dansLOmbre(k, p, n)));
  }
  return e * (4.0 / 3.0) * uGainCiel;
}
`;

/** Passage à l'écran : épaulement neutre — les teintes ne virent pas —, puis sRGB. */
export const VERS_ECRAN = /* glsl */ `
vec3 epauler(vec3 c) {
  const float debut = 0.76;
  float bas = min(c.r, min(c.g, c.b));
  c -= bas < 0.08 ? bas - 6.25 * bas * bas : 0.04;
  float pic = max(c.r, max(c.g, c.b));
  if (pic < debut) return c;
  float d = 1.0 - debut;
  float neuf = 1.0 - d * d / (pic + d - debut);
  c *= neuf / pic;
  return mix(c, vec3(neuf), 1.0 - 1.0 / (0.15 * (pic - neuf) + 1.0));
}
vec3 coder(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, 12.92 * c, vec3(lessThanEqual(c, vec3(0.0031308))));
}
`;

/**
 * Sortie d'une passe. En mouvement, l'image va droit à l'écran. Pendant l'affinage
 * elle se range en deux couches : la LUMIÈRE des surfaces, qui se moyenne avant de
 * passer à l'écran, et les TEINTES d'écran — fond, sol, traits, voiles. ⚠ Moyennés
 * en lumière, des traits d'un pixel s'éclairciraient, et le fond changerait de ton
 * entre l'image en mouvement et l'image affinée.
 */
export const SORTIE = /* glsl */ `
/** 0 : image en mouvement ; 1 : une image de l'affinage. */
uniform float uAffinage;
layout(location = 0) out vec4 oImage;
layout(location = 1) out vec4 oTeintes;
${VERS_ECRAN}
/** Surface éclairée, opaque. */
void rendreSurface(vec3 lumiere) {
  oImage = vec4(uAffinage > 0.5 ? lumiere : coder(epauler(lumiere)), 1.0);
  oTeintes = vec4(0.0);
}
/** Couleur d'écran, prémultipliée, posée telle quelle. */
void rendreTeinte(vec4 c) {
  oImage = uAffinage > 0.5 ? vec4(0.0) : c;
  oTeintes = c;
}
`;

/** Fond de la vue : le dégradé du thème, de haut en bas de l'image. */
export const FOND = /* glsl */ `
uniform vec3 uFondHaut, uFondBas;
uniform vec2 uTaille;
vec3 fond() { return mix(uFondBas, uFondHaut, clamp(gl_FragCoord.y / uTaille.y, 0.0, 1.0)); }
`;
