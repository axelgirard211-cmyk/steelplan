import { decimal } from '../math/nombre';
import { leftSlopeRad, rightSlopeRad } from './grid';
import { systemeEnveloppe } from './enveloppe';
import type { ProjectParams } from './project';

/** Saillie d'égout au-delà de laquelle l'élément est en porte-à-faux (mm). */
const SAILLIE_MAXI = 1000;

/**
 * Contrôles de la couverture et du bardage.
 *
 * ⚠ Presque tous sont des AVERTISSEMENTS : l'enveloppe se chiffre et se dessine,
 * elle ne porte rien. Une pente trop faible pour un panneau est une erreur de
 * couvreur, pas une raison de suspendre les plans de charpente. Seule une
 * saillie aberrante bloque, parce que le calepinage la découperait en milliers
 * d'éléments.
 */
export function verifierEnveloppe(
  p: ProjectParams,
  trameValide: boolean,
  err: (path: string, message: string) => void,
  warn: (path: string, message: string) => void,
): void {
  const { couverture: c, bardage: b } = p.enveloppe;
  if (!(c.saillieEgout >= 0 && c.saillieEgout <= SAILLIE_MAXI)) {
    err('enveloppe.couverture.saillieEgout', `Saillie à l’égout attendue entre 0 et ${SAILLIE_MAXI} mm.`);
  }

  if (c.enabled) {
    const s = systemeEnveloppe(c.systeme);
    if (!p.secondary.purlins.enabled) {
      warn('enveloppe.couverture', 'Couverture sans pannes : rien ne la porte. Activer les pannes, ou retirer la couverture.');
    }
    const pente = 100 * Math.tan(Math.min(leftSlopeRad(p.grid), p.grid.roofType === 'monopente' ? Infinity : rightSlopeRad(p.grid)));
    if (trameValide && pente < s.penteMin - 1e-6) {
      warn(
        'enveloppe.couverture.systeme',
        `Pente de ${decimal(pente, 1)} % : ${s.court} se pose couramment à partir de ${s.penteMin} %. À valider sur la fiche du fabricant.`,
      );
    }
    /*
     * ⚠ La charge permanente se saisit à part, et c'est elle que la charpente a
     * vérifiée. Choisir ici une couverture plus lourde ne la change pas : le
     * dossier annoncerait une étanchéité de 31 kg/m² sur une structure calculée
     * pour un bac de 6.
     */
    const poids = (s.masse * 9.81) / 1000;
    if (poids > p.loads.loads.permanent + 1e-9) {
      warn(
        'enveloppe.couverture.systeme',
        `${s.court} pèse ${nombre(poids)} kN/m², plus que la charge permanente vérifiée (${nombre(p.loads.loads.permanent)} kN/m²) : la relever dans « Charges et critères ».`,
      );
    }
  }

  if (b.enabled) {
    const pignons = b.pignonOuest || b.pignonEst;
    if (!p.secondary.rails.enabled) {
      warn('enveloppe.bardage', 'Bardage sans lisses : rien où le fixer, il n’est ni dessiné ni chiffré. Activer les lisses, ou retirer le bardage.');
    } else if (pignons && !p.secondary.rails.onGables) {
      warn('enveloppe.bardage', 'Pignons sans lisses : leur bardage n’est ni dessiné ni chiffré. Poser des lisses au pignon, ou les décocher.');
    }
  }
}

function nombre(v: number): string {
  return decimal(v, 2);
}
