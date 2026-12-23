import { GRADE_IDS } from '../../../core/catalog/index';
import { chercherProfil, profilsProches } from '../../../core/catalog/recherche';
import { memberFrame } from '../../../core/geometry/member';
import { ZERO, type Vec3 } from '../../../core/math/vec3';
import { boulonsDe, changerTout, copierTout, effacerTout } from '../../../core/edition3d/ensemble';
import { rendreAuGenerateur } from '../../../core/edition3d/effacer';
import { lexique, piecesDe } from '../../../core/edition3d/lexique';
import { translation } from '../../../core/edition3d/mouvement';
import { LIBELLE_PLAN, planDeFace, planDuBatiment } from '../../../core/edition3d/plan';
import type { Proprietes } from '../../../core/edition3d/proprietes';
import type { StructuralModel } from '../../../core/build/types';
import type { Commande, Poste } from './conversation';
import { choisies, choix, ecrire, nombre, piece, point, texte } from './demandes';
import { combien } from './mouvoir';

/**
 * CHOISIR, EFFACER, CHANGER, et régler ce que l'on voit.
 */

export function* effacer(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Effacer');
  if (!ids) return;
  if (poste.executer(`Effacer ${combien(ids)}`, (p, m) => effacerTout(p, m, ids))) poste.choisir([]);
}

/** Défait les retouches des pièces choisies : elles redeviennent ce que le générateur en fait. */
export function* rendre(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Rendre au générateur');
  if (!ids) return;
  poste.executer(`Rendre ${combien(ids)} au générateur`, (p) => {
    const r = rendreAuGenerateur(p, ids);
    const avant = p.retouches3d;
    if (Object.keys(avant).every((k) => avant[k as keyof typeof avant] === r.retouches3d[k as keyof typeof avant])) {
      poste.dire('Rendre au générateur : ces pièces n’ont pas de retouche.');
      return null;
    }
    return r;
  });
}

/* ---------------- Choisir ---------------- */

export function* tout(poste: Poste): Commande {
  poste.choisir(piecesDe(poste.modele()));
}

export function* precedente(poste: Poste): Commande {
  poste.choisir(poste.precedente());
}

/** Ce que deux pièces ont en commun pour être « semblables ». */
export function sorteDe(m: StructuralModel, id: string): string | null {
  const lx = lexique(m);
  const b = lx.barres.get(id);
  if (b) return `b|${b.role}|${b.profileId}`;
  const h = lx.jarrets.get(id);
  if (h) return `j|${h.profileId}`;
  const pl = lx.toles.get(id);
  if (pl) return `t|${pl.kind}|${pl.thickness}`;
  const w = lx.cordons.get(id);
  if (w) return `s|${w.type}|${w.throat}`;
  const x = boulonsDe(m).get(id);
  return x ? `v|${x.d}` : null;
}

export function* semblables(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Semblables', 'choisissez un modèle de chaque sorte, puis Entrée');
  if (!ids) return;
  const m = poste.modele();
  const sortes = new Set(ids.map((id) => sorteDe(m, id)));
  const boulons = ids.some((id) => boulonsDe(m).has(id)) ? [...boulonsDe(m).keys()] : [];
  const cordons = ids.some((id) => lexique(m).cordons.has(id)) ? m.welds.map((w) => w.id) : [];
  const l = [...piecesDe(m), ...cordons, ...boulons].filter((id) => sortes.has(sorteDe(m, id)));
  poste.choisir(l);
  poste.dire(`${combien(l)} semblable${l.length > 1 ? 's' : ''}.`);
}

const net = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, '');

/** Par repère, par profil, ou par identifiant. */
export function* chercher(poste: Poste): Commande {
  const mot = yield* texte({ invite: 'Chercher — repère, profil ou nom de pièce' });
  if (!mot) return;
  const m = poste.modele();
  const cle = net(mot);
  const profil = chercherProfil(mot)?.id;
  const l = [...m.members, ...m.haunches, ...m.plates]
    .filter((x) => net(x.mark) === cle || net(x.id) === cle || ('assemblage' in x && x.porteur === null && net(x.assemblage) === cle) || (profil !== undefined && 'profileId' in x && x.profileId === profil))
    .map((x) => x.id);
  if (l.length === 0) return poste.dire(`Chercher : rien ne répond à « ${mot} ».`);
  poste.choisir(l);
  poste.dire(`${combien(l)} pour « ${mot} ».`);
}

/* ---------------- Changer ---------------- */

export function* copierLesProprietes(poste: Poste): Commande {
  const s = yield* piece(poste, { invite: 'Copier les propriétés — pièce modèle' });
  if (s.type !== 'piece') return;
  const x = proprietesDe(poste.modele(), s.sous.id);
  if (!x) return poste.dire('Copier les propriétés : cette pièce n’en a pas à donner.');
  for (;;) {
    const c = yield* piece(poste, { invite: 'Copier les propriétés — pièces qui les reçoivent [Entrée pour finir]', apercu: () => ({ surligne: [s.sous.id] }) });
    if (c.type !== 'piece') return;
    const choisi = poste.selection().includes(c.sous.id) ? poste.selection() : [c.sous.id];
    poste.executer(`Copier les propriétés sur ${combien(choisi)}`, (p, m) => changerTout(p, m, choisi, x));
  }
}

/** Ce qu'une pièce peut transmettre à une autre. */
function proprietesDe(m: StructuralModel, id: string): (Proprietes & { readonly percage?: number }) | null {
  const lx = lexique(m);
  const b = lx.barres.get(id) ?? lx.jarrets.get(id);
  if (b) return { profil: b.profileId, nuance: b.grade };
  const pl = lx.toles.get(id);
  if (pl) return { epaisseur: pl.thickness, nuance: pl.grade };
  const w = lx.cordons.get(id);
  if (w) return { gorge: w.throat, type: w.type, continu: w.continuous };
  const v = boulonsDe(m).get(id);
  return v ? { percage: v.d } : null;
}

export function* changer(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Changer');
  if (!ids) return;
  const quoi = yield* choix(poste, {
    invite: `Changer ${combien(ids)} — quelle propriété ?`,
    options: [
      { mot: 'P', libelle: 'profil' },
      { mot: 'N', libelle: 'nuance' },
      { mot: 'E', libelle: 'épaisseur' },
      { mot: 'D', libelle: 'diamètre des trous' },
      { mot: 'G', libelle: 'gorge' },
    ],
    defaut: 'P',
  });
  const faire = (libelle: string, x: Proprietes & { readonly percage?: number }): void => void poste.executer(`${libelle} de ${combien(ids)}`, (p, m) => changerTout(p, m, ids, x));
  if (quoi === 'P') {
    const mot = yield* texte({ invite: 'Changer — nouveau profil' });
    if (!mot) return;
    const p = chercherProfil(mot);
    if (p) faire('Changer le profil', { profil: p.id });
    else poste.dire(`Profil inconnu : « ${mot} ».${profilsProches(mot).length > 0 ? ` Les plus proches : ${profilsProches(mot).join(', ')}.` : ''}`);
  } else if (quoi === 'N') {
    const nuance = yield* choix(poste, { invite: 'Changer — nouvelle nuance', options: GRADE_IDS.map((g) => ({ mot: g, libelle: g })), defaut: poste.reglages().nuance });
    faire('Changer la nuance', { nuance: GRADE_IDS.find((g) => g === nuance) ?? poste.reglages().nuance });
  } else {
    const v = yield* nombre(poste, { invite: quoi === 'E' ? 'Changer — nouvelle épaisseur (mm)' : quoi === 'D' ? 'Changer — nouveau diamètre des trous (mm)' : 'Changer — nouvelle gorge (mm)', mini: 1, maxi: 300 });
    if (v === null) return;
    if (quoi === 'E') faire('Changer l’épaisseur', { epaisseur: v });
    else if (quoi === 'D') faire('Changer le perçage', { percage: v });
    else faire('Changer la gorge', { gorge: v });
  }
}

/* ---------------- Presse-papiers ---------------- */

export function* coller(poste: Poste): Commande {
  const l = poste.pressePapiers();
  if (!l) return poste.dire('Coller : rien n’a été copié. Choisissez des pièces, puis Ctrl+C.');
  const connues = new Set([...piecesDe(poste.modele()), ...boulonsDe(poste.modele()).keys()]);
  const ids = l.ids.filter((id) => connues.has(id));
  if (ids.length === 0) return poste.dire('Coller : les pièces copiées n’existent plus.');
  const pas = (q: Vec3) => translation({ x: q.x - l.base.x, y: q.y - l.base.y, z: q.z - l.base.z });
  const x = yield* point(poste, { invite: `Coller ${combien(ids)} — point d’insertion`, apercu: (v) => ({ pieces: ids, mouvements: [pas(v.p)] }) });
  if (x.type !== 'point') return;
  const r = poste.executer(`Coller ${combien(ids)}`, (p, m) => copierTout(p, m, ids, [pas(x.p)]));
  if (r) poste.choisir(r.crees);
}

/* ---------------- Vue ---------------- */

export function* isoler(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Isoler');
  if (ids) poste.vue.isoler(ids);
}

export function* masquer(poste: Poste): Commande {
  const ids = yield* choisies(poste, 'Masquer');
  if (!ids) return;
  poste.vue.masquer(ids);
  poste.choisir([]);
}

export function* afficher(poste: Poste): Commande {
  poste.vue.toutAfficher();
}

export function* zoom(poste: Poste): Commande {
  const ids = poste.selection();
  const mot = yield* choix(poste, {
    invite: 'Zoom',
    options: [
      { mot: 'T', libelle: 'tout le bâtiment' },
      { mot: 'S', libelle: 'la sélection' },
    ],
    defaut: ids.length > 0 ? 'S' : 'T',
  });
  poste.vue.cadrer(mot === 'S' && ids.length > 0 ? ids : null);
}

export function* planDeTravail(poste: Poste): Commande {
  const mot = yield* choix(poste, {
    invite: 'Plan de travail',
    options: [
      { mot: 'A', libelle: 'celui que l’on voit de face' },
      { mot: 'H', libelle: 'horizontal' },
      { mot: 'P', libelle: 'd’un portique' },
      { mot: 'L', libelle: 'd’un long pan' },
      { mot: 'F', libelle: 'd’une face' },
    ],
    defaut: 'A',
  });
  if (mot === 'A') {
    poste.fixerPlan(null);
    return poste.dire('Plan de travail : celui que l’on voit de face.');
  }
  if (mot === 'F') {
    const x = yield* piece(poste, { invite: 'Plan de travail — face d’une pièce' });
    if (x.type !== 'piece') return;
    const b = poste.modele().members.find((q) => q.id === x.sous.id);
    poste.fixerPlan(planDeFace(x.sous.point, x.sous.normale, b && memberFrame(b).ax));
  } else {
    const sorte = mot === 'H' ? 'horizontal' : mot === 'P' ? 'portique' : 'longpan';
    const x = yield* point(poste, { invite: 'Plan de travail — point par où il passe [Entrée : l’origine]' });
    if (x.type === 'option') return;
    poste.fixerPlan(planDuBatiment(sorte, x.type === 'point' ? x.p : ZERO));
  }
  const p = poste.planFixe();
  if (p) poste.dire(`Plan de travail ${LIBELLE_PLAN[p.sorte]}, passant par ${[p.o.x, p.o.y, p.o.z].map((v) => ecrire(Math.round(v))).join(' ; ')}.`);
}

/* ---------------- Historique ---------------- */

export function* annuler(poste: Poste): Commande {
  poste.annuler();
}

export function* retablir(poste: Poste): Commande {
  poste.retablir();
}

/** Un profil du commerce ne se met pas à l'échelle : autant le dire que l'ignorer. */
export function* echelle(poste: Poste): Commande {
  poste.dire('Un profil du commerce ne se met pas à l’échelle. Étirez les barres (ET), ou changez leur profil (CH).');
}
