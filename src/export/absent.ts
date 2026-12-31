/**
 * Dépendances FACULTATIVES de jsPDF que SteelPlan n'emploie pas : la capture
 * d'une page HTML et le dessin d'un SVG. Les planches sont tracées trait par
 * trait. Sans ce remplacement (voir `vite.config.ts`), l'application emportait
 * 380 ko de code que rien n'appelle.
 */
export default function absent(): never {
  throw new Error('Fonction de jsPDF non embarquée dans SteelPlan.');
}
