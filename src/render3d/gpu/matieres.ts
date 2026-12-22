import * as THREE from 'three';
import { COULEUR_SELECTION } from '../colorMaps';
import { PIXEL_ARETE, PIXEL_FANTOME, PIXEL_NU, PIXEL_SURFACE, SOMMET_ARETE, SOMMET_NU, SOMMET_SURFACE } from './nuanceurs/pieces';
import { PIXEL_CAPUCHON, PIXEL_FOND, PIXEL_SOL, PIXEL_TRANCHE, SOMMET_ECRAN, SOMMET_PLAN } from './nuanceurs/decor';
import { ETAT, type Surface } from './table';

/**
 * MATIÈRES ET LUMIÈRE — les réglages de l'image, et les matériaux qui la dessinent.
 *
 * ⚠ Un métal ne s'éclaire pas, il REFLÈTE. Ce qui lui donne sa matière, c'est ce
 * qu'il renvoie : un ciel clair, un sol sombre, et trois grandes fenêtres dont les
 * reflets glissent sur les arrondis quand on tourne.
 */

/** Direction du soleil : la face d'un long pan est éclairée, le pignon à l'ombre. */
export const VERS_SOLEIL = new THREE.Vector3(-0.55, -0.75, 1.1).normalize();

const vecteurs = (n: number): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());

/** Uniformes communs à tous les nuanceurs : un seul objet par nom, partagé. */
export function creerUniformes() {
  return {
    uTable: { value: null as THREE.Texture | null },
    uFixations: { value: null as THREE.Texture | null },
    uEchelle: { value: 1 },
    uVue: { value: new THREE.Vector4() },
    uTaille: { value: new THREE.Vector2(1, 1) },
    uAffinage: { value: 0 },
    uCoupe: { value: new THREE.Vector4(0, 0, 0, 1) },

    uCiel: { value: new THREE.Color(1.05, 1.08, 1.14) },
    uSol: { value: new THREE.Color(0.52, 0.5, 0.47) },
    uSoleil: { value: new THREE.Color(1.5, 1.42, 1.28) },
    uBoite: {
      value: [
        new THREE.Vector4(...new THREE.Vector3(0.25, -0.35, 0.9).normalize().toArray(), 9),
        new THREE.Vector4(...new THREE.Vector3(-0.85, -0.4, 0.38).normalize().toArray(), 22),
        new THREE.Vector4(...new THREE.Vector3(0.7, 0.68, 0.22).normalize().toArray(), 26),
      ],
    },
    uEclat: { value: [new THREE.Vector3(1.3, 1.32, 1.38), new THREE.Vector3(1.9, 1.85, 1.75), new THREE.Vector3(1.1, 1.15, 1.25)] },
    uOmbres: { value: null as THREE.Texture | null },
    uVersOmbre: { value: Array.from({ length: 4 }, () => new THREE.Matrix4()) },
    uTuile: { value: vecteurs(4) },
    uVersLumiere: { value: Array.from({ length: 4 }, () => VERS_SOLEIL.clone()) },
    uMaille: { value: [1, 1, 1, 1] },
    uGainCiel: { value: 1 },

    uBoulonTeinte: { value: new THREE.Color() },
    uBoulonMatiere: { value: new THREE.Vector2() },
    uTeinteSelection: { value: new THREE.Color(COULEUR_SELECTION) },
    uTeinteFantome: { value: new THREE.Color() },
    uTrait: { value: new THREE.Vector4() },

    uFondHaut: { value: new THREE.Color() },
    uFondBas: { value: new THREE.Color() },
    uGrilleMajeure: { value: new THREE.Vector4() },
    uGrilleMineure: { value: new THREE.Vector4() },
    uEtendue: { value: new THREE.Vector4() },
    uEclaircie: { value: 1 },
    uDiagonale: { value: new THREE.Vector4(1, 0, 0, 100) },
    uHachure: { value: new THREE.Color() },
    uMatiere: { value: new THREE.Color() },
  };
}

export type Uniformes = ReturnType<typeof creerUniformes>;

/** Couleur d'ÉCRAN : ses composantes sont celles qu'on lit, sans passer en lumière. */
export function teinteEcran(c: THREE.Color, valeur: THREE.ColorRepresentation): THREE.Color {
  return c.set(valeur).convertLinearToSRGB();
}

interface Reglages extends Omit<THREE.ShaderMaterialParameters, 'uniforms' | 'defines'> {
  readonly etat?: number;
  readonly boulons?: boolean;
}

export class Matieres {
  /** Matériaux que la coupe rabote : ils seuls portent l'écartement des pixels. */
  private readonly coupes: THREE.RawShaderMaterial[] = [];
  private readonly toutes: THREE.RawShaderMaterial[] = [];

  readonly fond: THREE.RawShaderMaterial;
  readonly surface: THREE.RawShaderMaterial;
  /** Tôles de l'enveloppe : la même, sans le recul (voir `PLAQUER`). */
  readonly tole: THREE.RawShaderMaterial;
  readonly boulons: THREE.RawShaderMaterial;
  readonly aretes: THREE.RawShaderMaterial;
  readonly sol: THREE.RawShaderMaterial;
  readonly capuchon: THREE.RawShaderMaterial;
  /** Trait qui cerne la matière tranchée. */
  readonly tranche: THREE.RawShaderMaterial;
  /** Faces arrière puis avant, comptées au pochoir ; pièces, puis boulons. */
  readonly pochoirs: readonly { readonly pieces: THREE.RawShaderMaterial; readonly boulons: THREE.RawShaderMaterial }[];
  readonly fantomeProfondeur: THREE.RawShaderMaterial;
  readonly fantome: THREE.RawShaderMaterial;
  readonly aretesFantomes: THREE.RawShaderMaterial;
  readonly ombrePieces: THREE.RawShaderMaterial;
  readonly ombreBoulons: THREE.RawShaderMaterial;

  constructor(
    private readonly u: Uniformes,
    /** L'image est calculée par le processeur, sans carte graphique. */
    private readonly logiciel: boolean,
  ) {
    this.fond = this.creer(SOMMET_ECRAN, PIXEL_FOND, { depthTest: false, depthWrite: false });
    // Les surfaces reculent d'un cheveu : leurs arêtes passent devant sans pointiller.
    const recul = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
    this.surface = this.coupable(SOMMET_SURFACE, PIXEL_SURFACE, recul);
    this.tole = this.coupable(SOMMET_SURFACE, PIXEL_SURFACE, {});
    this.boulons = this.coupable(SOMMET_SURFACE, PIXEL_SURFACE, { boulons: true });
    const voile = { transparent: true, depthWrite: false, ...PREMULTIPLIE };
    this.aretes = this.coupable(SOMMET_ARETE, PIXEL_ARETE, voile);
    this.sol = this.creer(SOMMET_PLAN, PIXEL_SOL, {});

    const compter = (side: THREE.Side, op: THREE.StencilOp): Reglages => ({
      side,
      colorWrite: false,
      depthWrite: false,
      depthTest: false,
      stencilWrite: true,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: op,
    });
    this.pochoirs = [
      compter(THREE.BackSide, THREE.IncrementWrapStencilOp),
      compter(THREE.FrontSide, THREE.DecrementWrapStencilOp),
    ].map((r) => ({
      pieces: this.coupable(SOMMET_NU, PIXEL_NU, r),
      boulons: this.coupable(SOMMET_NU, PIXEL_NU, { ...r, boulons: true }),
    }));
    this.capuchon = this.creer(SOMMET_PLAN, PIXEL_CAPUCHON, {
      side: THREE.DoubleSide,
      stencilWrite: true,
      stencilRef: 0,
      stencilFunc: THREE.NotEqualStencilFunc,
      ...recul,
    });

    this.tranche = this.creer(SOMMET_PLAN, PIXEL_TRANCHE, voile);

    const fantome = { etat: ETAT.fantome, transparent: true, ...recul };
    this.fantomeProfondeur = this.coupable(SOMMET_SURFACE, PIXEL_FANTOME, { ...fantome, colorWrite: false });
    this.fantome = this.coupable(SOMMET_SURFACE, PIXEL_FANTOME, { ...fantome, ...voile });
    this.aretesFantomes = this.coupable(SOMMET_ARETE, PIXEL_ARETE, { etat: ETAT.fantome, ...voile });

    // Des deux côtés : une tôle fine garde son ombre quand la lumière la rase.
    const ombre = { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 };
    this.ombrePieces = this.coupable(SOMMET_NU, PIXEL_NU, ombre);
    this.ombreBoulons = this.coupable(SOMMET_NU, PIXEL_NU, { ...ombre, boulons: true });
  }

  creer(sommet: string, pixel: string, { etat = ETAT.opaque, boulons = false, ...r }: Reglages): THREE.RawShaderMaterial {
    const m = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: sommet,
      fragmentShader: pixel,
      uniforms: { ...this.u, uEtat: { value: etat } },
      defines: { ...(boulons && { BOULONS: 1 }), ...(this.logiciel && { LOGICIEL: 1 }) },
      ...r,
    });
    this.toutes.push(m);
    return m;
  }

  /** Matériau que la coupe rabote, suivi d'elle. */
  coupable(sommet: string, pixel: string, r: Reglages): THREE.RawShaderMaterial {
    const m = this.creer(sommet, pixel, r);
    this.coupes.push(m);
    return m;
  }

  /**
   * ⚠ Écarter un pixel prive la carte de son tri de profondeur anticipé : le test
   * n'est compilé que lorsqu'une coupe est posée.
   */
  couper(oui: boolean): void {
    for (const m of this.coupes) {
      if ('COUPER' in m.defines === oui) continue;
      if (oui) m.defines['COUPER'] = 1;
      else delete m.defines['COUPER'];
      m.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const m of this.toutes) m.dispose();
  }
}

/** Couleurs prémultipliées, sur les deux sorties à la fois. */
export const PREMULTIPLIE = {
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

export function appliquerBoulon(u: Uniformes, s: Surface): void {
  u.uBoulonTeinte.value.set(s.couleur);
  u.uBoulonMatiere.value.set(s.metal, s.rugosite);
}
