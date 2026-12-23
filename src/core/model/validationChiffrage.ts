import type { ProjectParams } from './project';

/**
 * Contrôles de la grille de prix et du devis.
 *
 * ⚠ Des AVERTISSEMENTS seulement : un prix faux fausse le chiffre, jamais le
 * bâtiment, et ne doit pas suspendre les plans.
 */
export function verifierChiffrage(p: ProjectParams, warn: (path: string, message: string) => void): void {
  const px = p.prix;
  const prixNegatifs: [string, number, string][] = [
    ...Object.entries(px.acier).map(([n, v]): [string, number, string] => [`acier.${n}`, v, `acier ${n}`]),
    ['froid', px.froid, 'profils à froid'],
    ['boulon', px.boulon, 'boulon posé'],
    ['heureAtelier', px.heureAtelier, 'heure d’atelier'],
    ['heureParPiece', px.heureParPiece, 'temps par pièce'],
    ['peinture', px.peinture, 'peinture'],
    ['galvanisation', px.galvanisation, 'galvanisation'],
    ['transport', px.transport, 'transport'],
    ['montage', px.montage, 'montage'],
    ['faconnes', px.faconnes, 'façonnés'],
    ['gouttiere', px.gouttiere, 'gouttière'],
    ['portail', px.portail, 'portail'],
    ['porte', px.porte, 'porte'],
    ['chassis', px.chassis, 'châssis'],
    ...Object.entries(px.enveloppe).map(([n, v]): [string, number, string] => [`enveloppe.${n}`, v, `fourniture ${n}`]),
    ...Object.entries(px.poseEnveloppe).map(([n, v]): [string, number, string] => [`poseEnveloppe.${n}`, v, `pose ${n}`]),
  ];
  for (const [cle, v, libelle] of prixNegatifs) {
    if (!(v >= 0)) warn(`prix.${cle}`, `Prix négatif dans la grille (${libelle}) : le chiffrage est faux.`);
  }
  if (!(px.cadenceSoudure > 0)) warn('prix.cadenceSoudure', 'La cadence de soudure doit être positive, en mètres de cordon par heure.');
  for (const [cle, libelle] of [['fraisGeneraux', 'frais généraux'], ['aleas', 'aléas'], ['marge', 'marge']] as const) {
    if (!(px[cle] >= 0 && px[cle] <= 100)) warn(`prix.${cle}`, `Taux de ${libelle} hors de 0 à 100 % : à vérifier.`);
  }

  const d = p.devis;
  if (!(Number.isInteger(d.validite) && d.validite >= 1)) {
    warn('devis.validite', 'La validité du devis se compte en jours entiers, au moins un.');
  }
  for (const [cle, libelle] of [['remise', 'La remise'], ['tva', 'Le taux de TVA'], ['acompte', 'L’acompte']] as const) {
    if (!(d[cle] >= 0 && d[cle] <= 100)) warn(`devis.${cle}`, `${libelle} du devis sort de 0 à 100 % : à vérifier.`);
  }
  if (d.date !== '' && !dateLisible(d.date)) warn('devis.date', `Date du devis illisible (« ${d.date} ») : attendue au format AAAA-MM-JJ.`);
}

/** Une date AAAA-MM-JJ qui existe : le 31 février se lit bien, mais n'existe pas. */
export function dateLisible(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso;
}
