/**
 * Pourquoi un poste change. Sans cette raison, une proposition qui ALOURDIT une
 * pièce déjà vérifiée paraît arbitraire, et c'est tout le reste qu'on cesse de
 * croire.
 */
export type MotifChangement =
  /** L'ancien profil dépassait la cible : il fallait renforcer. */
  | 'renfort'
  /** L'ancien profil tenait, un plus léger tient aussi. */
  | 'allegement'
  /** L'ancien profil tenait au calcul mais était trop élancé pour être monté. */
  | 'elancement'
  /** L'ancien profil tenait au calcul mais n'avait pas la place de ses boulons. */
  | 'place'
  /**
   * L'ancien profil tenait, et ne tient plus une fois les AUTRES postes changés : un
   * chevêtre à la hauteur de lisses allégées, un entrait que le poteau soulage moins.
   */
  | 'suite';

export const MOTIFS: Readonly<Record<MotifChangement, string>> = {
  renfort: 'insuffisant',
  allegement: 'allégement',
  elancement: 'trop élancé pour être monté',
  place: 'trop étroit pour ses boulons',
  suite: 'suit les autres changements',
};
