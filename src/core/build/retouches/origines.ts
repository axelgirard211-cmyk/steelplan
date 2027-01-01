import type { Member, MemberRole } from '../../geometry/member';
import { estAjoutee } from '../../model/retouches3d';
import type { StructuralModel } from '../types';

/** Les barres d'un rôle telles que le générateur les posait, avant que la main n'y touche. */
export function telsQueGeneres(model: StructuralModel, role: MemberRole): Member[] {
  // ⚠ Une barre ajoutée puis retaillée a, elle aussi, une origine : celle de la main.
  const generee = (m: Member): boolean => m.role === role && !estAjoutee(m.id);
  const la = new Set(model.members.map((m) => m.id));
  return [
    ...model.members.filter(generee).map((m) => model.origines.get(m.id) ?? m),
    ...[...model.origines.values()].filter((m) => generee(m) && !la.has(m.id)),
  ];
}
