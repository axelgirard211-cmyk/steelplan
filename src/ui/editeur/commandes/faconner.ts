import { estAnnotation, inscription, MESURE } from '../../../core/drawing/annotations';
import { auCoin, tousLesCoins, type Coupe, type Prise, type RefusDeCoin } from '../../../core/drawing/coins2d';
import { ajuster as ajusterUnTrait, aRetirer, couper as couperUnTrait, entreDeux, estUneCourbe, prolonger as prolongerUnTrait } from '../../../core/drawing/coupes2d';
import { decomposer as decomposerUneEntite, joindre as joindreDesTraits } from '../../../core/drawing/ensemble2d';
import { avecTexte, texteDe } from '../../../core/drawing/proprietes2d';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import type { DrawEntity, Pt } from '../../../core/drawing/scene';
import type { Option } from '../../dao/conversation';
import { lireNombre, lireNombres } from '../../dao/saisie';
import type { Objet } from '../planche';
import type { Apercu, Changement, Commande, Dialogue, Poste, Recopie } from './conversation';
import { choisis, ecrire, nombre, objet, point, texte, type Choisie, type Designe, type Fin } from './demandes';
import { combien } from './mouvoir';
import { changer } from './proprietes';

/**
 * AJUSTER, PROLONGER, RACCORDER, CHANFREINER, COUPER, JOINDRE, DÉCOMPOSER, et
 * corriger un TEXTE.
 */

const seulementUnTrait =
  (nom: string) =>
  (e: EntiteDessin): string | null =>
    estUneCourbe(e) ? null : `${nom} : une ligne, un contour, un cercle ou un arc.`;

/* ---------------- Ajuster, prolonger ---------------- */

/** Ce que l'un des deux fait d'un trait, et ce qu'il en montre. */
interface Sens {
  readonly nom: string;
  readonly quoi: string;
  readonly refus: string;
  readonly faire: (e: EntiteDessin, p: Pt, autres: readonly DrawEntity[]) => readonly EntiteDessin[] | null;
  readonly montre: (e: EntiteDessin, p: Pt, autres: readonly DrawEntity[]) => Apercu;
}

const AJUSTER: Sens = {
  nom: 'Ajuster',
  quoi: 'morceau à retirer, entre deux traits qui le croisent',
  refus: 'aucun autre trait ne croise celui-ci. Effacez-le (E), ou coupez-le à la main (CU).',
  faire: ajusterUnTrait,
  montre: (e, p, autres) => {
    const x = aRetirer(e, p, autres);
    return x ? { retire: [x] } : {};
  },
};

const PROLONGER: Sens = {
  nom: 'Prolonger',
  quoi: 'trait à allonger jusqu’au suivant, près du bout',
  refus: 'il n’y a aucun trait à rencontrer dans cette direction.',
  faire: (e, p, autres) => {
    const x = prolongerUnTrait(e, p, autres);
    return x && [x];
  },
  montre: (e, p, autres) => {
    const x = prolongerUnTrait(e, p, autres);
    return x ? { traces: [x] } : {};
  },
};

/** ⚠ Tous les traits du dessin servent de limites : on n'a pas à les choisir d'abord. Maj fait l'inverse, le temps d'un clic. */
function* traitParTrait(poste: Poste, premier: Sens, second: Sens): Commande {
  const sens = (maj: boolean): Sens => (maj ? second : premier);
  const autres = (x: Objet): readonly DrawEntity[] => poste.planche().coupants([x.cle]);
  for (;;) {
    const x = yield* objet(
      poste,
      {
        invite: `${premier.nom} — ${premier.quoi} ; Maj pour ${second.nom.toLowerCase()} [Entrée pour finir]`,
        apercu: (v) => (v.sous ? sens(v.maj).montre(v.sous.source, v.brut, autres(v.sous)) : {}),
      },
      seulementUnTrait(premier.nom),
    );
    if (x.type !== 'objet') return;
    const s = sens(x.maj);
    const par = s.faire(x.objet.source, x.p, autres(x.objet));
    if (par) poste.ecrire(s.nom, [{ cle: x.objet.cle, par }]);
    else poste.dire(`${s.nom} : ${s.refus}`);
  }
}

export const ajuster = (poste: Poste): Commande => traitParTrait(poste, AJUSTER, PROLONGER);
export const prolonger = (poste: Poste): Commande => traitParTrait(poste, PROLONGER, AJUSTER);

/* ---------------- Raccorder, chanfreiner ---------------- */

const POURQUOI: Readonly<Record<RefusDeCoin, string>> = {
  nature: 'une ligne ou un contour, seulement.',
  fermee: 'un contour fermé n’a pas de bout à mener jusqu’à un autre trait. Cliquez deux de ses côtés.',
  voisins: 'ces deux côtés ne se touchent pas.',
  paralleles: 'ces deux traits sont parallèles, ils ne se rencontrent pas.',
  alignes: 'ces deux traits sont dans le prolongement l’un de l’autre. Joignez-les (J).',
  'trop-grand': 'les traits sont trop courts pour cela.',
};

interface OutilDeCoin {
  readonly nom: string;
  /** Ses réglages, tels que l'invite les dit. */
  regle(): string;
  /** Ce qu'il enlève à ce trait, en millimètres papier. */
  coupe(e: EntiteDessin): Coupe;
  readonly option: Option;
  regler(): Dialogue<void>;
}

const priseDe = (x: Designe): Prise => ({ e: x.objet.source, p: x.p });

function* auxCoins(poste: Poste, o: OutilDeCoin): Commande {
  const refus = (e: EntiteDessin): string | null => (e.kind === 'ligne' || e.kind === 'polyligne' ? null : `${o.nom} : une ligne ou un contour.`);
  let premier: Designe | null = null;
  for (;;) {
    const un: Designe | null = premier;
    const x: Designe | Choisie | Fin = yield* objet(
      poste,
      {
        invite: `${o.nom} ${o.regle()} — ${un ? 'second trait' : 'premier trait'}, du côté à garder`,
        options: [o.option, ...(un ? [] : [{ mot: 'P', libelle: 'tous les angles d’un contour' }])],
        apercu: (v): Apercu => {
          if (!un) return {};
          const c = v.sous && refus(v.sous.source) === null ? auCoin(priseDe(un), { e: v.sous.source, p: v.brut }, o.coupe(un.objet.source)) : null;
          return { surligne: [un.objet.cle], ...(c && typeof c !== 'string' ? { traces: [c.premier, c.second, c.entre].filter((e) => e !== null) } : {}) };
        },
      },
      refus,
    );
    if (x.type === 'fin') return;
    if (x.type === 'option') {
      if (x.mot === 'P') return yield* tousSesAngles(poste, o);
      yield* o.regler();
      continue;
    }
    if (!un) {
      premier = x;
      continue;
    }
    const c = auCoin(priseDe(un), priseDe(x), o.coupe(un.objet.source));
    if (typeof c === 'string') {
      poste.dire(`${o.nom} : ${POURQUOI[c]}`);
      // Un contour fermé ne convient avec aucun autre trait : c'est le premier choix qui est à refaire.
      if (c === 'fermee') premier = null;
      continue;
    }
    const entre: Recopie[] = c.entre ? [{ modeles: [un.objet.source], copies: [c.entre], regle: poste.planche().regle, papier: 1, vrai: 1 }] : [];
    poste.ecrire(o.nom, [{ cle: un.objet.cle, par: [c.premier] }, ...(c.second ? [{ cle: x.objet.cle, par: [c.second] }] : [])], [], { copies: entre });
    return;
  }
}

function* tousSesAngles(poste: Poste, o: OutilDeCoin): Commande {
  const arrondi = (e: EntiteDessin) => (e.kind === 'polyligne' ? tousLesCoins(e, o.coupe(e)) : null);
  const x = yield* objet(
    poste,
    {
      invite: `${o.nom} ${o.regle()} — contour dont on prend tous les angles`,
      apercu: (v) => {
        const r = v.sous && arrondi(v.sous.source);
        return r && r.faits > 0 ? { traces: [r.entite] } : {};
      },
    },
    (e) => (e.kind === 'polyligne' ? null : `${o.nom} : cliquez un contour, ou une polyligne.`),
  );
  const r = x.type === 'objet' ? arrondi(x.objet.source) : null;
  if (x.type !== 'objet' || !r) return;
  if (r.faits === 0) poste.dire(`${o.nom} : aucun de ses angles n’a la place.`);
  else poste.ecrire(`${o.nom} ${r.faits === 1 ? 'un angle' : `${r.faits} angles`}`, [{ cle: x.objet.cle, par: [r.entite] }]);
}

/** Longueur réelle, ramenée au papier à l'échelle de ce trait. */
const auPapier = (poste: Poste, mm: number, e: EntiteDessin): number => mm / poste.planche().regle.de(e);

export const raccorder = (poste: Poste): Commande =>
  auxCoins(poste, {
    nom: 'Raccorder',
    regle: () => (poste.reglages().rayon === 0 ? 'à angle vif' : `au rayon de ${ecrire(poste.reglages().rayon)} mm`),
    coupe: (e) => ({ rayon: auPapier(poste, poste.reglages().rayon, e) }),
    option: { mot: 'R', libelle: 'rayon' },
    *regler() {
      const rayon = yield* nombre(poste, { invite: 'Raccorder — rayon (mm) ; 0 pour un angle vif', defaut: poste.reglages().rayon, mini: 0 });
      if (rayon !== null) poste.regler({ rayon });
    },
  });

export const chanfreiner = (poste: Poste): Commande =>
  auxCoins(poste, {
    nom: 'Chanfreiner',
    regle: () => `de ${poste.reglages().pan.map(ecrire).join(' × ')} mm`,
    coupe: (e) => {
      const [a, b] = poste.reglages().pan;
      return { d1: auPapier(poste, a, e), d2: auPapier(poste, b, e) };
    },
    option: { mot: 'D', libelle: 'distances' },
    *regler() {
      const { pan } = poste.reglages();
      const mot = yield* texte({ invite: 'Chanfreiner — distances sur le premier trait et sur le second (mm) ; une seule pour les deux', defaut: pan.map(ecrire).join('x') });
      if (mot === null) return;
      const une = lireNombre(mot);
      const [a, b] = une === null ? (lireNombres(mot) ?? []) : [une, une];
      if (a !== undefined && b !== undefined && a >= 0 && b >= 0 && a + b > 0) poste.regler({ pan: [a, b] });
      else poste.dire('Chanfreiner : une distance, « 10 », ou deux, « 10x15 ».');
    },
  });

/* ---------------- Couper ---------------- */

export function* couper(poste: Poste): Commande {
  const nom = 'Couper';
  const x = yield* point(poste, { invite: `${nom} — le trait, à l’endroit de la coupe`, apercu: (v) => (v.sous && estUneCourbe(v.sous.source) ? { surligne: [v.sous.cle] } : {}) });
  if (x.type !== 'point') return;
  const o = x.visee?.sous;
  if (!o) return poste.dire(`${nom} : cliquez sur un trait.`);
  const non = seulementUnTrait(nom)(o.source);
  if (non) return poste.dire(non);
  const y = yield* point(poste, {
    invite: `${nom} — second point, pour retirer ce qui est entre les deux [Entrée pour couper ici]`,
    apercu: (v) => {
      const retire = entreDeux(o.source, x.p, v.p);
      return { surligne: [o.cle], ...(retire ? { retire: [retire] } : {}) };
    },
  });
  const par = couperUnTrait(o.source, x.p, y.type === 'point' ? y.p : null);
  if (par) poste.ecrire(nom, [{ cle: o.cle, par }]);
  else poste.dire(o.source.kind === 'cercle' ? `${nom} : un cercle se coupe en deux points.` : `${nom} : c’est déjà le bout de ce trait.`);
}

/* ---------------- Joindre, décomposer ---------------- */

export function* joindre(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Joindre', 'choisissez les traits à mettre bout à bout, puis Entrée');
  if (!cles) return;
  const l = cles.flatMap((cle) => poste.planche().objet(cle) ?? []);
  const reunis = joindreDesTraits(l.map((x) => x.source));
  if (reunis.length === 0) return poste.dire('Joindre : ces traits ne se touchent pas par leurs bouts. Raccordez-les d’abord, au rayon 0 (RA).');
  poste.ecrire(
    `Joindre ${reunis.reduce((n, r) => n + r.de.length, 0)} traits`,
    reunis.flatMap((r) => r.de.map((rang, k): Changement => ({ cle: (l[rang] as Objet).cle, par: k === 0 ? [r.entite] : [] }))),
  );
}

export function* decomposer(poste: Poste): Commande {
  const cles = yield* choisis(poste, 'Décomposer');
  if (!cles) return;
  const l = cles.flatMap((cle): Changement[] => {
    const e = poste.planche().objet(cle)?.source;
    const par = e && decomposerUneEntite(e);
    return par ? [{ cle, par }] : [];
  });
  if (l.length === 0) poste.dire('Décomposer : il n’y a là que des traits simples. Une cote, un contour ou des hachures se décomposent.');
  else poste.ecrire(`Décomposer ${combien(l.map((x) => x.cle))}`, l);
}

/* ---------------- Texte ---------------- */

/** Corrige ce qui est écrit : un texte, un repère, ou le chiffre d'une cote. */
export function* modifierLeTexte(poste: Poste): Commande {
  const seul = poste.selection().length === 1 ? poste.planche().objet(poste.selection()[0]) : undefined;
  let x = seul && texteDe(seul.source) !== null ? seul : null;
  if (!x) {
    const o = yield* objet(poste, { invite: 'Texte — celui que l’on corrige' }, (e) => (texteDe(e) === null ? 'Texte : cliquez un texte, un repère ou une cote que vous avez posée.' : null));
    if (o.type !== 'objet') return;
    x = o.objet;
  }
  const { cle, source: e } = x;
  const cote = estAnnotation(e) && e.kind !== 'repere' ? e : null;
  const mesure = cote && inscription({ ...cote, texte: '' });
  const mot = yield* texte({
    invite: cote ? `Texte de la cote — « ${MESURE} » y met la mesure, ${mesure ?? ''}` : 'Texte — ce qu’il faut écrire',
    depart: texteDe(e) || MESURE,
    apercu: (_, deja) => ({ retire: [e], traces: [avecTexte(e, deja)] }),
  });
  const neuf = cote && mot === MESURE ? '' : mot;
  if (neuf === null && !cote) return poste.dire('Texte : vide, il ne se verrait plus. Effacez-le plutôt (E).');
  changer(poste, 'Corriger un texte', [cle], (t) => avecTexte(t, neuf ?? ''));
}
