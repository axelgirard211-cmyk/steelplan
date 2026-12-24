import { beforeEach, describe, expect, it } from 'vitest';
import { estUnBoulon } from '../../../core/edition3d/ensemble';
import { lexique } from '../../../core/edition3d/lexique';
import type { Member } from '../../../core/geometry/member';
import { add, distance, scale, v3, type Vec3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { DIRECTIONS, type Direction } from '../../../render3d/ensemble';
import { approcher, vueDEssai } from '../../../render3d/edition/__tests__/essai';
import { boulonsVisibles } from '../../../render3d/edition/boulons';
import type { Touches } from '../../dao/souris';
import { filesDe } from '../../../render3d/files';
import { piecesDuModele } from '../../../render3d/pieces';
import { Atelier, type SceneDAtelier } from '../atelier';
import { Session } from '../session';
import { DepotDEssai } from './essai';

/**
 * LA MAIN SUR LE MODÈLE, refaite au pixel : on vise, on clique, on tire, et l'on
 * regarde ce que le bâtiment est devenu.
 */
const MAIN: Touches = { maj: false, ctrl: false, doigt: false };

class Banc {
  readonly depot = new DepotDEssai(DEFAULT_PROJECT);
  readonly vue;
  readonly session: Session;
  readonly atelier: Atelier;
  choisies: readonly string[] = [];
  survolees: readonly string[] = [];
  curseur = '';
  menu: { x: number; y: number } | null = null;
  private montre;

  constructor(direction: Direction) {
    this.vue = vueDEssai(direction);
    this.montre = this.depot.modele();
    this.vue.champ.poser(piecesDuModele(this.montre));
    const scene: SceneDAtelier = {
      champ: this.vue.champ,
      occupee: false,
      choisir: (ids) => void (this.choisies = ids),
      survoler: (ids) => void (this.survolees = ids),
      demanderCalque: () => undefined,
      ajouterTraceur: () => () => undefined,
      approcherDe: () => true,
      recadrer: () => undefined,
    };
    const vue = {
      isoler: () => undefined,
      masquer: () => undefined,
      toutAfficher: () => undefined,
      cadrer: () => undefined,
      accueillir: () => undefined,
      planDeFace: (p: Vec3 | null) => this.atelier.planDeFace(p),
    };
    this.session = new Session(this.depot, vue);
    this.atelier = new Atelier(
      scene,
      this.session,
      { surVisee: () => undefined, surMenu: (x, y) => void (this.menu = { x, y }), surCurseur: (f) => void (this.curseur = f) },
      (f) => (f(), 0),
    );
    this.atelier.poser(this.montre, filesDe(DEFAULT_PROJECT.grid));
  }

  /** Ce que ferait l'écran quand le projet change. */
  suivre(): void {
    const m = this.depot.modele();
    if (m === this.montre) return;
    this.montre = m;
    this.vue.champ.poser(piecesDuModele(m));
    this.atelier.poser(m, filesDe(DEFAULT_PROJECT.grid));
  }

  barre(id: string): Member {
    const b = lexique(this.depot.modele()).barres.get(id);
    if (!b) throw new Error(`pas de barre ${id}`);
    return b;
  }

  clic(p: Vec3, t: Partial<Touches> = {}): void {
    const e = this.vue.ou(p);
    this.atelier.clic(e.x, e.y, { ...MAIN, ...t });
    this.suivre();
  }

  survol(p: Vec3, t: Partial<Touches> = {}): void {
    const e = this.vue.ou(p);
    this.atelier.survol(e.x, e.y, { ...MAIN, ...t });
  }

  tirer(a: Vec3, b: Vec3, t: Partial<Touches> = {}): void {
    const [p, q] = [this.vue.ou(a), this.vue.ou(b)];
    this.tirerPx(p, q, t);
  }

  tirerPx(p: { x: number; y: number }, q: { x: number; y: number }, t: Partial<Touches> = {}): void {
    const touches = { ...MAIN, ...t };
    const g = this.atelier.prend(p.x, p.y, touches);
    g?.suivre((p.x + q.x) / 2, (p.y + q.y) / 2, touches);
    g?.suivre(q.x, q.y, touches);
    g?.lacher(q.x, q.y, touches);
    this.suivre();
  }
}

const milieu = (b: Member): Vec3 => scale(add(b.start, b.end), 0.5);
let banc: Banc;

describe('au repos', () => {
  beforeEach(() => {
    banc = new Banc(DIRECTIONS.iso);
  });

  it('un clic ajoute à la sélection, Maj retire, le vide lâche tout', () => {
    banc.clic(milieu(banc.barre('2-PG')));
    banc.clic(milieu(banc.barre('1-PG')));
    expect(banc.session.selection()).toEqual(['2-PG', '1-PG']);
    expect(banc.choisies).toEqual(['2-PG', '1-PG']);
    banc.clic(v3(banc.barre('2-PG').start.x, 0, 2_400), { maj: true });
    expect(banc.session.selection()).toEqual(['1-PG']);
    banc.clic(v3(-9_000, -9_000, 0));
    expect(banc.session.selection()).toEqual([]);
  });

  it('survoler montre la pièce sous la main, et le curseur le dit', () => {
    banc.survol(v3(banc.barre('2-PG').start.x, 0, 2_400));
    expect(banc.survolees).toEqual(['2-PG']);
    expect(banc.curseur).toBe('pointer');
    banc.atelier.sortie();
    expect(banc.survolees).toEqual([]);
  });

  it('de près, un boulon se choisit d’un clic', () => {
    const { id, at } = boulonEnVue(banc);
    banc.clic(at);
    expect(banc.session.selection()).toHaveLength(1);
    expect(estUnBoulon(banc.session.selection()[0] as string)).toBe(true);
    expect(banc.session.selection()[0]).toBe(id);
  });

  it('le clic droit choisit la pièce qu’il montre, sans défaire une sélection qui la contient', () => {
    const e = banc.vue.ou(v3(banc.barre('2-PG').start.x, 0, 2_400));
    banc.atelier.clicDroit(e.x, e.y);
    expect(banc.session.selection()).toEqual(['2-PG']);
    banc.session.choisir(['1-PG', '2-PG']);
    banc.atelier.clicDroit(e.x, e.y);
    expect(banc.session.selection()).toEqual(['1-PG', '2-PG']);
    expect(banc.menu).toEqual({ x: e.x, y: e.y });
  });

  it('le clic droit ouvre le menu ; dans une commande, il vaut Entrée', () => {
    banc.atelier.clicDroit(40, 50);
    expect(banc.menu).toEqual({ x: 40, y: 50 });
    banc.menu = null;
    banc.session.lancer('deplacer');
    expect(banc.session.lire().demande).not.toBeNull();
    banc.atelier.clicDroit(40, 50);
    expect(banc.menu).toBeNull();
    expect(banc.session.lire().demande).toBeNull();
  });
});

/** Un boulon que rien ne cache, vu d'un mètre et demi. */
function boulonEnVue(b: Banc): { id: string; at: Vec3 } {
  const { champ } = b.vue;
  for (const [id, x] of boulonsVisibles(champ, b.depot.modele())) {
    approcher(b.vue, x.at, 1_500);
    if (champ.voir(champ.regard.cible)?.enfoui === 0) return { id, at: x.at };
  }
  throw new Error('aucun boulon en vue');
}

describe('fenêtre', () => {
  it('tirée vers la droite, choisit ce qu’elle contient ; Maj retire', () => {
    const b = new Banc(DIRECTIONS.face);
    const p = b.barre('2-PG');
    const [bas, haut] = [b.vue.ou(p.start), b.vue.ou(p.end)];
    b.tirerPx({ x: haut.x - 30, y: haut.y - 25 }, { x: bas.x + 30, y: bas.y + 25 });
    expect(b.session.selection()).toContain('2-PG');
    expect(b.session.selection()).not.toContain('1-PG');
    // De face, le poteau de l'autre long pan est derrière : la fenêtre traverse.
    expect(b.session.selection()).toContain('2-PD');
    const n = b.session.selection().length;
    b.tirerPx({ x: bas.x + 12, y: bas.y - 40 }, { x: bas.x - 12, y: bas.y - 60 }, { maj: true });
    expect(b.session.selection().length).toBeLessThan(n);
  });

  it('étirer : une fenêtre autour des têtes de poteaux, puis une hauteur', () => {
    const b = new Banc(DIRECTIONS.face);
    const p = b.barre('PT-01');
    b.session.lancer('etirer');
    const e = b.vue.ou(p.end);
    b.tirerPx({ x: e.x + 14, y: e.y + 14 }, { x: e.x - 14, y: e.y - 14 });
    expect(b.session.lire().demande?.attend).toBe('abouts');
    b.atelier.clicDroit(0, 0);
    expect(b.session.lire().demande?.attend).toBe('point');
  });
});

describe('dessiner', () => {
  it('une barre de nœud à nœud, en deux clics, puis d’un seul trait tiré', () => {
    const b = new Banc(DIRECTIONS.iso);
    const [p, q] = [b.barre('1-PG'), b.barre('2-PG')];
    b.session.lancer('barre');
    b.clic(p.start);
    b.clic(milieu(q));
    b.session.echapper();
    const [f] = b.depot.projet().freeMembers;
    expect(f && distance(f.start, p.start)).toBeLessThan(1);
    expect(f && distance(f.end, milieu(q))).toBeLessThan(1);

    b.session.lancer('barre');
    b.tirer(milieu(p), q.start);
    b.session.echapper();
    const l = b.depot.projet().freeMembers;
    expect(l).toHaveLength(2);
    expect(distance((l[1] as (typeof l)[number]).start, milieu(p))).toBeLessThan(1);
    expect(distance((l[1] as (typeof l)[number]).end, q.start)).toBeLessThan(1);
  });

  it('un tremblement de la main ne trace pas une barre d’un centimètre', () => {
    const b = new Banc(DIRECTIONS.iso);
    const e = b.vue.ou(b.barre('1-PG').start);
    b.session.lancer('barre');
    b.tirerPx(e, { x: e.x + 7, y: e.y + 3 });
    expect(b.depot.projet().freeMembers).toHaveLength(0);
    expect(b.session.lire().demande?.base).toBeDefined();
  });

  it('une flèche tient un axe : la main va où elle veut, le point y reste', () => {
    const b = new Banc(DIRECTIONS.iso);
    const p = b.barre('1-PG');
    b.session.lancer('barre');
    b.clic(p.start);
    expect(b.atelier.tenir('z')).toBe(true);
    b.clic(v3(9_000, 3_000, 4_000));
    b.session.echapper();
    const [f] = b.depot.projet().freeMembers;
    expect(f?.end.x).toBeCloseTo(p.start.x, 6);
    expect(f?.end.y).toBeCloseTo(p.start.y, 6);
    expect(f && f.end.z).toBeGreaterThan(500);
  });
});

describe('poignées', () => {
  it('tirer le bout d’une barre ajoutée l’étire jusqu’au point visé', () => {
    const b = new Banc(DIRECTIONS.iso);
    const [p, q] = [b.barre('1-PG'), b.barre('2-PG')];
    b.session.lancer('barre');
    b.clic(p.start);
    b.clic(milieu(q));
    b.session.echapper();
    const id = `LIBRE-${b.depot.projet().freeMembers[0]?.id}`;
    b.session.choisir([id]);
    b.tirer(milieu(q), q.start);
    const [f] = b.depot.projet().freeMembers;
    expect(f && distance(f.end, q.start)).toBeLessThan(1);
    expect(b.session.selection()).toEqual([id]);
  });

  it('un clic l’attrape, un second la pose ; Échap la rend', () => {
    const b = new Banc(DIRECTIONS.iso);
    const [p, q] = [b.barre('1-PG'), b.barre('2-PG')];
    b.session.lancer('barre');
    b.clic(p.start);
    b.clic(milieu(q));
    b.session.echapper();
    const id = `LIBRE-${b.depot.projet().freeMembers[0]?.id}`;
    b.session.choisir([id]);
    b.clic(milieu(q));
    expect(b.session.lire().commande).toBe('Poignée');
    b.session.echapper();
    expect(distance((b.depot.projet().freeMembers[0] as { end: Vec3 }).end, milieu(q))).toBeLessThan(1);
    b.clic(milieu(q));
    b.clic(q.start);
    expect(distance((b.depot.projet().freeMembers[0] as { end: Vec3 }).end, q.start)).toBeLessThan(1);
  });
});

describe('plan que l’on regarde de face', () => {
  it('le sol vu d’en haut ; le portique ou le long pan de devant, vus de côté', () => {
    expect(new Banc(DIRECTIONS.iso).atelier.planDeFace(null)).toMatchObject({ sorte: 'horizontal', o: { z: 0 } });
    const face = new Banc(DIRECTIONS.face).atelier.planDeFace(null);
    expect(face.sorte).toBe('longpan');
    expect(face.o.y).toBeCloseTo(0, 6);
    const cote = new Banc(DIRECTIONS.cote).atelier.planDeFace(null);
    expect(cote.sorte).toBe('portique');
    expect(cote.o.x).toBeCloseTo(0, 6);
    // Avec un point, il y passe.
    expect(new Banc(DIRECTIONS.iso).atelier.planDeFace(v3(1, 2, 3)).o).toEqual(v3(1, 2, 3));
  });
});

/**
 * ⚠ Deux valeurs tapées se lisaient dans le plan où tombe le pointeur, que le point de départ et le
 * dernier clic font changer. Dans la vue d'ouverture, « 0,0 » puis « 40000,15000 » levait tout le
 * bâtiment de quinze mètres au lieu de l'avancer.
 */
describe('deux valeurs tapées', () => {
  /** De combien une barre a bougé, une fois ces lignes tapées. */
  const pas = (direction: Direction, ...lignes: string[]): number[] => {
    const b = new Banc(direction);
    const avant = b.barre('2-PG').start;
    b.session.choisir(['2-PG']);
    for (const l of lignes) b.session.taper(l);
    const { x, y, z } = b.barre('2-PG').start;
    return [x - avant.x, y - avant.y, z - avant.z].map((v) => Math.round(v) + 0);
  };

  it('sont X et Y dans une vue d’en haut, avec ou sans point de départ', () => {
    for (const d of [DIRECTIONS.iso, DIRECTIONS.dessus, [-0.3, 0.9, 0.4] satisfies Direction]) {
      expect(pas(d, 'D', '0,0', '700,300')).toEqual([700, 300, 0]);
      expect(pas(d, 'D', '@700,300')).toEqual([700, 300, 0]);
      expect(pas(d, 'D', '#100,200,300', '500<90')).toEqual([0, 500, 0]);
    }
  });

  it('sont dans la façade ou le pignon quand on les regarde de face', () => {
    expect(pas(DIRECTIONS.face, 'D', '0,0', '700,300')).toEqual([700, 0, 300]);
    expect(pas(DIRECTIONS.cote, 'D', '0,0', '700,300')).toEqual([0, 700, 300]);
    expect(pas(DIRECTIONS.face, 'D', '0,0', '300<90')).toEqual([0, 0, 300]);
  });

  it('partent de l’origine, quoi que l’on ait cliqué avant', () => {
    const b = new Banc(DIRECTIONS.iso);
    b.session.lancer('mesurer');
    b.clic(b.barre('3-PG').start);
    b.clic(b.barre('3-PG').end);
    b.session.echapper();
    for (const l of ['B', '1000,-9000', '2000,500', '']) b.session.taper(l);
    const [barre] = b.depot.projet().freeMembers;
    expect([barre?.start, barre?.end]).toEqual([v3(1000, -9000, 0), v3(3000, -8500, 0)]);
  });

  it('tournent, retournent et décalent comme elles se lisent', () => {
    const b = new Banc(DIRECTIONS.iso);
    b.session.choisir(['2-PG']);
    b.session.lancer('rotation');
    b.clic(b.barre('0-PG').start);
    expect(b.session.lire().demande?.invite).toContain('autour de Z');
    b.session.echapper();
    // Deux points au sol donnent un plan debout : le miroir ne met pas le bâtiment sur la tête.
    for (const l of ['MI', '0,30000', '5000,0', 'N']) b.session.taper(l);
    const [copie] = b.depot.projet().freeMembers;
    expect(copie?.start.y).toBeCloseTo(60_000 - b.barre('2-PG').start.y, 0);
    expect(copie?.start.z).toBeCloseTo(b.barre('2-PG').start.z, 0);
    // Un poteau est vu en bout depuis le ciel, pas une lisse : l'un et l'autre se décalent.
    b.session.choisir([]);
    for (const [id, axe] of [['2-PG', 'z'], ['LI-01-1', 'x']] as const) {
      const n = b.depot.projet().freeMembers.length;
      b.session.taper('DEC');
      b.session.taper('500');
      b.clic(milieu(b.barre(id)));
      b.clic(v3(9000, -6000, 0));
      b.session.echapper();
      const neuve = b.depot.projet().freeMembers[n];
      expect(neuve, `${id} : décalée`).toBeDefined();
      expect(distance(neuve!.start, b.barre(id).start), `${id} : de 500 mm`).toBeCloseTo(500, 0);
      expect(neuve!.start[axe]).toBeCloseTo(b.barre(id).start[axe], 0);
    }
  });
});
