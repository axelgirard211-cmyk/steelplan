import { describe, expect, it } from 'vitest';
import { enveloppeBom } from '../../bom/enveloppe';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { getProfile } from '../../catalog/index';
import { cutLengths, memberMassKg } from '../../geometry/member';
import { decimal } from '../../math/nombre';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { systemeEnveloppe } from '../../model/enveloppe';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { poidsMort } from '../poidsMort';

/**
 * TOUT LE POIDS DU BÂTIMENT ARRIVE AUX MASSIFS.
 *
 * ⚠ Le portique ne portait que ses barres, les pannes et la couverture. Lisses,
 * bardage, palées, platines et jarrets n'étaient sur aucun poteau : il manquait
 * 27 % du poids mort du projet par défaut à la descente de charges — autant de
 * béton en trop contre le soulèvement, et de charge en moins sous la semelle.
 */

const P = DEFAULT_PROJECT;
const PORTAIL: Ouverture = { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 };
const CAS: { nom: string; p: ProjectParams }[] = [
  ...TEMPLATES.map((t) => ({ nom: t.id, p: t.build() })),
  { nom: 'percé', p: { ...P, ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items: [PORTAIL] } } },
  { nom: 'une travée', p: { ...P, grid: { ...P.grid, nBays: 1 } } },
  { nom: 'sans potelet', p: { ...P, secondary: { ...P.secondary, gablePosts: { ...P.secondary.gablePosts, enabled: false } } } },
];

const kN = (kg: number): number => (kg * 9.81) / 1000;
const verifier = (p: ProjectParams) => {
  const model = buildProject(p);
  return { model, r: runChecks(p, model) };
};
/** Σ des réactions verticales sous G seule : poteaux, potelets et montants d'ouverture (kN). */
function rendu({ model, r }: ReturnType<typeof verifier>, file?: 'A' | 'B'): number {
  const poteaux = r.reactions
    .filter((a) => !file || a.repere.startsWith(file))
    .reduce((t, a) => t + a.elementaires!.find((e) => e.combinaison.startsWith('G —'))!.fz, 0);
  if (file) return poteaux;
  const parRepere = new Map(r.piedsDeFacade.map((x) => [x.mark, x.poids]));
  return poteaux + model.members.reduce((t, m) => t + (parRepere.get(m.mark) ?? 0), 0);
}

describe('poids mort rendu aux massifs', () => {
  for (const { nom, p } of CAS) {
    it(`${nom} : l’acier et le bardage, à 3 % près`, () => {
      // Sans charge permanente saisie, il ne reste que ce que le modèle pèse. L'écart admis
      // tient aux barres du portique, que le calcul prend de nœud à nœud.
      const cas = verifier({ ...p, loads: { ...p.loads, loads: { ...p.loads.loads, permanent: 0 } } });
      const { model } = cas;
      const libres = model.members.filter((m) => m.role === 'libre').reduce((t, m) => t + memberMassKg(m), 0);
      const bardage = enveloppeBom(p).lots.find((l) => l.nature === 'bardage');
      const attendu = kN(model.stats.massKg - libres + (bardage ? bardage.surfacePosee * bardage.systeme.masse : 0));
      expect(Math.abs(rendu(cas) / attendu - 1)).toBeLessThan(0.03);
    });
  }

  it('charge les poteaux du long pan bardé, pas ceux d’en face', () => {
    // Bardage lourd d'un seul côté : le poids ne passe pas de l'autre.
    const seul = (droit: boolean): ProjectParams => ({
      ...P,
      loads: { ...P.loads, loads: { ...P.loads.loads, permanent: 0 } },
      enveloppe: {
        ...P.enveloppe,
        bardage: { ...P.enveloppe.bardage, enabled: true, systeme: 'double-peau', longPanGauche: false, longPanDroit: droit, pignonOuest: false, pignonEst: false },
      },
    });
    const [sans, avec] = [verifier(seul(false)), verifier(seul(true))];
    const pan = enveloppeBom(seul(true)).pans.find((x) => x.id === 'long-pan-droit')!;
    expect(rendu(avec, 'B') - rendu(sans, 'B')).toBeCloseTo(kN(pan.surfaceNette * 18), 0);
    expect(Math.abs(rendu(avec, 'A') - rendu(sans, 'A'))).toBeLessThan(0.5);
  });

  it('ne pousse ni ne fléchit : la façade descend droit par les poteaux', () => {
    const lourd: ProjectParams = { ...P, enveloppe: { ...P.enveloppe, bardage: { ...P.enveloppe.bardage, enabled: true, systeme: 'double-peau' } } };
    const g = (p: ProjectParams) => verifier(p).r.reactions.find((a) => a.repere === 'A3')!.elementaires!.find((e) => e.combinaison.startsWith('G —'))!;
    const [leger, charge] = [g(P), g(lourd)];
    expect(charge.fz - leger.fz).toBeGreaterThan(3);
    expect(charge.fy).toBeCloseTo(leger.fy, 1);
  });

  it('se tait quand le poids propre est décoché : il est alors dans la charge saisie', () => {
    const sans: ProjectParams = { ...P, loads: { ...P.loads, loads: { ...P.loads.loads, includeSelfWeight: false } } };
    const a = verifier(sans).r.reactions.find((x) => x.repere === 'A3')!.elementaires!.find((e) => e.combinaison.startsWith('G —'))!;
    // Une travée de demi-toiture, et rien d'autre.
    expect(a.fz).toBeLessThan(P.loads.loads.permanent * 6 * 11);
  });

  it('compte à part la toiture, les deux long pans et les pignons', () => {
    const w = poidsMort(P, buildProject(P));
    for (const v of [w.toiture, ...w.longPans, w.pignons]) {
      expect(v).toBeGreaterThan(0.05);
      expect(v).toBeLessThan(0.5);
    }
    expect(w.longPans[0]).toBeCloseTo(w.longPans[1], 3);
  });
});

describe('poids porté par l’ossature secondaire', () => {
  // Ni neige, ni vent, ni exploitation : il ne reste que 1,35 G.
  const G_SEUL = (p: ProjectParams): ProjectParams => ({
    ...p,
    loads: { ...p.loads, loads: { ...p.loads.loads, exploitation: 0, neige: 0, ventPression: 0, ventDepression: 0 } },
  });
  /** Poids linéique d'un profil (kN/m). */
  const g = (profil: string): number => kN(getProfile(profil as Parameters<typeof getProfile>[0]).G);

  it('panne : la couverture sur son entraxe, et son propre poids UNE fois', () => {
    // ⚠ Il y était deux fois : 12 % de trop sous la neige, et surtout 12 % de moins
    // contre le soulèvement, où le poids retient la panne.
    const { model, r } = verifier(G_SEUL(P));
    const cos = Math.cos(Math.atan(0.1));
    const q = 1.35 * (P.loads.loads.permanent * (model.spacings.purlins / 1000) + g(P.secondary.purlins.profile));
    expect(r.lines.find((l) => l.role === 'panne')!.vEd).toBeCloseTo((q * cos * 6) / 2, 2);
  });

  it('lisse : fléchie sur son axe faible par son poids et par le bardage qu’elle tient', () => {
    const { model, r } = verifier(G_SEUL(P));
    const l = r.lines.find((x) => x.role === 'lisse')!;
    // La plus chargée de son repère : la dernière du long pan, à 5 020 sous un mur de 6 406.
    const bande = 1340 / 2 + (6406 - 5020) / 2;
    const q = 1.35 * (g(P.secondary.rails.profile) + kN(systemeEnveloppe(P.enveloppe.bardage.systeme).masse) * (bande / 1000));
    const portee = cutLengths(model.members.find((m) => m.mark === l.mark)!).axis / 1000;
    expect(l.mzEd).toBeCloseTo((q * portee ** 2) / 8, 2);
    // Façades laissées ouvertes : la lisse ne porte qu'elle-même.
    const nue = verifier(G_SEUL({ ...P, enveloppe: { ...P.enveloppe, bardage: { ...P.enveloppe.bardage, enabled: false } } }));
    expect(nue.r.lines.find((x) => x.role === 'lisse')!.mzEd).toBeCloseTo((1.35 * g(P.secondary.rails.profile) * portee ** 2) / 8, 2);
  });
});

describe('hypothèse de poids mort', () => {
  const dite = (p: ProjectParams): string => verifier(p).r.hypotheses.find((h) => h.startsWith('Charge permanente'))!;

  it('dit ce que le logiciel a pesé, et où ce poids descend', () => {
    const w = poidsMort(P, buildProject(P));
    const h = dite(P);
    expect(h).toContain(`0,25 kN/m² saisis`);
    expect(h).toContain(`${decimal(w.toiture, 2)} kN/m²`);
    expect(h).toContain(`${decimal(w.longPans[0], 2)} kN/m²`);
    expect(h).toMatch(/bardage/);
  });

  it('avertit que tout doit être saisi quand le poids propre est décoché', () => {
    const h = dite({ ...P, loads: { ...P.loads, loads: { ...P.loads.loads, includeSelfWeight: false } } });
    expect(h).toMatch(/seule/);
    expect(h).toMatch(/façade/);
  });
});
