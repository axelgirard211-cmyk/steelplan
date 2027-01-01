import { dessiner, RIEN, type EtatDuDessin } from './dessin';
import type { Geste } from './gestes';
import { NavigationSurLaFeuille } from './navigation';
import type { RegardSurLaFeuille } from './regard';

/**
 * TABLE À DESSIN — la feuille, telle qu'elle s'imprimera, et par-dessus elle ce que la main
 * est en train de faire.
 *
 * ⚠ La feuille est l'image SVG même de l'aperçu et du PDF : seule sa fenêtre (`viewBox`)
 * suit le regard, sans qu'on la reconstruise. Tout le reste est sur une toile à part, que
 * l'on efface et redessine à chaque mouvement.
 */
export class TableADessin {
  /** Ce qu'il y a à dessiner par-dessus. */
  dessin: () => EtatDuDessin = () => RIEN;
  private readonly feuille = document.createElement('div');
  private readonly toile = document.createElement('canvas');
  private readonly ctx = this.toile.getContext('2d');
  private readonly navigation: NavigationSurLaFeuille;
  private readonly surTaille: ResizeObserver;
  private readonly cesser: () => void;
  private papier = '#ffffff';
  private image = 0;

  constructor(
    readonly dom: HTMLElement,
    readonly regard: RegardSurLaFeuille,
    /** À qui est le glissé qui commence : à la vue, ou à l'outil. */
    geste: (e: PointerEvent) => Geste | null,
  ) {
    this.feuille.className = 'table-feuille';
    this.toile.className = 'table-calque';
    this.toile.setAttribute('aria-hidden', 'true');
    dom.append(this.feuille, this.toile);
    this.navigation = new NavigationSurLaFeuille(dom, regard, geste);
    this.cesser = regard.ecouter(() => this.redessiner());
    // ⚠ Mesurée tout de suite, sans attendre l'observateur : il ne parle qu'au prochain
    // affichage, et d'ici là le pointeur et le dessin auraient deux échelles.
    this.mesurer();
    this.surTaille = new ResizeObserver(() => this.mesurer());
    this.surTaille.observe(dom);
  }

  private mesurer(): void {
    this.regard.mesurer(this.dom.clientWidth, this.dom.clientHeight);
    this.redessiner();
  }

  /** La main déplace la vue. */
  get occupee(): boolean {
    return this.navigation.occupee;
  }

  /** Pose cette feuille sur la table. */
  montrer(svg: string, papier: string): void {
    this.papier = papier;
    this.feuille.innerHTML = svg;
    const s = this.feuille.firstElementChild;
    s?.setAttribute('width', '100%');
    s?.setAttribute('height', '100%');
    s?.setAttribute('preserveAspectRatio', 'none');
    this.cadrer();
    this.redessiner();
  }

  private cadrer(): void {
    const { regard } = this;
    const s = this.feuille.firstElementChild;
    if (s && s.getAttribute('viewBox') !== regard.viewBox) s.setAttribute('viewBox', regard.viewBox);
  }

  /** À la prochaine image : vingt raisons de redessiner n'en font qu'un dessin. */
  readonly redessiner = (): void => {
    if (this.image === 0) this.image = requestAnimationFrame(this.peindre);
  };

  private readonly peindre = (): void => {
    this.image = 0;
    this.cadrer();
    const { ctx, toile, regard } = this;
    const { l, h } = regard.taille;
    const densite = window.devicePixelRatio || 1;
    const [largeur, hauteur] = [Math.round(l * densite), Math.round(h * densite)];
    if (toile.width !== largeur) toile.width = largeur;
    if (toile.height !== hauteur) toile.height = hauteur;
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, largeur, hauteur);
    ctx.scale(densite, densite);
    dessiner(ctx, regard, this.dessin(), this.papier);
  };

  dispose(): void {
    cancelAnimationFrame(this.image);
    this.surTaille.disconnect();
    this.cesser();
    this.navigation.dispose();
    this.feuille.remove();
    this.toile.remove();
  }
}
