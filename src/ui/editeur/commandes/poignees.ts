import { estAnnotation, inscription } from '../../../core/drawing/annotations';
import { longueurDe, rayonDe } from '../../../core/drawing/mesures2d';
import { poigneesDe, type Poignee } from '../../../core/drawing/operations2d';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { pt, type Pt } from '../../../core/drawing/scene';
import { direction, type Suivi } from '../../../core/drawing/viseur2d';
import type { Planche } from '../planche';
import type { Changement, Commande, Poste } from './conversation';
import { ecart, mesure, mm, point, type Choisie, type Fin, type Point } from './demandes';
import { combien, pasEcrit } from './mouvoir';

/**
 * POIGNÉES — les carrés d'un objet choisi, que l'on attrape et que l'on tire. Chacune
 * est une petite commande, avec ses accrochages et sa saisie au clavier.
 */
export interface PoigneeDObjet extends Poignee {
  readonly cle: string;
}

/** Au-delà, elles cachent le dessin. */
const OBJETS_A_POIGNEES = 30;

export function poigneesDesObjets(planche: Planche, cles: readonly string[]): PoigneeDObjet[] {
  if (cles.length > OBJETS_A_POIGNEES) return [];
  return cles.flatMap((cle) => {
    const x = planche.objet(cle);
    return x ? poigneesDe(x.source).map((q) => ({ ...q, cle })) : [];
  });
}

/** Ce qui se tire avec cette poignée : elle, et celles des autres objets choisis qui sont au même point. Les traits qui se touchent restent joints. */
export function solidaires(prise: PoigneeDObjet, toutes: readonly PoigneeDObjet[]): PoigneeDObjet[] {
  const l = [prise];
  for (const x of toutes) if (!x.cote && !prise.cote && ecart(x.p, prise.p) < 0.01 && l.every((y) => y.cle !== x.cle)) l.push(x);
  return l;
}

/** Le long de l'objet que l'on tire, ou d'équerre : c'est ainsi qu'un trait s'allonge. */
function axesDe(e: EntiteDessin, p: Pt): readonly Suivi[] {
  const l = e.kind === 'ligne' ? [e.a, e.b] : e.kind === 'polyligne' ? e.points : [];
  const i = l.findIndex((q) => ecart(q, p) < 1e-6);
  const voisins = i < 0 ? l.slice(0, 2) : [l[i - 1] ?? (e.kind === 'polyligne' && e.fermee ? l[l.length - 1] : undefined), l[i + 1] ?? (e.kind === 'polyligne' && e.fermee ? l[0] : undefined)];
  return voisins.flatMap((q) => {
    const u = q && direction(q, i < 0 ? (l[1] as Pt) : p);
    return u ? [{ dir: u, nom: 'le long du trait' }] : [];
  });
}

/** Ce qui se lit pendant que l'on tire : ce que l'objet mesure désormais, ou de combien on l'a mené. */
function lecture(poste: Poste, avant: EntiteDessin, apres: EntiteDessin, de: Pt, a: Pt): string {
  const { regle } = poste.planche();
  if (apres.kind === 'ligne' && avant.kind === 'ligne' && Math.abs(ecart(apres.a, apres.b) - ecart(avant.a, avant.b)) > 1e-9) return mesure(poste, apres.a, apres.b, longueurDe(regle.enVrai(apres)) as number);
  if (apres.kind === 'cercle' && avant.kind === 'cercle' && apres.r !== avant.r) return `R${mm(rayonDe(apres) * regle.de(apres))}`;
  if (apres.kind === 'arc' && avant.kind === 'arc' && apres.r !== avant.r) return `R${mm(apres.r * regle.de(apres))}`;
  if (estAnnotation(apres) && apres.kind !== 'repere') return inscription(apres);
  return pasEcrit(poste, de, a);
}

/** Attraper des poignées, et les mener ailleurs. */
export function* tirer(poste: Poste, prises: readonly PoigneeDObjet[]): Commande {
  const [x] = prises;
  const objet = poste.planche().objet(x?.cle);
  if (!x || !objet) return;
  const cles = prises.map((g) => g.cle);
  const tires = (q: Pt): { readonly cle: string; readonly neuf: EntiteDessin }[] => prises.map((g) => ({ cle: g.cle, neuf: poste.planche().regle.mesurer(g.vers(pt(g.p.x + q.x - x.p.x, g.p.y + q.y - x.p.y))) }));
  const avecLeurFond = (q: Pt): Changement[] => tires(q).flatMap((t) => poste.planche().change(t.cle, t.neuf));
  const nom = prises.length > 1 ? combien(cles) : x.cote ? 'le côté' : 'le point';
  let copie = false;
  for (;;) {
    const enCopie: boolean = copie;
    const b: Point | Choisie | Fin = yield* point(poste, {
      invite: `${enCopie ? 'Copier en tirant' : 'Tirer'} ${nom} — nouvelle position, ou distance`,
      base: x.p,
      axes: axesDe(objet.source, x.p),
      options: [{ mot: 'C', libelle: enCopie ? 'changer l’original' : 'garder l’original' }],
      apercu: (v) => {
        const l = tires(v.p);
        return { traces: l.map((t) => t.neuf), retire: enCopie ? [] : prises.flatMap((g) => poste.planche().objet(g.cle)?.source ?? []), texte: lecture(poste, objet.source, (l[0] as { neuf: EntiteDessin }).neuf, x.p, v.p) };
      },
    });
    if (b.type === 'fin') return;
    if (b.type === 'option') {
      copie = !copie;
      continue;
    }
    const l = avecLeurFond(b.p);
    if (enCopie) {
      const planche = poste.planche();
      const modeles = l.flatMap((c) => planche.element(c.cle)?.source ?? []);
      poste.ecrire(`Copier ${combien(cles)}`, [], [], { copies: [{ modeles, copies: l.flatMap((c) => c.par), regle: planche.regle, papier: 1, vrai: 1 }] });
      continue;
    }
    poste.ecrire(`Tirer ${combien(cles)}`, l);
    return;
  }
}
