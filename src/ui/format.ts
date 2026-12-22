/**
 * Formatage à la française : virgule décimale, espace fine insécable pour les
 * milliers. Les valeurs internes sont en mm ; les conversions d'affichage
 * (cm², cm⁴, m) sont regroupées ici et nulle part ailleurs.
 */

const nf = (min: number, max: number) => {
  const f = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: min, maximumFractionDigits: max });
  return (v: number): string => signer(f.format(v));
};

/**
 * Le vrai signe moins, et pas de zéro négatif.
 *
 * ⚠ `Intl` écrit un trait d'union : le même effort se lisait « -55,9 » dans un
 * tableau et « −55,9 » dans la phrase d'à côté. Il écrit aussi « -0 » pour −0,3.
 */
const signer = (texte: string): string => texte.replace(/^-(?=[0,]+$)/, '').replace(/^-/, '−');

const f0 = nf(0, 0);
const f1 = nf(1, 1);
const f2 = nf(2, 2);
const f3 = nf(3, 3);

/** Nombre avec `d` décimales fixes. */
export function num(v: number, d = 0): string {
  return d === 0 ? f0(v) : d === 1 ? f1(v) : d === 2 ? f2(v) : f3(v);
}

/** Longueur en mm, telle qu'elle sera cotée. */
export function mm(v: number): string {
  return f0(Math.round(v));
}

/** Longueur en mm affichée en mètres. */
export function metres(v: number, d = 2): string {
  return nf(d, d)(v / 1000);
}

/** Aire mm² → cm². */
export function cm2(v: number): string {
  return f2(v / 100);
}

/** Module mm³ → cm³. */
export function cm3(v: number): string {
  const c = v / 1e3;
  return c >= 1000 ? f0(c) : f1(c);
}

/** Inertie mm⁴ → cm⁴. */
export function cm4(v: number): string {
  const c = v / 1e4;
  return c >= 1000 ? f0(c) : c >= 10 ? f1(c) : f2(c);
}

/** Longueur mm → cm (rayons de giration). */
export function cm(v: number): string {
  return f2(v / 10);
}

/** Masse en kg. */
export function kg(v: number): string {
  return f1(v);
}

/** Épaisseur ou petite dimension, au dixième si nécessaire. */
export function dim(v: number): string {
  return Number.isInteger(v) ? f0(v) : f1(v);
}

/** Périmètre mm → m²/m (surface développée par mètre linéaire). */
export function m2parM(v: number): string {
  return f3(v / 1000);
}

/** Le jour du poste, et non celui de Greenwich : à 23 h, ce n'est pas le même. */
export function jourLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Un message écrit pour être cité devient une phrase : une majuscule, un point. */
export const enPhrase = (x: string): string => x.replace(/^\p{Ll}/u, (c) => c.toUpperCase()).replace(/([^.!?…])$/, '$1.');
