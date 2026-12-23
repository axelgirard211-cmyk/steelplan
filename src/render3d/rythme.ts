/**
 * RYTHME — quand dessiner, et quoi.
 *
 * ⚠ Une boucle continue redessinait soixante fois par seconde une scène immobile
 * et tenait la carte graphique occupée pendant qu'on saisissait dans l'onglet
 * voisin. On ne dessine qu'à la demande :
 *  - une image vive tant que quelque chose bouge ;
 *  - puis, quand tout se pose, une seconde d'images fines qui s'ajoutent ;
 *  - puis plus rien. Un survol ne refait que le calque posé par-dessus.
 */

export interface Images {
  /** Avance les mouvements en cours ; vrai s'il en reste. */
  avancer(t: number): boolean;
  /** Image vive, complète. */
  dessiner(): void;
  /** L'image vive est à l'écran : l'affinage peut en partir. */
  commencer(): void;
  /** Une image fine de plus, montrée ; vrai quand il n'en faut plus. */
  affiner(): boolean;
  /** Remontre l'image affinée, avec un calque à jour. */
  presenter(): void;
}

/** Calme qu'il faut avant d'affiner (ms). */
const CALME = 160;
/** Une image fine qui prend plus que cela gênerait la main : on y renonce. */
const TROP_LENT = 140;

type Phase = 'vive' | 'fine' | 'finie';

export class Rythme {
  private image = 0;
  private minuterie = 0;
  private arrete = false;
  private sale = false;
  private calque = false;
  private phase: Phase = 'vive';
  private prete = false;
  private dernier = 0;
  private lentes = 0;

  constructor(
    private readonly i: Images,
    /** La machine peut-elle affiner sans se faire sentir ? */
    private capable = true,
  ) {}

  /** La scène a changé : tout est à redessiner. */
  demander(): void {
    this.sale = true;
    this.tramer();
  }

  /** Seul ce qui est posé par-dessus a changé : survol, mesure, repère. */
  demanderCalque(): void {
    this.calque = true;
    this.tramer();
  }

  /** Définitif : la scène est libérée, plus rien ne doit être dessiné. */
  arreter(): void {
    this.arrete = true;
    cancelAnimationFrame(this.image);
    clearTimeout(this.minuterie);
  }

  private tramer(): void {
    if (this.image !== 0 || this.arrete) return;
    this.image = requestAnimationFrame(this.trame);
  }

  private readonly trame = (t: number): void => {
    this.image = 0;
    const encore = this.i.avancer(t);
    if (this.sale || encore) {
      this.sale = encore;
      this.calque = false;
      this.phase = 'vive';
      this.i.dessiner();
      this.reposer();
      if (encore) this.tramer();
      return;
    }
    if (this.phase === 'fine') this.affiner(t);
    else if (this.calque) {
      if (this.phase === 'finie') this.i.presenter();
      else this.i.dessiner();
    }
    this.calque = false;
  };

  /** Attend que la vue se pose pour affiner. */
  private reposer(): void {
    clearTimeout(this.minuterie);
    if (!this.capable) return;
    this.minuterie = window.setTimeout(() => {
      this.phase = 'fine';
      this.prete = false;
      this.lentes = 0;
      this.tramer();
    }, CALME);
  }

  private affiner(t: number): void {
    if (!this.prete) {
      // Le navigateur n'a pas gardé l'image vive : on la refait pour en partir.
      this.i.dessiner();
      this.i.commencer();
      this.prete = true;
    } else if (t - this.dernier > TROP_LENT) {
      this.lentes += 1;
      if (this.lentes >= 3) {
        this.capable = false;
        this.phase = 'vive';
        this.i.dessiner();
        return;
      }
    }
    this.dernier = t;
    if (this.i.affiner()) this.phase = 'finie';
    else this.tramer();
  }
}
