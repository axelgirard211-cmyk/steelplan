import { describe, expect, it } from 'vitest';
import { buildProject, plateMassKg, platePaintM2 } from '../../build/buildProject';
import { elementsAFabriquer, tolesLibres } from '../../drawing/sheets/element';
import { sheetsExpedition } from '../../drawing/sheets/expedition';
import { cutLengths } from '../../geometry/member';
import { milliers } from '../../math/nombre';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { buildBom } from '../index';
import { camionsAuMoins, colisage, enCamions, masseALivrer, PLATEAU_STANDARD, remedesHorsGabarit, type Colisage } from '../colisage';
import { GRILLE_PAR_DEFAUT, valoriser } from '../valorisation';

const P = DEFAULT_PROJECT;
const M = buildProject(P);

/**
 * Projet vierge percé d'un portail sur le long pan et d'un châssis en allège
 * sur le pignon : montants, linteaux et traverse basse y sont tous présents.
 */
const AVEC_OUVERTURES: ProjectParams = {
  ...DEFAULT_PROJECT,
  ouvertures: {
    enabled: true,
    profile: 'UPE 160',
    grade: 'S235',
    items: [
      { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 },
      { id: 'F1', face: 'pignon-ouest', type: 'chassis', position: 6000, largeur: 2000, hauteur: 1500, allege: 2000 },
    ],
  },
};

/*
 * ⚠ Tous les gabarits, et un projet avec ouvertures. Contrôlée sur le seul
 * projet par défaut, la conservation laissait passer les chevêtres : aucune
 * phase ne les prenait, et 247 kg d'un portail de 4 × 4,5 m n'étaient ni
 * colisés, ni écartés hors gabarit — le projet par défaut n'en a pas.
 */
const CAS: readonly { readonly nom: string; readonly p: ProjectParams }[] = [
  ...TEMPLATES.map((t) => ({ nom: t.nom, p: t.build() })),
  { nom: 'Projet vierge avec portail et châssis', p: AVEC_OUVERTURES },
];

/* ================================================================== */
/* Conservation de la masse                                            */
/* ================================================================== */

describe.each(CAS)('conservation de la masse — $nom', ({ p: P }) => {
  const M = buildProject(P);

  /*
   * ⚠ L'INVARIANT CENTRAL de tout ce qui sort du logiciel. Fiches de
   * fabrication, tableau de montage et colisage se servent tous dans
   * `elementsAFabriquer` : si cette source perd de la matière en route, les
   * trois mentent ensemble et se confirment l'une l'autre. Aucune vérification
   * interne ne peut alors les démentir — seule la comparaison à la masse du
   * modèle le peut.
   *
   * C'est ce test qui a démasqué le rattachement des jarrets : nommés « 0-JG »
   * là où leur traverse s'appelle « 0-TG », ils n'étaient rattachés à aucun
   * élément et 498 kg de renforts disparaissaient de tous les documents.
   */
  it('les éléments à fabriquer et les tôles libres pèsent exactement le modèle', () => {
    // Les goussets ne sont soudés à aucun élément : ils comptent à part.
    const total =
      elementsAFabriquer(M).reduce((s, e) => s + e.masseUnitaire * e.quantite, 0) +
      tolesLibres(M).reduce((s, pl) => s + plateMassKg(pl), 0);
    expect(total).toBeCloseTo(M.stats.massKg, 6);
  });

  it('chaque jarret est rattaché à une traverse et à une seule', () => {
    const vus = elementsAFabriquer(M).flatMap((e) =>
      e.jarrets.map((j) => ({ id: j.id, mark: e.membre.mark, role: e.membre.role })),
    );
    // Un jarret d'un repère porté à n exemplaires vaut n jarrets au modèle : on
    // compare donc les identifiants distincts, pas les quantités.
    const ids = vus.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const v of vus) expect(v.role).toBe('traverse');
  });

  it('la masse à livrer égale celle du modèle, hors gabarit compris', () => {
    expect(masseALivrer(colisage(M))).toBeCloseTo(M.stats.massKg, 6);
  });

  it('la nomenclature annonce la même masse d’acier que le modèle', () => {
    /*
     * ⚠ UN SEUL chiffre pour une seule grandeur. La liste de débit pesait la
     * barre BRUTE quand le modèle pèse la pièce GRUGÉE : l'écran affichait
     * 29 776 kg « à livrer » en synthèse et 29 771 kg « à livrer » au colisage.
     * Quatre kilos et demi n'ont aucune importance — deux nombres sous le même
     * nom en ont beaucoup, parce qu'ils ôtent au lecteur le moyen de savoir
     * lequel croire.
     */
    expect(buildBom(P, M).totals.massSteel).toBeCloseTo(M.stats.massKg, 6);
  });

  it('nomenclature, chiffrage, bon de traitement et Vue 3D annoncent la même surface à peindre', () => {
    /*
     * ⚠ Même règle pour la surface : les tôles se peignent et se facturent comme
     * les barres. La synthèse des nomenclatures et le chiffrage ne comptaient que
     * la liste de débit — 879 m² sur le projet vierge — quand la Vue 3D et la
     * fiche Finition, qui lisent le modèle, en annonçaient 899.
     */
    const bom = buildBom(P, M);
    expect(bom.totals.paintM2).toBeCloseTo(M.stats.paintM2, 6);

    const peinture = valoriser(bom, { ...P.finition, type: 'peinture' }).lignes.find((l) => l.poste === 'Peinture');
    expect(peinture?.quantite).toBeCloseTo(M.stats.paintM2, 6);

    const bon =
      elementsAFabriquer(M).reduce((s, e) => s + e.surfaceUnitaire * e.quantite, 0) +
      tolesLibres(M).reduce((s, pl) => s + platePaintM2(pl), 0);
    expect(bon).toBeCloseTo(M.stats.paintM2, 6);
  });
});

describe('chevêtres d’ouverture', () => {
  const M = buildProject(AVEC_OUVERTURES);
  const C = colisage(M);

  it('le projet d’essai porte bien des chevêtres', () => {
    // Sans eux, la conservation ci-dessus passerait sans rien prouver.
    expect(M.members.filter((m) => m.role === 'chevetre').length).toBeGreaterThanOrEqual(7);
  });

  it('partent avec les lisses qu’ils reçoivent', () => {
    const charges = C.colis.flatMap((c) => c.lignes.map((l) => ({ mark: l.mark, phase: c.phase })));
    const chevetres = elementsAFabriquer(M).filter((e) => e.membre.role === 'chevetre');
    expect(chevetres.length).toBeGreaterThan(0);
    for (const e of chevetres) {
      const ou = charges.filter((x) => x.mark === e.repere);
      expect(ou.length, e.repere).toBeGreaterThan(0);
      for (const x of ou) expect(x.phase, e.repere).toContain('lisses');
    }
  });
});

/* ================================================================== */
/* Colisage                                                            */
/* ================================================================== */

describe('colisage', () => {
  const C = colisage(M);

  it('ne charge aucun colis au-delà de la charge utile', () => {
    for (const c of C.colis) expect(c.masse).toBeLessThanOrEqual(PLATEAU_STANDARD.chargeUtile);
  });

  it('ne charge aucune pièce plus longue que le plateau', () => {
    for (const c of C.colis) {
      expect(c.longueurMax).toBeLessThanOrEqual(PLATEAU_STANDARD.longueurUtile);
    }
  });

  it('écarte les pièces hors gabarit en les nommant', () => {
    /*
     * Ce hangar de 30 m sort des contreventements de 20,6 m : ils ne peuvent
     * pas partir sur un plateau de 13,60 m. Le point vérifié n'est pas qu'il y
     * en ait — c'est qu'aucune pièce trop longue ne soit chargée EN SILENCE.
     */
    const trop = elementsAFabriquer(M).filter(
      (e) => cutLengths(e.membre).max > PLATEAU_STANDARD.longueurUtile,
    );
    expect(C.horsGabarit.map((h) => h.mark).sort()).toEqual(
      trop.map((e) => e.membre.mark).sort(),
    );
    for (const h of C.horsGabarit) expect(h.masse).toBeGreaterThan(0);
  });

  it('écarte une pièce plus lourde que tout un camion, au lieu de chercher sans fin où la mettre', () => {
    // Une tôle de 9 m × 9 m × 60 : trente-huit tonnes d'un seul tenant, tracée d'un clic.
    const carre = [
      { y: -4500, z: -4500 },
      { y: 4500, z: -4500 },
      { y: 4500, z: 4500 },
      { y: -4500, z: 4500 },
    ];
    const tole = { id: 'T1', nature: 'libre', nuance: 'S275', epaisseur: 60, contour: carre, trous: [], origine: { x: 0, y: -9000, z: 5000 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 1 }, porteur: null, libelle: '' } as const;
    const m = buildProject({ ...P, retouches3d: { ...P.retouches3d, tolesLibres: [tole] } });
    const c = colisage(m);
    expect(c.horsGabarit.some((h) => h.masse > PLATEAU_STANDARD.chargeUtile)).toBe(true);
    for (const x of c.colis) expect(x.masse).toBeLessThanOrEqual(PLATEAU_STANDARD.chargeUtile);
  });

  it('dit quel réglage fait tenir une pièce trop longue sur le plateau, quand il y en a un', () => {
    /*
     * ⚠ L'écran renvoyait tout « au bureau d'études », même le joint de traverse que le logiciel
     * sait poser et vérifier. Trente mètres de portée font des traverses de quinze mètres.
     */
    const halle = (span: number, enDeux: boolean, shape: 'croix' | 'k'): Colisage =>
      colisage(
        buildProject({
          ...P,
          grid: { ...P.grid, span },
          bracing: { ...P.bracing, roof: { ...P.bracing.roof, shape } },
          connections: { ...P.connections, splice: { ...P.connections.splice, enabled: enDeux } },
        }),
      );
    const TRAVERSE = 'Une traverse peut se livrer en deux tronçons (Concevoir → Paramètres, fiche « Assemblages »).';
    const DIAGONALE = 'Une diagonale est bien plus courte posée en K (Concevoir → Paramètres, fiche « Contreventements »).';
    expect(remedesHorsGabarit(halle(30_000, false, 'croix'))).toEqual([TRAVERSE, DIAGONALE]);
    // Chacun de ces réglages suffit à la pièce qu'il vise.
    expect(remedesHorsGabarit(halle(30_000, true, 'croix'))).toEqual([DIAGONALE]);
    expect(remedesHorsGabarit(halle(30_000, false, 'k'))).toEqual([TRAVERSE]);
    expect(halle(30_000, true, 'k').horsGabarit).toEqual([]);
    expect(remedesHorsGabarit(halle(30_000, true, 'k'))).toEqual([]);
    // Un tronçon encore trop long, ou l'entrait d'une ferme : plus aucun réglage n'y peut rien.
    expect(remedesHorsGabarit(halle(60_000, true, 'k')).at(-1)).toMatch(/^TR\d\w*(, \w+)* : convoi exceptionnel, ou joint à prévoir au bureau d’études\.$/);
    const ferme = remedesHorsGabarit(colisage(buildProject(TEMPLATES.find((t) => t.id === 'ferme-treillis')!.build())));
    expect(ferme).toEqual(['MI1 : convoi exceptionnel, ou joint à prévoir au bureau d’études.']);
  });

  it('charge chaque repère en entier, quitte à le scinder', () => {
    const parMark = new Map<string, number>();
    for (const c of C.colis) {
      for (const l of c.lignes) parMark.set(l.mark, (parMark.get(l.mark) ?? 0) + l.nombre);
    }
    const ecartes = new Set(C.horsGabarit.map((h) => h.mark));
    // On charge des ASSEMBLAGES : c'est leur repère qui est peint et colisé.
    for (const e of elementsAFabriquer(M)) {
      if (ecartes.has(e.repere)) continue;
      expect(parMark.get(e.repere), e.repere).toBe(e.quantite);
    }
  });

  it('suit l’ordre de montage : les poteaux avant les pannes', () => {
    const rang = (mot: string): number => C.colis.findIndex((c) => c.phase.includes(mot));
    expect(rang('Poteaux')).toBeLessThan(rang('Pannes'));
    expect(rang('Contreventements')).toBeLessThan(rang('Pannes'));
  });

  it('range les repères d’un colis des plus longs aux plus courts, et par ordre à longueur égale', () => {
    for (const { nom, p } of CAS) {
      for (const colis of colisage(buildProject(p)).colis) {
        for (const [i, b] of colis.lignes.entries()) {
          const a = colis.lignes[i - 1];
          if (!a) continue;
          const [la, lb] = [Math.round(a.longueur), Math.round(b.longueur)];
          const range = la > lb || (la === lb && a.mark.localeCompare(b.mark, 'fr', { numeric: true }) <= 0);
          expect(range, `${nom}, colis ${colis.numero} : ${a.mark} (${la}) avant ${b.mark} (${lb})`).toBe(true);
        }
      }
    }
  });

  it('dit combien de camions réserver au moins, chargés dans l’ordre du montage', () => {
    const avec = (...tonnes: number[]): Colisage => ({
      colis: tonnes.map((t, i) => ({ numero: i + 1, phase: '', lignes: [], masse: t * 1000, longueurMax: 6000, masseUnitaireMax: 100 })),
      masseTotale: tonnes.reduce((s, t) => s + t * 1000, 0),
      horsGabarit: [],
      transport: PLATEAU_STANDARD,
    });
    expect(camionsAuMoins(avec())).toBe(0);
    expect(camionsAuMoins(avec(6.8, 8.2, 1.1))).toBe(1);
    expect(camionsAuMoins(avec(6.8, 8.2, 1.1, 14.4))).toBe(2);
    expect(camionsAuMoins(avec(13, 13, 13))).toBe(2);
    // 14 et 12 tiendraient ensemble, mais les 12 se montent après les 20 : on ne livre pas dans le désordre.
    expect(camionsAuMoins(avec(14, 20, 12))).toBe(3);
    for (const { nom, p } of CAS) {
      const c = colisage(buildProject(p));
      expect(camionsAuMoins(c), nom).toBeGreaterThanOrEqual(Math.ceil(c.masseTotale / PLATEAU_STANDARD.chargeUtile));
      expect(camionsAuMoins(c), nom).toBeLessThanOrEqual(c.colis.length);
    }
  });

  it('le bordereau d’expédition annonce les camions, et des masses qui se lisent d’un coup d’œil', () => {
    const c = colisage(M);
    const textes = sheetsExpedition(c, P.meta).flatMap((s) => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : [])));
    const titre = textes.find((t) => t.startsWith(`${c.colis.length} colis`)) ?? '';
    expect(titre).toContain(enCamions(camionsAuMoins(c)));
    expect(titre).toContain(`${milliers(c.masseTotale)} kg`);
    // Aucun nombre de cinq chiffres d'un seul tenant : « 30548 kg » se lit chiffre à chiffre.
    expect(textes.filter((t) => /\d{5}/.test(t))).toEqual([]);
  });

  it('le numéro du colis ne se confond pas avec celui de la phase de montage', () => {
    // Un petit plateau : plusieurs colis par phase, donc deux numéros qui diffèrent.
    const c = colisage(M, { longueurUtile: 12_000, chargeUtile: 6_000, libelle: 'Petit' });
    const textes = sheetsExpedition(c, P.meta).flatMap((s) => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : [])));
    const titres = textes.filter((t) => /^Colis \d/.test(t));
    expect(titres).toEqual(c.colis.map((x) => `Colis ${x.numero}, phase ${x.phase}`));
    // « Colis 5 — 2 — Traverses… » laissait deviner lequel des deux nombres se peint sur le paquet.
    expect(titres.some((t) => /^Colis (\d+), phase (?!\1 )\d/.test(t))).toBe(true);
  });

  it('un plateau plus petit produit plus de colis, jamais moins de masse', () => {
    const petit = colisage(M, { longueurUtile: 12_000, chargeUtile: 12_000, libelle: 'Petit' });
    expect(petit.colis.length).toBeGreaterThan(C.colis.length);
    expect(masseALivrer(petit)).toBeCloseTo(M.stats.massKg, 6);
  });
});

/* ================================================================== */
/* Valorisation                                                        */
/* ================================================================== */

describe('valorisation', () => {
  const V = valoriser(buildBom(P, M), P.finition);

  it('valorise l’acier par nuance et non au tonnage global', () => {
    const lignes = V.lignes.filter((l) => l.poste.startsWith('Acier'));
    expect(lignes.length).toBeGreaterThan(0);
    for (const l of lignes) {
      const nuance = l.poste.replace('Acier ', '');
      expect(l.prixUnitaire).toBe(GRILLE_PAR_DEFAUT.acier[nuance]);
    }
  });

  it('le total est la somme des lignes', () => {
    expect(V.total).toBeCloseTo(
      V.lignes.reduce((s, l) => s + l.montant, 0),
      6,
    );
  });

  it('tient dans l’ordre de grandeur du métier, 1 à 4 €/kg', () => {
    /*
     * ⚠ Contrôle de VRAISEMBLANCE, pas d'exactitude. Une charpente courante se
     * chiffre entre 1 et 4 €/kg fourniture et atelier. Un résultat hors de cette
     * plage signale une erreur d'unité — des millimètres pris pour des mètres,
     * un kilo pour une tonne — bien avant qu'un devis ne parte.
     */
    expect(V.parKg).toBeGreaterThan(1);
    expect(V.parKg).toBeLessThan(4);
  });

  it('la galvanisation coûte plus cher que la peinture, toutes choses égales', () => {
    const bom = buildBom(P, M);
    const peint = valoriser(bom, { ...P.finition, type: 'peinture' });
    const galva = valoriser(bom, { ...P.finition, type: 'galvanisation' });
    expect(galva.total).toBeGreaterThan(peint.total);
  });

  it('chiffre une panne à froid à son prix au kilo, sans atelier ni peinture', () => {
    const Pz: ProjectParams = {
      ...P,
      secondary: { ...P.secondary, purlins: { ...P.secondary.purlins, profile: 'Z 200x2.0', grade: 'S355' } },
    };
    const bom = buildBom(Pz, buildProject(Pz));
    const pannes = bom.debit.filter((d) => d.profileId === 'Z 200x2.0');
    const masse = pannes.reduce((s, d) => s + d.massTotal, 0);
    const pieces = pannes.reduce((s, d) => s + d.quantity, 0);
    const v = valoriser(bom, Pz.finition);

    const froid = v.lignes.find((l) => l.poste.startsWith('Pannes et lisses à froid'));
    expect(froid?.quantite).toBeCloseTo(masse, 6);
    expect(froid?.prixUnitaire).toBe(GRILLE_PAR_DEFAUT.froid);
    // Ni comptée dans l'acier de sa nuance, ni dans les pièces de l'atelier, ni au peintre.
    const acier = v.lignes.filter((l) => l.poste.startsWith('Acier')).reduce((s, l) => s + l.quantite, 0);
    expect(acier + masse).toBeCloseTo(bom.totals.massSteel, 6);
    const debit = v.lignes.find((l) => l.poste.startsWith('Débit'));
    expect(debit?.quantite).toBe(bom.debit.reduce((s, d) => s + d.quantity, 0) - pieces);
    expect(pannes.every((d) => d.paintM2 === 0)).toBe(true);
    expect(v.masseKg).toBeCloseTo(bom.totals.massSteel, 6);
  });

  it('une nuance inconnue retombe sur un prix, jamais sur NaN', () => {
    const bidon = valoriser(buildBom(P, M), P.finition, {
      ...GRILLE_PAR_DEFAUT,
      acier: { S235: 1.15 },
    });
    expect(Number.isFinite(bidon.total)).toBe(true);
    expect(bidon.total).toBeGreaterThan(0);
  });
});

describe('chiffrage complet : chantier, frais et marge', () => {
  const bom = buildBom(P, M);
  const base = valoriser(bom, P.finition);

  it('dit ce que la grille par défaut ne chiffre pas', () => {
    expect(base.nonChiffres).toEqual(['transport', 'montage', 'gouttières et descentes', 'frais généraux', 'aléas', 'marge']);
    expect(base.deboursSec).toBeCloseTo(base.total, 6);
  });

  it('chiffre transport et montage à la tonne, frais et aléas sur le déboursé, la marge sur le revient', () => {
    const g = { ...GRILLE_PAR_DEFAUT, transport: 60, montage: 500, gouttiere: 45, fraisGeneraux: 10, aleas: 5, marge: 8 };
    const v = valoriser(bom, P.finition, g);
    const ligne = (poste: string) => v.lignes.find((l) => l.poste === poste);
    expect(ligne('Transport')?.montant).toBeCloseTo((bom.totals.massTotal / 1000) * 60, 6);
    expect(ligne('Montage et levage')?.montant).toBeCloseTo((base.masseKg / 1000) * 500, 6);
    expect(ligne('Gouttières et descentes')?.montant).toBeCloseTo(bom.enveloppe.gouttieres * 45, 6);
    const ajoutes = ['Transport', 'Montage et levage', 'Gouttières et descentes'].reduce((s, x) => s + (ligne(x)?.montant ?? 0), 0);
    expect(v.deboursSec).toBeCloseTo(base.total + ajoutes, 6);
    expect(ligne('Frais généraux')?.montant).toBeCloseTo(v.deboursSec * 0.1, 6);
    expect(ligne('Aléas')?.montant).toBeCloseTo(v.deboursSec * 0.05, 6);
    expect(ligne('Marge')?.montant).toBeCloseTo(v.deboursSec * 1.15 * 0.08, 6);
    expect(v.total).toBeCloseTo(v.deboursSec * 1.15 * 1.08, 6);
    expect(v.nonChiffres).toEqual([]);
  });

  it('suit le prix de l’acier saisi pour chaque nuance', () => {
    const plusCher = valoriser(bom, P.finition, { ...GRILLE_PAR_DEFAUT, acier: { ...GRILLE_PAR_DEFAUT.acier, S235: 2.15 } });
    const masseS235 = base.lignes.find((l) => l.poste === 'Acier S235')?.quantite ?? 0;
    expect(plusCher.total - base.total).toBeCloseTo(masseS235, 6);
  });
});
