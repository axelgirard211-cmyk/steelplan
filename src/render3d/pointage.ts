import * as THREE from 'three';
import type { Vec3 } from '../core/math/vec3';
import { projection, type Projeter, type Traceur } from './calque';
import { marquer } from './metre';
import { GLISSE } from './navigation';
import type { SteelScene } from './scene';

/**
 * POINTAGE 3D — désigner un point du modèle au pointeur, accroché.
 *
 * ⚠ Une barre posée « à l'œil » dans une vue en perspective n'a aucune chance
 * d'aboutir où l'on croit : rien, sur l'écran, ne dit à quelle profondeur est le
 * pointeur. Le point est donc toujours un point DU MODÈLE — extrémité ou milieu
 * d'une barre, point de travail d'un nœud —, choisi parmi ceux qui se projettent
 * sous le pointeur. C'est l'accrochage aux objets des logiciels de DAO 3D.
 */

export interface PointCible {
  readonly p: Vec3;
  readonly nature: 'extremite' | 'milieu';
}

/** Distance d'accrochage à l'écran (px). */
const RAYON_PX = 14;

const enVecteur = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p.x, p.y, p.z);

export class Pointage implements Traceur {
  private cibles: PointCible[] = [];
  private actif = false;
  private depart: THREE.Vector3 | null = null;
  private vise: PointCible | null = null;
  private appui = { x: 0, y: 0 };
  private readonly retirer: () => void;

  constructor(
    private readonly s: SteelScene,
    private readonly rappels: { onSurvol(c: PointCible | null): void; onPoint(c: PointCible): void },
  ) {
    this.retirer = s.ajouterTraceur(this);
    s.dom.addEventListener('pointermove', this.surDeplacement);
    s.dom.addEventListener('pointerdown', this.surAppui);
    s.dom.addEventListener('pointerup', this.surRelache);
  }

  /** Points auxquels on peut s'accrocher : extrémités et milieux des barres. */
  setCibles(barres: readonly { start: Vec3; end: Vec3 }[]): void {
    const vus = new Set<string>();
    const out: PointCible[] = [];
    const pousser = (p: Vec3, nature: PointCible['nature']): void => {
      const cle = `${Math.round(p.x)}|${Math.round(p.y)}|${Math.round(p.z)}`;
      if (vus.has(cle)) return;
      vus.add(cle);
      out.push({ p, nature });
    };
    for (const b of barres) {
      pousser(b.start, 'extremite');
      pousser(b.end, 'extremite');
    }
    for (const b of barres) pousser({ x: (b.start.x + b.end.x) / 2, y: (b.start.y + b.end.y) / 2, z: (b.start.z + b.end.z) / 2 }, 'milieu');
    this.cibles = out;
  }

  /** Active le pointage ; `depart` tire l'élastique depuis un premier point. */
  setActif(actif: boolean, depart: Vec3 | null = null): void {
    this.actif = actif;
    this.depart = depart ? enVecteur(depart) : null;
    if (!actif) this.vise = null;
    this.s.demanderCalque();
  }

  dispose(): void {
    this.retirer();
    this.s.dom.removeEventListener('pointermove', this.surDeplacement);
    this.s.dom.removeEventListener('pointerdown', this.surAppui);
    this.s.dom.removeEventListener('pointerup', this.surRelache);
  }

  get utile(): boolean {
    return this.actif && (this.vise !== null || this.depart !== null);
  }

  tracer(ctx: CanvasRenderingContext2D, projeter: Projeter): void {
    const vise = this.vise && enVecteur(this.vise.p);
    const [a, b] = [this.depart && projeter(this.depart), vise && projeter(vise)];
    if (a && b) {
      ctx.lineCap = 'round';
      for (const [largeur, couleur] of [
        [5, 'rgba(255,255,255,0.8)'],
        [2.5, '#12855a'],
      ] as const) {
        ctx.lineWidth = largeur;
        ctx.strokeStyle = couleur;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    if (this.depart) marquer(ctx, projeter, { p: this.depart, accroche: 'sommet' });
    if (vise) marquer(ctx, projeter, { p: vise, accroche: this.vise?.nature === 'milieu' ? 'milieu' : 'sommet' });
  }

  /** Cible la plus proche du pointeur à l'écran, les plus proches de l'œil d'abord à égalité. */
  private viser(e: PointerEvent): PointCible | null {
    const r = this.s.dom.getBoundingClientRect();
    const [px, py] = [e.clientX - r.left, e.clientY - r.top];
    const cam = this.s.camera;
    const projeter = projection(cam, r.width, r.height);
    const z = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 2);
    let best: PointCible | null = null;
    let dMin = RAYON_PX;
    let profondeur = Infinity;
    for (const c of this.cibles) {
      const p = enVecteur(c.p);
      const q = projeter(p);
      if (!q) continue; // derrière l'œil
      const d = Math.hypot(q.x - px, q.y - py);
      const w = -p.dot(z);
      if (d < dMin - 0.5 || (Math.abs(d - dMin) <= 0.5 && w < profondeur)) {
        dMin = d;
        profondeur = w;
        best = c;
      }
    }
    return best;
  }

  private readonly surDeplacement = (e: PointerEvent): void => {
    if (!this.actif) return;
    this.vise = this.viser(e);
    this.rappels.onSurvol(this.vise);
    this.s.demanderCalque();
  };

  private readonly surAppui = (e: PointerEvent): void => {
    this.appui = { x: e.clientX, y: e.clientY };
  };

  private readonly surRelache = (e: PointerEvent): void => {
    if (!this.actif || e.button !== 0) return;
    // Un glissé fait tourner la vue : ce n'est pas un pointage.
    if (Math.hypot(e.clientX - this.appui.x, e.clientY - this.appui.y) > GLISSE) return;
    const c = this.viser(e);
    if (c) this.rappels.onPoint(c);
  };
}
