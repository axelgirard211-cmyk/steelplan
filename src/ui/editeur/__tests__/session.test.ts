import { describe, expect, it } from 'vitest';
import type { DrawEntity } from '../../../core/drawing/scene';
import { pt } from '../../../core/drawing/scene';
import { lireInvite } from '../../dao/invite';
import { poigneesDesObjets, solidaires, type PoigneeDObjet } from '../commandes/poignees';
import { COMMANDES, REPERTOIRE } from '../commandes/index';
import { cadre, essai, feuille, ligne, mot, rond, type Essai } from './essai';

const auRepos = (e: Essai): void => expect(e.s.lire()).toMatchObject({ commande: null, demande: null });

describe('répertoire', () => {
  it('chaque commande a ses propres raccourcis', () => {
    const vus = new Map<string, string>();
    for (const c of COMMANDES)
      for (const a of c.alias) {
        expect(vus.get(a), `${a} : ${c.nom}`).toBeUndefined();
        vus.set(a, c.nom);
      }
  });

  it('garde les raccourcis d’avant, et ceux d’AutoCAD', () => {
    const attendu: Record<string, string> = { L: 'ligne', PL: 'polyligne', REC: 'rectangle', C: 'cercle', A: 'arc', T: 'texte', COT: 'cote', H: 'hachurer', M: 'deplacer', D: 'deplacer', CO: 'copier', RO: 'rotation', MI: 'miroir', SC: 'echelle', O: 'decaler', AJ: 'ajuster2d', TR: 'ajuster2d', PR: 'prolonger', EX: 'prolonger', E: 'effacer', F: 'raccorder2d', J: 'joindre2d', X: 'decomposer', S: 'etirer' };
    for (const [tape, nom] of Object.entries(attendu)) expect(REPERTOIRE.trouver(tape)?.nom, tape).toBe(nom);
  });

  it('chaque commande pose une question que l’écran sait lire', () => {
    for (const c of COMMANDES) {
      const e = essai([ligne(0, 0, 10, 0), cadre(0, 0, 20, 10), rond(50, 50, 5), mot(0, 20, 'P1')]);
      e.choisir(0);
      e.s.lancer(c.nom);
      const { demande } = e.s.lire();
      if (!demande) continue;
      const i = lireInvite(demande.invite);
      expect(i.nom, demande.invite).not.toBe('');
      if (i.question === '') expect(demande.options?.length, demande.invite).toBeGreaterThan(1);
      expect(`${i.nom}${i.question}`, demande.invite).not.toMatch(/\[|\]|undefined|NaN/);
    }
  });
});

describe('la sélection suit ce qu’elle devient', () => {
  it('un trait coupé en deux : ses deux morceaux restent choisis', () => {
    const e = essai([ligne(0, 0, 40, 0), ligne(0, 10, 40, 10)]);
    e.choisir(0);
    e.tape('CU');
    e.clic(10, 0);
    e.tape('');
    expect(e.s.selection()).toHaveLength(2);
    // Et la sélection d'avant suit de même.
    e.choisir(2);
    e.s.choisir([]);
    e.tape('D', 'P');
    expect(e.s.selection()).toHaveLength(1);
  });

  it('un objet que l’on annule n’est plus choisi ; le rétablir le rend', () => {
    const e = essai();
    e.tape('L', '0,0', '@200,0', '');
    e.choisir(0);
    e.s.annuler();
    expect(e.s.selection()).toEqual([]);
    e.s.retablir();
    expect(e.s.selection()).toHaveLength(1);
  });
});

describe('ouvrir une planche', () => {
  const un = feuille([ligne(0, 0, 10, 0)], 10, 'un');

  it('une autre : ni commande, ni sélection n’y passent ; les réglages, si', () => {
    const e = essai(un);
    e.choisir(0);
    e.s.regler({ calque: 'axe' });
    e.s.masquer(new Set(['cotation']));
    e.tape('D');
    e.s.ouvrir(feuille([ligne(0, 0, 10, 0)], 10, 'deux'));
    auRepos(e);
    expect(e.s.selection()).toEqual([]);
    expect(e.s.precedente()).toEqual([]);
    expect(e.s.lire().masques.size).toBe(0);
    expect(e.s.reglages().calque).toBe('axe');
  });

  it('la même, redessinée : on garde ce qui y est encore', () => {
    const e = essai(feuille([ligne(0, 0, 10, 0), ligne(0, 5, 10, 5)], 10, 'un'));
    e.choisir(0, 1);
    e.s.ouvrir(feuille([ligne(0, 5, 10, 5), ligne(0, 7, 10, 7)], 10, 'un'));
    expect(e.s.selection()).toHaveLength(1);
    expect(e.dessin()).toMatchObject([{ a: { y: 5 } }, { a: { y: 7 } }]);
  });

  it('une retouche dont le modèle a emporté le support est à revoir, jusqu’à ce qu’on la vérifie', () => {
    const e = essai(un);
    e.choisir(0);
    e.tape('D', '@0,50');
    e.s.ouvrir(feuille([ligne(0, 1, 10, 1)], 10, 'un'));
    expect(e.planche().objets.map((x) => x.aRevoir)).toEqual([false, true]);
    e.s.verifier();
    expect(e.planche().objets.map((x) => x.aRevoir)).toEqual([false, false]);
    expect(e.depot.faites()).toEqual(['Déplacer 1 objet', 'Retouches vérifiées']);
  });

  it('une cote dont le modèle a emporté un bout est à revoir : on la choisit, et l’on s’en approche', () => {
    const e = essai(un);
    e.tape('COT');
    e.clic(0, 0);
    e.clic(10, 0);
    e.clic(5, 8);
    // Le trait s'allonge : la cote annonçait 100, elle les annonce encore.
    const longue = feuille([ligne(0, 0, 12, 0), ligne(0, 5, 10, 5)], 10, 'un');
    expect(e.planche().objets.some((x) => x.aRevoir)).toBe(false);
    e.s.ouvrir(longue);
    expect(e.planche().objets.filter((x) => x.aRevoir)).toMatchObject([{ source: { kind: 'cote', b: { x: 10 } } }]);
    e.s.revoir();
    expect(e.s.selection()).toHaveLength(1);
    expect(e.vue.appels.at(-1)).not.toBeNull();
    expect(e.journal()).toContain('1 retouche à revoir');
    // On tire son bout jusqu'au nouveau : elle dit de nouveau vrai.
    const bout = poigneesDesObjets(e.planche(), e.s.selection()).filter((q) => q.p.x === 10 && q.p.y === 0);
    e.s.attraper(bout);
    e.clic(12, 0);
    expect(e.planche().objets.some((x) => x.aRevoir)).toBe(false);
  });

  it('un autre projet : tout est oublié, sauf les réglages', () => {
    const e = essai(un);
    e.s.regler({ rayon: 25 });
    e.choisir(0);
    e.s.copierAuPressePapiers();
    e.tape('D');
    let fois = 0;
    e.s.ecouter(() => (fois += 1));
    e.s.vider();
    expect(fois).toBe(1);
    auRepos(e);
    expect(e.s.lire()).toMatchObject({ selection: [], journal: [] });
    expect(e.s.pressePapiers()).toBeNull();
    expect(e.s.reglages().rayon).toBe(25);
  });
});

describe('calques', () => {
  it('un calque masqué ne se choisit plus, ne se voit plus, et reste sur la planche', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(0, 5, 10, 5, 'axe')]);
    e.choisir(0, 1);
    e.s.masquer(new Set(['axe']));
    expect(e.s.selection()).toHaveLength(1);
    expect(e.dessin()).toHaveLength(1);
    expect(e.planche().affichee.scene.entities).toHaveLength(1);
    expect(e.planche().calques.get('axe')).toBe(1);
    e.tape('TOUT', 'E');
    e.s.masquer(new Set());
    expect(e.dessin()).toMatchObject([{ layer: 'axe' }]);
  });
});

describe('remettre et repartir', () => {
  it('ce que l’on a effacé se remet, objet par objet', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(0, 5, 10, 5)]);
    e.s.lancer('tout');
    e.tape('E');
    const [origine] = e.depot.retouches('essai')!.masques;
    expect(e.s.remettre([origine as string])).toBe(1);
    expect(e.dessin()).toMatchObject([{ a: { y: 0 } }]);
    expect(e.s.selection()).toHaveLength(1);
  });

  it('la planche générée revient d’un coup, et cela s’annule', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    e.tape('D', '@0,200', 'L', '0,0', '@200,200', '');
    e.s.repartirDeZero();
    expect(e.dessin()).toEqual([ligne(0, 0, 10, 0)]);
    e.s.annuler();
    expect(e.dessin()).toHaveLength(2);
  });
});

describe('Ctrl+Z', () => {
  it('reprend le dernier point d’un tracé, puis défait la dernière modification', () => {
    const e = essai();
    e.tape('PL', '0,0', '@200,0', '@0,200');
    e.s.revenir();
    expect(e.s.lire().demande?.base).toEqual(pt(10, 0));
    e.tape('');
    expect(e.dessin()).toHaveLength(1);
    e.s.revenir();
    expect(e.dessin()).toHaveLength(0);
  });
});

describe('poignées', () => {
  const attraper = (e: Essai, x: number, y: number): void => {
    const toutes = poigneesDesObjets(e.planche(), e.s.selection());
    const prise = toutes.find((q) => Math.hypot(q.p.x - x, q.p.y - y) < 1e-6) as PoigneeDObjet;
    e.s.attraper(solidaires(prise, toutes));
  };

  it('un bout se tire, à la main ou d’une longueur tapée dans la direction du pointeur', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    attraper(e, 10, 0);
    e.clic(15, 5);
    expect(e.dernier()).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 15, y: 5 } });
    attraper(e, 15, 5);
    e.vise(15, 50);
    e.tape('200');
    expect(e.dernier()).toMatchObject({ b: { x: 15, y: 15 } });
    expect(e.depot.faites()).toEqual(['Tirer 1 objet', 'Tirer 1 objet']);
  });

  it('deux traits choisis qui se touchent restent joints', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(10, 0, 10, 10)]);
    e.choisir(0, 1);
    attraper(e, 10, 0);
    e.clic(12, -3);
    expect(e.dessin()).toMatchObject([{ b: { x: 12, y: -3 } }, { a: { x: 12, y: -3 }, b: { x: 10, y: 10 } }]);
  });

  it('le côté d’un contour se tire parallèle à lui-même', () => {
    const e = essai([cadre(0, 0, 40, 20)]);
    e.choisir(0);
    attraper(e, 40, 10);
    e.clic(50, 10);
    expect(e.dernier()).toMatchObject({ points: [pt(0, 0), pt(50, 0), pt(50, 20), pt(0, 20)] });
  });

  it('« C » garde l’original et enchaîne les copies', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    attraper(e, 5, 0);
    e.tape('C');
    e.clic(5, 5);
    e.clic(5, 10);
    e.tape('');
    expect(e.dessin().map((l) => (l as Extract<DrawEntity, { kind: 'ligne' }>).a.y)).toEqual([0, 5, 10]);
  });

  it('un quadrant change le rayon ; un repère garde son fond sous lui', () => {
    const fond: DrawEntity = { kind: 'remplissage', contour: [pt(8, 8), pt(26, 8), pt(26, 14), pt(8, 14)], trous: [], gris: 1, layer: 'reperage' };
    const e = essai([rond(50, 50, 5), fond, mot(10, 10, 'P12', 'reperage')]);
    e.choisir(0);
    attraper(e, 55, 50);
    e.clic(58, 50);
    expect(e.dessin()[0]).toMatchObject({ r: 8 });
    e.choisir(1);
    attraper(e, 10, 10);
    e.clic(110, 10);
    expect(e.planche().affichee.scene.entities.find((x) => x.kind === 'remplissage')).toMatchObject({ contour: [pt(108, 8), pt(126, 8), pt(126, 14), pt(108, 14)] });
  });

  it('au-delà de trente objets, elles cacheraient le dessin', () => {
    const e = essai(Array.from({ length: 31 }, (_, i) => ligne(0, i, 10, i)));
    e.s.lancer('tout');
    expect(poigneesDesObjets(e.planche(), e.s.selection())).toEqual([]);
  });
});

describe('venir de la 3D', () => {
  it('choisit les repères de la pièce sur le dessin, et s’en approche', () => {
    const e = essai([mot(10, 10, 'PO1', 'reperage'), mot(200, 200, 'PO1'), mot(60, 10, 'TR1', 'reperage')]);
    e.s.trouver(['PO1']);
    expect(e.s.selection()).toHaveLength(1);
    expect(e.vue.appels.at(-1)?.min.x).toBeCloseTo(10, 6);
    expect(e.journal()).toMatch(/PO1 : 1 repère choisi/);
  });

  it('montre toute la planche quand elle n’est faite que pour la pièce', () => {
    const e = essai([mot(10, 10, 'PO1'), ligne(0, 0, 100, 0)]);
    e.s.trouver(['PO1']);
    expect(e.s.selection()).toHaveLength(1);
    expect(e.vue.appels.at(-1)).toBeNull();
    e.s.trouver(['XX9']);
    expect(e.journal()).toMatch(/XX9 : aucun repère sur cette planche/);
  });
});
