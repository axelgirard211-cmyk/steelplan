import { getProfile } from '../../catalog/index';
import { dimensionsPlatineDeFaitage, semellesDuFaitage } from '../../build/connections/platines';
import { semellesDerrierePlatine } from '../../geometry/holes';
import { platDeFermeture, raidisseurDuPoteau } from '../../geometry/raidisseur';
import { ridgeAngle } from '../../model/grid';
import { depasse } from '../../math/tolerance';
import type { HaunchParams } from '../../model/frame';
import type { ProjectParams } from '../../model/project';
import { premiereRangeeSousLePlat, teteFermee } from '../../model/teteDePoteau';
import type { EnveloppeAppui } from '../reactions';
import type { EffortsDeGenou, EffortsDuPortique } from './efforts';
import { verifierPiedPoteau } from './piedPoteau';
import { platineAbout, type ContextePlatine, type PoteauDuGenou, type VerificateurDePlatine } from './platineAbout';
import { contexteDuRaccord, verifierRaccord } from './raccord';
import type { AssemblageCheck } from './types';

/**
 * ORCHESTRATION DES VÉRIFICATIONS D'ASSEMBLAGE.
 *
 * Les efforts viennent des nœuds du portique (voir `efforts.ts`), la géométrie du
 * générateur qui pose les tôles ; ce module met l'un en face de l'autre et garde,
 * pour chaque détail, le cas le plus défavorable.
 */

export type { AssemblageCheck, VerifAssemblage } from './types';
export { effortsAuxNoeuds, type EffortsDuPortique } from './efforts';

/**
 * Toutes les vérifications d'assemblage du projet.
 *
 * ⚠ On retient, pour chaque assemblage, la combinaison qui donne le TAUX le plus
 * élevé — et non celle qui donne le moment le plus élevé. Un assemblage peut
 * être gouverné par le tranchant sous une combinaison et par le moment sous une
 * autre ; ne garder que la plus fléchie ferait disparaître le cas critique.
 *
 * De même pour les genoux d'un bâtiment : un seul détail part en atelier pour
 * tous, une seule ligne au rapport, celle du genou le plus sollicité — nommé.
 */
export function verifierAssemblages(
  p: ProjectParams,
  efforts: readonly EffortsDuPortique[],
  reactions: readonly EnveloppeAppui[],
): AssemblageCheck[] {
  const out = new Map<string, AssemblageCheck>();
  const retenir = (c: AssemblageCheck): void => {
    const actuel = out.get(c.id);
    if (!actuel || estPire(c, actuel)) out.set(c.id, c);
  };

  if (p.frame.enabled) {
    // Les résistances ne dépendent que des profils et de la pente : établies une
    // fois, elles servent à toutes les combinaisons.
    const platines = new Map<string, VerificateurDePlatine>();
    const platine = (cle: string, contexte: () => ContextePlatine): VerificateurDePlatine => {
      const connue = platines.get(cle);
      if (connue) return connue;
      const v = platineAbout(contexte());
      platines.set(cle, v);
      return v;
    };
    for (const e of efforts) {
      for (const g of e.genoux) {
        const cle = `genou|${g.profilPoteau}|${g.profilTraverse}|${g.montee.toFixed(4)}`;
        retenir(platine(cle, () => contexteDuGenou(p, g)).verifier(g));
      }
      const f = e.faitage;
      if (f) retenir(platine(`faitage|${f.profilTraverse}`, () => contexteDuFaitage(p, f.profilTraverse)).verifier(f));
      for (const r of e.raccords) {
        const joint = platine(`raccord|${r.profilTraverse}`, () => contexteDuRaccord(p, r.profilTraverse));
        verifierRaccord(p, joint, r).forEach(retenir);
      }
    }
  }

  /*
   * Pieds de poteaux : un seul résultat, celui du pied le plus sollicité. Les
   * douze pieds d'un bâtiment ont la même platine ; sortir douze lignes
   * identiques noierait la seule qui compte.
   *
   * ⚠ Chaque pied est vérifié sous CHACUNE de ses combinaisons ultimes, avec
   * ses efforts concomitants. Retenir d'abord « le pied le plus comprimé »
   * puis lui associer le moment maximal d'une autre combinaison laissait de
   * côté le pied qui se soulève sous son moment — celui qui arrache ses tiges.
   * Les combinaisons de service (ELS) n'entrent pas : un assemblage se vérifie
   * à l'état limite ultime.
   */
  for (const a of reactions) {
    const cas = (a.cas ?? [a.compression, a.soulevement, a.horizontal, a.moment]).filter(
      (r) => !r.combinaison.startsWith('ELS'),
    );
    if (cas.length === 0) continue;
    retenir(
      verifierPiedPoteau(
        {
          id: 'pied',
          libelle: `Pied de poteau (le plus chargé : ${a.repere})`,
          cb: p.connections.columnBase,
          profilPoteau: a.poteau?.profileId ?? p.frame.columnProfile,
          nuance: a.poteau?.grade ?? p.frame.grade,
        },
        ...cas,
      ),
    );
  }

  return [...out.values()].sort((a, b) => b.ratio - a.ratio);
}

/**
 * Le plus défavorable de deux cas du même assemblage : au taux le plus élevé, et
 * à égalité au taux suivant.
 *
 * ⚠ L'élancement d'un raidisseur ne dépend d'aucune charge : quand il gouverne,
 * toutes les combinaisons se valent. On gardait la première venue, et le rapport
 * donnait le moment et les cordons d'un genou qui n'était pas le plus chargé.
 */
function estPire(c: AssemblageCheck, actuel: AssemblageCheck): boolean {
  if (depasse(c.ratio, actuel.ratio)) return true;
  if (depasse(actuel.ratio, c.ratio)) return false;
  const duPlusFort = (x: AssemblageCheck): number[] => x.verifs.map((v) => v.ratio).sort((a, b) => b - a);
  const reference = duPlusFort(actuel);
  const ecart = duPlusFort(c).map((r, i) => ({ r, ref: reference[i] ?? 0 })).find(({ r, ref }) => depasse(r, ref) || depasse(ref, r));
  return ecart !== undefined && depasse(ecart.r, ecart.ref);
}

/**
 * Inclinaison de la semelle d'un jarret : celle du jarret sur la traverse, plus
 * la pente. Sa poussée arrive de biais ; seule sa projection horizontale est
 * utile, et c'est la plus inclinée des deux positions possibles qu'on retient.
 */
function cosinusDuJarret(h: HaunchParams, hTraverse: number, pente: number): number {
  return Math.cos(Math.atan2(Math.max(0, h.depth - hTraverse), Math.max(1, h.length)) + pente);
}

function contexteDuGenou(p: ProjectParams, g: EffortsDeGenou): ContextePlatine {
  const tr = getProfile(g.profilTraverse);
  const po = getProfile(g.profilPoteau);
  const pente = Math.acos(Math.min(1, g.cosinus));
  const jarret = p.frame.haunch;
  // Les hauteurs mêmes de `genou` : la coupe est d'aplomb, la section y est haute de h / cos α.
  const hTraverse = tr.h / g.cosinus;
  const sousJarret = jarret.enabled ? Math.max(0, jarret.depth - tr.h) : 0;
  const hauteurAssemblage = hTraverse + sousJarret;
  const semelles = tr.shape === 'I' ? semellesDerrierePlatine(tr.h, tr.tf, g.cosinus, hauteurAssemblage) : [];
  const avecJarret = semelles.length > 2;

  const r = p.connections.raidisseurs;
  const poteau: PoteauDuGenou | undefined =
    po.shape === 'I'
      ? {
          profil: po,
          nuance: p.frame.grade,
          ...(teteFermee(p) ? { haut: platDeFermeture(po, r.epaisseur, p.frame.grade) } : {}),
          ...(r.bas ? { bas: raidisseurDuPoteau(po, r.epaisseur, p.frame.grade) } : {}),
        }
      : undefined;

  return {
    id: 'genou',
    libelle: 'Platine d’about traverse–poteau (genou)',
    ep: p.connections.rafterToColumn,
    hauteurAssemblage,
    largeurPorteur: po.b,
    profilBarre: g.profilTraverse,
    nuance: p.frame.grade,
    semelles,
    ...(po.shape === 'I' ? { premiereRangee: premiereRangeeSousLePlat(p, po, g.montee) } : {}),
    axe: hTraverse / 2,
    cosinus: { haut: g.cosinus, bas: avecJarret ? cosinusDuJarret(jarret, tr.h, pente) : g.cosinus },
    jarret: avecJarret,
    ...(poteau ? { poteau } : {}),
  };
}

function contexteDuFaitage(p: ProjectParams, profilTraverse: string): ContextePlatine {
  const tr = getProfile(profilTraverse);
  const pente = ridgeAngle(p.grid);
  const { hauteurUtile } = dimensionsPlatineDeFaitage(p, profilTraverse);
  const semelles = semellesDuFaitage(p, hauteurUtile, profilTraverse);
  const avecJarret = semelles.length > 2;
  return {
    id: 'faitage',
    libelle: 'Platine d’about de faîtage',
    ep: p.connections.ridge,
    hauteurAssemblage: hauteurUtile,
    largeurPorteur: tr.b,
    profilBarre: profilTraverse,
    nuance: p.frame.grade,
    semelles,
    axe: tr.h / Math.cos(pente) / 2,
    cosinus: {
      haut: Math.cos(pente),
      bas: avecJarret ? cosinusDuJarret(p.frame.ridgeHaunch, tr.h, pente) : Math.cos(pente),
    },
    jarret: avecJarret,
  };
}
