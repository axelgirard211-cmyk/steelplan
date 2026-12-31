import { LOGO_MAX, verifierLogo } from '../../core/io/entreprise';
import type { Logo } from '../../core/model/entreprise';

/** Dimensions utiles d'un logo d'en-tête : 52 × 20 mm à 300 points par pouce, avec de la marge. */
const LARGEUR_MAX = 900;
const HAUTEUR_MAX = 450;

/**
 * Lit une image du poste et la réduit à la taille d'un en-tête.
 *
 * ⚠ Elle est REDESSINÉE, pas recopiée : une photo de douze mégapixels remplirait
 * le stockage du navigateur et chaque devis. Ce qui en sort est un PNG, ou un
 * JPEG sur fond blanc quand le PNG reste trop lourd.
 */
export async function lireLogo(fichier: Blob): Promise<Logo> {
  const url = URL.createObjectURL(fichier);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const k = Math.min(1, LARGEUR_MAX / image.naturalWidth, HAUTEUR_MAX / image.naturalHeight);
    const largeur = Math.max(1, Math.round(image.naturalWidth * k));
    const hauteur = Math.max(1, Math.round(image.naturalHeight * k));
    const toile = document.createElement('canvas');
    toile.width = largeur;
    toile.height = hauteur;
    const ctx = toile.getContext('2d');
    if (!ctx) throw new Error('dessin impossible dans ce navigateur');
    ctx.drawImage(image, 0, 0, largeur, hauteur);
    let src = toile.toDataURL('image/png');
    if (src.length > LOGO_MAX) {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, largeur, hauteur);
      src = toile.toDataURL('image/jpeg', 0.85);
    }
    const logo = verifierLogo({ src, largeur, hauteur });
    if (!logo) throw new Error('image trop lourde, même réduite');
    return logo;
  } finally {
    URL.revokeObjectURL(url);
  }
}
