/**
 * SOLIDE — la forme d'une pièce, dans SON repère, prête à dessiner.
 *
 * ⚠ Rien ici ne connaît `three` ni la place de la pièce dans le bâtiment. Un
 * hangar compte quatre cents barres pour trente-cinq formes : chaque forme n'est
 * taillée qu'une fois, puis posée autant de fois qu'il le faut. C'est ce qui fait
 * tomber la reconstruction de la vue de 260 ms à une dizaine.
 *
 * Les faces sont tournées hors du métal et le solide est FERMÉ : la coupe
 * dynamique compte les parois traversées pour savoir où remplir la matière, et
 * une seule face manquante y ouvrirait un trou.
 */
export interface Solide {
  /** x, y, z par sommet (mm). */
  readonly positions: Float32Array;
  /**
   * nx, ny, nz, et une quatrième valeur, normalisées sur 16 bits. La quatrième
   * dit quelle part du ciel voit le sommet (0 : au fond d'un angle, 1 : à l'air
   * libre) — ou, sur un cordon, l'abscisse le long du dépôt.
   */
  readonly normales: Int16Array;
  readonly indices: Uint32Array;
  /** Arêtes vives : deux points par trait, 6 valeurs. */
  readonly aretes: Float32Array;
  /** Points où accrocher une mesure : x, y, z, nature (voir `NATURE`). */
  readonly accroches: Float32Array;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

/** Nature d'un point d'accrochage. */
export const NATURE = { sommet: 0, centre: 1 } as const;

const UNITE = 32767;

/** Assemble un solide face par face. */
export class Tailleur {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly i: number[] = [];
  private readonly a: number[] = [];
  private readonly acc: number[] = [];

  /** Ajoute un sommet et rend son rang. */
  sommet(x: number, y: number, z: number, nx: number, ny: number, nz: number, ouvert = 1): number {
    this.p.push(x, y, z);
    this.n.push(Math.round(nx * UNITE), Math.round(ny * UNITE), Math.round(nz * UNITE), Math.round(ouvert * UNITE));
    return this.p.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.i.push(a, b, c);
  }

  /** Quadrilatère a-b-c-d, parcouru en sens trigonométrique vu de dehors. */
  quad(a: number, b: number, c: number, d: number): void {
    this.i.push(a, b, c, a, c, d);
  }

  arete(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.a.push(x0, y0, z0, x1, y1, z1);
  }

  accroche(x: number, y: number, z: number, nature: number): void {
    this.acc.push(x, y, z, nature);
  }

  solide(): Solide {
    const positions = new Float32Array(this.p);
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < positions.length; k += 3) {
      for (let c = 0; c < 3; c++) {
        const v = positions[k + c] as number;
        if (v < (min[c] as number)) min[c] = v;
        if (v > (max[c] as number)) max[c] = v;
      }
    }
    return {
      positions,
      normales: new Int16Array(this.n),
      indices: new Uint32Array(this.i),
      aretes: new Float32Array(this.a),
      accroches: new Float32Array(this.acc),
      min,
      max,
    };
  }
}

/** Volume enfermé par le solide (mm³) : positif si toutes ses faces regardent dehors. */
export function volume(s: Solide): number {
  const p = s.positions;
  let v = 0;
  for (let k = 0; k < s.indices.length; k += 3) {
    const a = (s.indices[k] as number) * 3;
    const b = (s.indices[k + 1] as number) * 3;
    const c = (s.indices[k + 2] as number) * 3;
    const ax = p[a] as number, ay = p[a + 1] as number, az = p[a + 2] as number;
    const bx = p[b] as number, by = p[b + 1] as number, bz = p[b + 2] as number;
    const cx = p[c] as number, cy = p[c + 1] as number, cz = p[c + 2] as number;
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v / 6;
}
