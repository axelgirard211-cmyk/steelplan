import { beforeEach, describe, expect, it } from 'vitest';
import type { StructuralModel } from '../../../core/build/types';
import { LONGUEUR_DE_LA_BARRE, plancheAVues } from '../../../core/drawing/__tests__/plancheAVues';
import { inscription, type Annotation, type CoteDessin } from '../../../core/drawing/annotations';
import { longueurDe } from '../../../core/drawing/mesures2d';
import { nouvellePlanche, planchesAjoutees, type FeuilleAjoutee } from '../../../core/drawing/planchesAjoutees';
import type { EntiteDessin, RetouchesDePlanche } from '../../../core/drawing/retouches';
import { SANS_ECHELLE } from '../../../core/drawing/scale';
import type { Pt } from '../../../core/drawing/scene';
import type { Sheet } from '../../../core/drawing/sheet';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { useNavigation } from '../../../state/navigation';
import { useProjectStore } from '../../../state/store';
import { dossierImprimable } from '../../useDossier';
import { ajouterEtOuvrir } from '../ajouter';
import { ajouterUnePlanche, depotDesPlanches, retirerLaPlanche } from '../depot';
import { seance } from '../seance';
import { cadre, essai, feuille, mot, type Essai } from './essai';

/** UNE PLANCHE BLANCHE SOUS LA MAIN : on y dessine, on y colle, on la règle, et rien n'y change de taille en vrai. */
type Trait<K extends EntiteDessin['kind']> = Extract<EntiteDessin, { readonly kind: K }>;
const modele = (n = 0): StructuralModel => ({ members: Array(n).fill({}), haunches: [], plates: [], welds: [] }) as unknown as StructuralModel;
const FEUILLE = { format: 'A3', echelle: 20, postes: ['bureau'] } as const;

const tirer = (r: RetouchesDePlanche, n = 0): Sheet => planchesAjoutees([r], modele(n), DEFAULT_PROJECT.meta)[0] as Sheet;
/** La planche blanche ouverte, tirée de ce modèle ; et ce qui la rouvre après un réglage. */
function blanche(x: Partial<FeuilleAjoutee> = {}, ...avant: Sheet[]): Essai & { readonly r: () => RetouchesDePlanche; readonly rouvrir: (n?: number) => void } {
  const r0 = nouvellePlanche([], { ...FEUILLE, ...x });
  const e = essai(...avant, tirer(r0));
  e.depot.ecrire(tirer(r0), 'ajouter', r0);
  const r = (): RetouchesDePlanche => e.depot.retouches('ajoutee-1') as RetouchesDePlanche;
  const rouvrir = (n = 0): void => e.s.ouvrir(tirer(r(), n));
  if (avant.length === 0) rouvrir();
  return { ...e, r, rouvrir };
}
const trouver = <K extends EntiteDessin['kind']>(e: Essai, kind: K): Trait<K> => e.dessin().filter((x) => x.layer !== 'cartouche' && x.layer !== 'cadre').find((x) => x.kind === kind) as Trait<K>;
const lu = (e: Essai): string => inscription(trouver(e, 'cote') as Annotation);

describe('y coller ce que l’on a copié', () => {
  it('au 1:20, la platine du 1:10 garde ses dimensions réelles', () => {
    const e = blanche({}, plancheAVues());
    e.choisir(1, 2);
    e.tape('COPIERPRESS');
    e.rouvrir();
    e.tape('COLLER');
    e.clic(100, 100);
    const platine = trouver(e, 'polyligne');
    expect(platine.points).toEqual([{ x: 100, y: 100 }, { x: 120, y: 100 }, { x: 120, y: 130 }, { x: 100, y: 130 }]);
    expect(longueurDe(e.planche().regle.enVrai(platine))).toBeCloseTo(2000, 9);
  });

  it('sans échelle, il garde sa taille sur le papier, et se cote encore à la sienne', () => {
    const e = blanche({ echelle: 0 }, plancheAVues());
    e.choisir(1, 2);
    e.tape('COPYCLIP');
    e.rouvrir();
    e.tape('COLLER');
    expect(e.s.lire().demande?.options?.map((o) => o.mot)).toEqual(['M']);
    e.clic(100, 100);
    expect(trouver(e, 'polyligne').points[2]).toEqual({ x: 140, y: 160 });
    e.tape('COT', '#100,100', '#140,100');
    e.clic(120, 90);
    expect(lu(e)).toBe('400');
  });

  it('venu d’un tableau, qui n’en a pas non plus', () => {
    const e = blanche({}, { ...feuille([cadre(10, 100, 60, 110), mot(12, 102, 'HEA 200')], 1, 'tableau'), ...SANS_ECHELLE });
    e.choisir(0, 1);
    e.s.copierAuPressePapiers();
    e.rouvrir();
    e.tape('COLLER');
    e.clic(100, 100);
    expect(trouver(e, 'polyligne').points[2]).toEqual({ x: 150, y: 110 });
    expect(trouver(e, 'texte')).toMatchObject({ at: { x: 102, y: 102 }, hauteur: 2.5 });
  });

  it('tout un plan s’y reprend au même endroit, sans son cadre ni son cartouche', () => {
    const source = feuille([cadre(20, 10, 410, 287, 'cadre'), mot(300, 20, 'Coupe A', 'cartouche'), cadre(50, 100, 70, 130), mot(55, 140, 'TR1')], 10, 'coupe');
    const e = blanche({}, source);
    e.tape('LIGNE', '#200,200', '@100,0', '');
    e.fenetre(420, 297, 0, 0);
    expect(e.s.selection()).toHaveLength(5);
    e.tape('COPIERPRESS');
    expect(e.journal()).toMatch(/3 objets copiés, sans le cadre ni le cartouche\. Ctrl\+V pour les poser/);
    // Sur sa propre planche, au même endroit, on ne verrait pas la copie.
    e.tape('COLLER');
    expect(e.s.lire().demande?.options).toEqual([]);
    e.s.echapper();
    e.rouvrir();
    e.tape('COLLER');
    expect(e.s.lire().demande?.options?.map((o) => o.mot)).toEqual(['P', 'M']);
    e.tape('P', 'M');
    expect(trouver(e, 'polyligne').points).toEqual(cadre(50, 100, 70, 130).points);
    expect(trouver(e, 'texte').at).toEqual({ x: 55, y: 140 });
    expect(longueurDe(e.planche().regle.enVrai(trouver(e, 'ligne')))).toBeCloseTo(100, 9);
    // Le cartouche, choisi seul, se copie.
    e.s.ouvrir(source);
    e.choisir(1);
    e.s.copierAuPressePapiers();
    expect(e.s.pressePapiers()?.copies.map((c) => (c.entite as Trait<'texte'>).texte)).toEqual(['Coupe A']);
  });

  it('sans rien de choisi, « Copier au presse-papiers » le demande', () => {
    const e = essai([cadre(0, 0, 10, 10)]);
    e.tape('COPIERPRESS');
    expect(e.s.lire().demande?.attend).toBe('selection');
    e.clic(0, 0);
    e.tape('');
    expect(e.s.pressePapiers()?.copies).toHaveLength(1);
    expect(e.s.selection()).toHaveLength(1);
  });
});

describe('la régler', () => {
  /** Une barre de 2 000, cotée, son nom sur fond blanc, un repère. */
  function dessinee(): ReturnType<typeof blanche> {
    const e = blanche();
    e.tape('L', '#100,150', '@2000,0', '');
    e.tape('COT', '#100,150', '#200,150');
    e.clic(150, 140);
    e.s.ecrire('Repère', [], [{ kind: 'remplissage', contour: cadre(140, 160, 160, 164).points, trous: [], gris: 1, layer: 'texte' }, { ...mot(141, 161, 'TR1'), hauteur: 2.5 }]);
    return e;
  }

  it('à une autre échelle, tout garde sa taille en vrai, et les écritures leur hauteur', () => {
    const e = dessinee();
    const cles = e.planche().objets.map((x) => x.cle);
    e.s.changerLaFeuille('Croquis', { ...(e.r().feuille as FeuilleAjoutee), echelle: 10 });
    e.rouvrir();
    expect(e.planche().sheet).toMatchObject({ titre: 'Croquis', echelle: 10 });
    const l = trouver(e, 'ligne');
    expect(l.b.x - l.a.x).toBeCloseTo(200, 9);
    // Sur place : ce qu'il y a dessus grandit autour de son milieu.
    expect((l.a.x + l.b.x) / 2).toBeCloseTo(150, 0);
    expect(l.echelle).toBeUndefined();
    expect(lu(e)).toBe('2000');
    expect((trouver(e, 'cote') as CoteDessin).decalage).toBe(-10);
    const nom = trouver(e, 'texte');
    expect(nom.hauteur).toBe(2.5);
    // Son fond blanc l'a suivi, à la même taille.
    const fond = e.planche().fondDe(e.planche().objets.find((x) => x.source === nom)?.cle ?? '')?.source as Trait<'remplissage'>;
    expect(fond.contour.map((p) => p.x - nom.at.x)).toEqual([-1, 19, 19, -1].map((x) => expect.closeTo(x, 9)));
    // Ce qui était désigné l'est encore.
    expect(e.planche().objets.map((x) => x.cle).filter((c) => c.startsWith('a:'))).toEqual(cles.filter((c) => c.startsWith('a:')));
  });

  it('le titre de ce qui est à son échelle la dit encore ; celui d’un détail qui a la sienne, non', () => {
    const e = blanche();
    e.s.ecrire('Dessiner', [], [cadre(50, 100, 150, 200), mot(50, 205, 'ÉLÉVATION — 1:20'), { ...cadre(200, 100, 240, 160), echelle: 10 }, mot(200, 165, 'DÉTAIL — 1:10')]);
    const titres = (): string[] => e.dessin().flatMap((x) => (x.kind === 'texte' && x.layer !== 'cartouche' && x.texte.includes('1:') ? [x.texte] : []));
    for (const [echelle, dite] of [[50, '1:50'], [15, '1:15'], [20, '1:20']] as const) {
      e.s.changerLaFeuille('Croquis', { ...(e.r().feuille as FeuilleAjoutee), echelle });
      e.rouvrir();
      expect(titres()).toEqual([`ÉLÉVATION — ${dite}`, 'DÉTAIL — 1:10']);
    }
  });

  it('aller et retour, elle est ce qu’elle était', () => {
    const e = dessinee();
    const avant = e.r();
    const f = avant.feuille as FeuilleAjoutee;
    for (const echelle of [100, 20]) {
      e.s.changerLaFeuille('Croquis', { ...f, echelle });
      e.rouvrir();
    }
    const arrondi = (l: unknown): unknown => JSON.parse(JSON.stringify(l, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)));
    expect(arrondi(e.r().ajouts)).toEqual(arrondi(avant.ajouts));
  });

  it('une barre dessinée interrompue y garde sa longueur, à quelque échelle qu’on la mette', () => {
    const e = blanche({}, plancheAVues());
    e.choisir(3, 4);
    e.s.copierAuPressePapiers();
    e.rouvrir();
    e.tape('COLLER', 'M');
    for (const echelle of [50, 10, 20, 0, 5]) {
      e.s.changerLaFeuille('Barre', { ...(e.r().feuille as FeuilleAjoutee), echelle });
      e.rouvrir();
      const [a, , c] = trouver(e, 'polyligne').points as [Pt, Pt, Pt];
      e.tape('COT', `#${a.x},${a.y}`, `#${c.x},${a.y}`);
      e.clic(a.x + 20, a.y - 9);
      expect(lu(e), `1:${echelle}`).toBe(String(LONGUEUR_DE_LA_BARRE));
      e.s.annuler();
    }
  });

  it('retitrée, agrandie, ou privée d’échelle, rien n’y bouge', () => {
    const e = dessinee();
    const { ajouts, feuille: f } = e.r();
    e.s.changerLaFeuille('Croquis de pose', { ...(f as FeuilleAjoutee), format: 'A1' });
    expect(e.r()).toMatchObject({ titre: 'Croquis de pose', feuille: { format: 'A1' }, ajouts });
    e.s.changerLaFeuille('Croquis de pose', { ...(f as FeuilleAjoutee), echelle: 0 });
    e.rouvrir();
    expect(e.r().ajouts).toEqual(ajouts);
    expect(lu(e)).toBe('2000');
    expect(e.depot.annuler()).toBe('Régler la planche');
  });

  it('un tableau collé, des notes dans un coin restent tels quels ; deux lignes d’un texte ne se chevauchent pas', () => {
    const e = blanche({}, { ...feuille([cadre(10, 100, 60, 110), mot(12, 102, 'HEA 200')], 1, 'tableau'), ...SANS_ECHELLE });
    e.choisir(0, 1);
    e.s.copierAuPressePapiers();
    e.rouvrir();
    e.tape('COLLER', '#50,250');
    e.tape('L', '#100,150', '@2000,0', '');
    e.tape('TEXTE', '#110,155', 'PL1 — ép. 20', '4 × Ø22', '');
    e.tape('TEXTE', '#100,80', 'Acier S235', '');
    const la = (): Record<string, unknown> => Object.fromEntries(e.r().ajouts.map(({ entite: x }) => [x.kind === 'texte' ? x.texte : x.kind, x.kind === 'texte' ? x.at : x.kind === 'polyligne' ? x.points : null]));
    const avant = la();
    e.s.changerLaFeuille('Croquis', { ...(e.r().feuille as FeuilleAjoutee), echelle: 40 });
    const apres = la();
    expect(trouver(e, 'ligne')).toMatchObject({ a: { x: 125, y: 150 }, b: { x: 175, y: 150 } });
    for (const x of ['polyligne', 'HEA 200', 'Acier S235']) expect(apres[x], x).toEqual(avant[x]);
    expect([apres['PL1 — ép. 20'], apres['4 × Ø22']]).toEqual([{ x: 130, y: 152.5 }, { x: 130, y: 148.5 }]);
  });

  it('à une échelle où le dessin ne tient plus, elle le dit', () => {
    const e = blanche();
    e.tape('L', '#100,150', '#300,150', '');
    e.s.changerLaFeuille('Croquis', { ...(e.r().feuille as FeuilleAjoutee), echelle: 10 });
    expect(e.journal()).toMatch(/⚠ À cette échelle, le dessin dépasse de la feuille/);
    e.rouvrir();
    e.s.changerLaFeuille('Croquis', { ...(e.r().feuille as FeuilleAjoutee), echelle: 20 });
    expect(e.s.lire().journal.at(-1)).toBe('✓ Changer l’échelle de la planche');
  });

  it('un seul geste à défaire, échelle comprise', () => {
    const e = dessinee();
    const avant = e.r();
    e.s.changerLaFeuille('Croquis', { ...(avant.feuille as FeuilleAjoutee), echelle: 50 });
    expect(e.depot.annuler()).toBe('Changer l’échelle de la planche');
    expect(e.r()).toEqual(avant);
  });
});

describe('le modèle qu’elle montre', () => {
  it('est celui du premier trait, jusqu’à ce que l’on dise l’avoir vérifiée', () => {
    const e = blanche();
    expect(e.r().feuille?.modele).toBe('');
    e.rouvrir(1);
    e.tape('L', '#100,150', '#200,150', '');
    const un = e.r().feuille?.modele;
    expect(un).toBe(e.planche().sheet.modele);
    expect(e.planche().depassee).toBe(false);

    // Le modèle change ; un trait de plus n'est pas une vérification.
    e.rouvrir(2);
    e.tape('L', '#100,160', '#200,160', '');
    expect(e.r().feuille?.modele).toBe(un);
    expect(e.planche().depassee).toBe(true);
    e.s.revoir();
    expect(e.vue.appels.at(-1)).toBeNull();
    expect(e.journal()).toMatch(/le modèle a changé depuis que cette planche a été dessinée/);

    e.s.verifier();
    expect(e.planche().depassee).toBe(false);
    expect(e.dessin().filter((x) => x.layer === 'contour')).toHaveLength(2);
  });

  it('vidée, la feuille reste, et repart du modèle du jour', () => {
    const e = blanche();
    e.tape('L', '#100,150', '#200,150', '');
    e.rouvrir(3);
    e.s.repartirDeZero();
    expect(e.r()).toMatchObject({ titre: 'Planche ajoutée 1', feuille: { format: 'A3' }, ajouts: [], masques: [] });
    e.tape('L', '#100,150', '#200,150', '');
    expect(e.planche().depassee).toBe(false);
  });
});

describe('dans le projet', () => {
  const store = () => useProjectStore.getState();
  beforeEach(() => store().loadProject(DEFAULT_PROJECT));
  const dossier = (): Sheet[] => dossierImprimable(store().project);

  it('elle entre au dossier, s’y dessine sans rien redessiner d’autre, et en sort ; Ctrl+Z la rend', () => {
    const n = dossier().length;
    const id = ajouterUnePlanche(FEUILLE);
    const avec = dossier();
    expect(avec).toHaveLength(n + 1);
    const s = avec.at(-1) as Sheet;
    expect(s).toMatchObject({ id, titre: 'Planche ajoutée 1', kind: 'ajoutee' });

    // Blanche, elle reste dans le projet ; dessinée, les autres planches sont les mêmes objets.
    const r = depotDesPlanches.retouches(id) as RetouchesDePlanche;
    depotDesPlanches.ecrire(s, 'Ligne', { ...r, ajouts: [{ id: 'r1', origine: '', entite: { kind: 'ligne', a: { x: 50, y: 80 }, b: { x: 90, y: 80 }, layer: 'contour' } }] });
    const dessinee = dossier();
    expect(dessinee.at(-1)?.scene.length).toBe(s.scene.length + 1);
    expect(dessinee.slice(0, -1).every((x, i) => x === avec[i])).toBe(true);
    depotDesPlanches.ecrire(s, 'Vider la planche', r);
    expect(dossier().at(-1)).toEqual(s);

    // Retitrée : le cartouche et la liste suivent, et l'historique aussi.
    depotDesPlanches.ecrire(s, 'Régler la planche', { ...r, titre: 'Notice de levage' });
    expect(dossier().at(-1)?.titre).toBe('Notice de levage');

    retirerLaPlanche(depotDesPlanches.retouches(id) as RetouchesDePlanche);
    expect(dossier()).toHaveLength(n);
    expect(depotDesPlanches.annuler()).toBe('Retirer « Notice de levage » du dossier');
    expect(dossier().at(-1)?.titre).toBe('Notice de levage');
  }, 30_000);

  it('elle s’ouvre à l’échelle de ce que l’on vient de copier, sinon à celle de la planche regardée', () => {
    const echelle = (): number | undefined => store().project.retouches.at(-1)?.feuille?.echelle;
    ajouterEtOuvrir('montage', { echelle: 50 });
    expect(echelle()).toBe(50);
    expect(store().project.retouches.at(-1)?.feuille?.postes).toEqual(['montage']);
    expect(useNavigation.getState()).toMatchObject({ onglet: 'edition', modeEdition: '2d', demande2d: { planche: 'ajoutee-1' } });
    ajouterEtOuvrir('bureau', SANS_ECHELLE);
    expect(echelle()).toBe(20);

    seance.ouvrir(plancheAVues());
    seance.choisir([seance.planche().objets[1]?.cle as string]);
    seance.copierAuPressePapiers();
    ajouterEtOuvrir('bureau', { echelle: 50 });
    expect(echelle()).toBe(10);
    expect(store().project.retouches.at(-1)?.feuille?.format).toBe(plancheAVues().format);
  });
});
