import { mesurerDes, surfacesDe, type Surface } from '../../../core/drawing/contours2d';
import { emprise, suivreLeTexte, transformer, type Affine } from '../../../core/drawing/geometrie2d';
import { donner, semblables as seRessemblent, texteDe } from '../../../core/drawing/proprietes2d';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { pt, type Pt } from '../../../core/drawing/scene';
import { decimal, enSurface } from '../../../core/math/nombre';
import { sansAccent } from '../../dao/conversation';
import { optionDe } from '../../dao/demandes';
import type { Commande, Copie, Papiers, Poste, Reponse } from './conversation';
import { choisis, ebaucheDe, ecart, enVrai, mm, objet, point, texte, type Choisie, type Fin, type Point } from './demandes';
import { combien } from './mouvoir';
import { changer } from './proprietes';

/**
 * CHOISIR, EFFACER, RENDRE, MESURER, COLLER, et régler ce que l'on voit.
 */

export function* effacer(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Effacer');
  if (cles) poste.ecrire(`Effacer ${combien(cles)}`, poste.planche().avecLeurFond(cles).map((x) => ({ cle: x.cle, par: [] })));
}

/** Défait les retouches des objets choisis : la planche les redessine comme elle les avait faits. */
export function* rendre(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Remettre d’origine');
  if (cles && poste.rendre(cles) === 0) poste.dire('Remettre d’origine : aucun de ces objets n’est retouché. Ceux que vous avez tracés vous-même s’effacent.');
}

/* ---------------- Choisir ---------------- */

export function* tout(poste: Poste): Commande {
  poste.choisir(poste.planche().objets.map((x) => x.cle));
}

export function* precedente(poste: Poste): Commande {
  poste.choisir(poste.precedente());
}

const retenus = (l: readonly unknown[], quoi: string): string => `${l.length} objet${l.length > 1 ? 's' : ''} ${quoi}.`;

export function* semblables(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Semblables', 'choisissez un modèle de chaque sorte, puis Entrée');
  if (!cles) return;
  const planche = poste.planche();
  const modeles = cles.flatMap((cle) => planche.objet(cle)?.source ?? []);
  const l = planche.objets.filter((x) => modeles.some((m) => seRessemblent(m, x.source))).map((x) => x.cle);
  poste.choisir(l);
  poste.dire(retenus(l, l.length > 1 ? 'semblables' : 'semblable'));
}

const net = (s: string): string => sansAccent(s).replace(/\s+/g, '');

/** Un repère, ou n'importe quel mot de la planche. Le mot entier d'abord : « P1 » n'est pas « P12 ». */
export function* chercher(poste: Poste): Commande {
  const mot = yield* texte({ invite: 'Chercher — repère, ou texte de la planche' });
  if (!mot) return;
  const cherche = net(mot);
  const ecrits = poste.planche().objets.flatMap((x) => {
    const t = texteDe(x.source);
    return t ? [{ cle: x.cle, t: net(t) }] : [];
  });
  const exacts = ecrits.filter((x) => x.t === cherche);
  const l = (exacts.length > 0 ? exacts : ecrits.filter((x) => x.t.includes(cherche))).map((x) => x.cle);
  if (l.length === 0) return poste.dire(`Chercher : « ${mot} » n’est pas écrit sur cette planche.`);
  poste.choisir(l);
  poste.vue.cadrer(l);
  poste.dire(retenus(l, `pour « ${mot} »`));
}

export function* copierLesProprietes(poste: Poste): Commande {
  const m = yield* objet(poste, { invite: 'Copier les propriétés — objet modèle' });
  if (m.type !== 'objet') return;
  const { cle, source } = m.objet;
  for (;;) {
    const x = yield* objet(poste, { invite: 'Copier les propriétés — objets qui les reçoivent [Entrée pour finir]', apercu: () => ({ surligne: [cle] }) });
    if (x.type !== 'objet') return;
    const choisi = poste.selection().includes(x.objet.cle) ? poste.selection() : [x.objet.cle];
    changer(poste, `Copier les propriétés sur ${combien(choisi)}`, choisi, (e) => donner(source, e));
  }
}

/* ---------------- Mesurer ---------------- */

export function* mesurer(poste: Poste): Commande {
  const a = yield* point(poste, { invite: 'Distance — premier point' });
  if (a.type !== 'point') return;
  const b = yield* point(poste, { invite: 'Distance — second point', base: a.p, apercu: (v) => ({ aides: [[a.p, v.p]], texte: `${mm(enVrai(poste, ecart(a.p, v.p)))} mm` }) });
  if (b.type !== 'point') return;
  const [dx, dy, papier] = [b.p.x - a.p.x, b.p.y - a.p.y, ecart(a.p, b.p)];
  poste.dire(`Distance ${mm(enVrai(poste, papier))} mm — ΔX ${mm(enVrai(poste, dx))}, ΔY ${mm(enVrai(poste, dy))}, angle ${mm((Math.atan2(dy, dx) * 180) / Math.PI)}°, ${mm(papier)} mm sur le papier.`);
}

/** Aire et périmètre de surfaces, leurs trous déduits. */
function lireSurfaces(poste: Poste, l: readonly Surface[]): string {
  const k = poste.planche().sheet.echelle;
  const { aire, perimetre } = mesurerDes(l);
  const trous = l.reduce((s, x) => s + x.trous.length, 0);
  return `Aire ${enSurface(aire * k * k)}, périmètre ${mm(perimetre * k)} mm${trous > 0 ? `, ${trous === 1 ? 'un trou déduit' : `${trous} trous déduits`}` : ''}.`;
}

/** L'aire de ce qui est choisi ; sinon, celle d'un contour donné point par point. */
export function* aire(poste: Poste): Commande {
  const deCeux = (cles: readonly string[]): void => {
    const l = surfacesDe(cles.flatMap((cle) => poste.planche().objet(cle)?.source ?? []));
    poste.dire(l.length === 0 ? 'Aire : ces traits n’enferment aucune surface.' : lireSurfaces(poste, l));
  };
  if (poste.selection().length > 0) return deCeux(poste.selection());
  const sommets: Pt[] = [];
  const deCesPoints = (l: readonly Pt[]): string => lireSurfaces(poste, [{ contour: l, trous: [] }]);
  for (;;) {
    const de = sommets.at(-1);
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: de ? `Aire — sommet suivant${sommets.length > 2 ? ' [Entrée pour finir]' : ''}` : 'Aire — premier sommet',
      ...(de ? { base: de } : {}),
      ...ebaucheDe(sommets),
      options: de ? [] : [{ mot: 'O', libelle: 'un objet' }],
      apercu: (v) => (de ? { aides: [[de, v.p], [v.p, sommets[0] as Pt]], traces: contourProvisoire(sommets), ...(sommets.length > 1 ? { texte: deCesPoints([...sommets, v.p]).replace(/\.$/, '') } : {}) } : {}),
    });
    if (x.type === 'option') {
      const cles = yield* choisis(poste, 'Aire', 'choisissez ce qui borde la surface, puis Entrée');
      return cles ? deCeux(cles) : undefined;
    }
    if (x.type === 'fin') return sommets.length > 2 ? poste.dire(deCesPoints(sommets)) : undefined;
    if (!de || ecart(de, x.p) > 0.005) sommets.push(x.p);
  }
}

const contourProvisoire = (points: readonly Pt[]): EntiteDessin[] => (points.length > 1 ? [{ kind: 'polyligne', points, fermee: false, layer: 'contour-fin' }] : []);

/* ---------------- Presse-papiers ---------------- */

/**
 * Pose un objet copié. ⚠ D'une planche au 1:10 à une autre au 1:20, une platine de
 * 200 mm reste de 200 mm : elle rapetisse sur le papier. Pas ses écritures, ni l'écart
 * de ses lignes de cote : on doit encore les lire.
 */
function posee({ entite, fond }: Copie, t: Affine): EntiteDessin[] {
  const mene = transformer(entite, t);
  const neuve = 'hauteur' in mene && 'hauteur' in entite ? { ...mene, hauteur: entite.hauteur } : mene.kind === 'cote' && entite.kind === 'cote' ? { ...mene, decalage: entite.decalage } : mene;
  if (!fond) return [neuve];
  return [neuve.kind === 'texte' && entite.kind === 'texte' ? suivreLeTexte(fond, emprise([entite]), emprise([neuve])) : transformer(fond, t), neuve];
}

/** Amène le point par lequel on tient la copie en `q`. */
const vers = ({ base }: Papiers, q: Pt, k: number): Affine => ({ point: (p) => pt(q.x + (p.x - base.x) * k, q.y + (p.y - base.y) * k), rotation: 0, facteur: k, miroir: false });

export function* coller(poste: Poste): Commande {
  const l = poste.pressePapiers();
  if (!l) return poste.dire('Coller : rien n’a été copié. Choisissez des objets, puis Ctrl+C.');
  const enMemeVrai = l.echelle / poste.planche().sheet.echelle;
  let surLePapier = false;
  for (;;) {
    const k: number = surLePapier ? 1 : enMemeVrai;
    const enPapier: boolean = surLePapier;
    const x: Point | Choisie | Fin = yield* point(poste, {
      invite: `Coller ${l.copies.length === 1 ? '1 objet' : `${l.copies.length} objets`}${enMemeVrai === 1 ? '' : enPapier ? ', à la même taille sur le papier' : `, à l’échelle de cette planche (× ${decimal(k, 2)})`} — point d’insertion`,
      options: enMemeVrai === 1 ? [] : [{ mot: 'P', libelle: enPapier ? 'aux mêmes dimensions réelles' : 'à la même taille sur le papier' }],
      apercu: (v) => ({ traces: l.copies.flatMap((c) => posee(c, vers(l, v.p, k))) }),
    });
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      surLePapier = !surLePapier;
      continue;
    }
    const r = poste.ecrire(`Coller ${l.copies.length === 1 ? '1 objet' : `${l.copies.length} objets`}`, [], l.copies.flatMap((c) => posee(c, vers(l, x.p, k))));
    if (r) poste.choisir(r.neuves);
    return;
  }
}

/* ---------------- Vue, historique ---------------- */

export function* zoom(poste: Poste): Commande {
  const cles = poste.selection();
  const options = [{ mot: 'T', libelle: 'toute la feuille' }, ...(cles.length > 0 ? [{ mot: 'S', libelle: 'la sélection' }] : [])];
  const defaut = cles.length > 0 ? 'S' : 'T';
  for (;;) {
    const r: Reponse = yield { invite: 'Zoom — tirez une fenêtre autour de ce qu’il faut voir', attend: 'fenetre', options, defaut };
    if (r.type === 'fenetre') return poste.vue.cadrer(r.f);
    if (r.type === 'point') continue;
    const mot = r.type === 'entree' ? defaut : optionDe(options, r.texte)?.mot;
    if (mot) return poste.vue.cadrer(mot === 'S' ? cles : null, 'juste');
    poste.dire('Zoom : tirez une fenêtre, ou répondez T ou S.');
  }
}

export function* annuler(poste: Poste): Commande {
  poste.annuler();
}

export function* retablir(poste: Poste): Commande {
  poste.retablir();
}
