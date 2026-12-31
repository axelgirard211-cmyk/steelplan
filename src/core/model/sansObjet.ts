import { findProfile } from '../catalog/index';
import type { ProjectParams } from './project';
import { panneEnTete, teteFermee } from './teteDePoteau';

/** Le début d'un chemin de réglage, et ce qu'il faut au bâtiment pour que ce réglage y change quelque chose. */
type Regle = readonly [debut: string, objet: boolean];

/**
 * RÉGLAGES SANS OBJET : ceux qui ne changent rien au bâtiment décrit.
 *
 * ⚠ Une seule liste, pour la saisie, qui ne les montre pas, et pour la comparaison de deux
 * états, qui les tait. Sous une ferme, l'écran proposait encore les platines, les raidisseurs
 * et les jarrets de la traverse qu'elle remplace ; on les réglait pour rien. Un test essaie
 * chaque réglage de l'ouvrage sur un bâtiment de chaque famille : ce qui n'est pas ici doit agir.
 */
export function sansObjet(chemin: string, p: ProjectParams): boolean {
  const { frame: f, truss: t, secondary: s, connections: c } = p;
  const deuxVersants = p.grid.roofType === 'bipente';
  const calculees = p.site.mode === 'eurocode';
  const froid = (id: string): boolean => ['Z', 'C'].includes(findProfile(id)?.shape ?? '');

  // Rien à régler ici : l'interrupteur de l'organe n'y ferait rien non plus.
  const absents: readonly Regle[] = [
    ['grid.asymmetric', deuxVersants],
    ['grid.slopeRight', deuxVersants && p.grid.asymmetric],
    ['frame.rafterProfile', f.enabled],
    ['frame.haunch.', f.enabled],
    ['frame.ridgeHaunch.', f.enabled && deuxVersants],
    // D'une seule travée, le bâtiment n'a pas de portique courant dont distinguer ses pignons.
    ['frame.distinctGableFrame', p.grid.nBays > 1],
    ['frame.gable', p.grid.nBays > 1],
    ['frame.gableRafterProfile', f.enabled],
    // Sous un entrait droit, la pente impose la hauteur au faîtage.
    ['truss.heightAtRidge', !t.straightTie],
    ['truss.warrenWithPosts', t.type === 'warren'],
    ['secondary.purlins.spacing', s.purlins.mode === 'entraxe'],
    ['secondary.purlins.count', s.purlins.mode === 'nombre'],
    ['secondary.purlins.raideurPeau', froid(s.purlins.profile)],
    ['secondary.rails.spacing', s.rails.mode === 'entraxe'],
    ['secondary.rails.count', s.rails.mode === 'nombre'],
    ['secondary.rails.raideurPeau', froid(s.rails.profile)],
    ['secondary.gablePosts.spacing', s.gablePosts.mode === 'entraxe'],
    ['secondary.gablePosts.count', s.gablePosts.mode === 'nombre'],
    // Une ferme ne pèse pas sur les potelets par des oblongs.
    ['secondary.gablePosts.courseTete', f.enabled],
    ['ouvertures.', p.ouvertures.items.length > 0],
    ['enveloppe.bardage.', s.rails.enabled],
    ['enveloppe.bardage.pignon', s.rails.onGables],
    // Un pignon se contrevente dans ses mailles de rive : il n'a pas de travées.
    ['bracing.gable.bays', false],
    ['connections.rafterToColumn.', f.enabled],
    ['connections.raidisseurs.', f.enabled],
    // La première panne s'y pose : la tête du poteau est fermée de toute façon.
    ['connections.raidisseurs.haut', !panneEnTete(p)],
    ['connections.raidisseurs.epaisseur', c.raidisseurs.bas || teteFermee(p)],
    ['connections.ridge.', f.enabled && deuxVersants],
    ['connections.splice.', f.enabled],
    ['connections.gusset.edgeMargin', t.enabled],
    ['connections.purlinCleat.', s.purlins.enabled],
    ['site.zone', calculees],
    ['site.terrain', calculees],
    ['site.altitude', calculees],
    ['loads.loads.neige', !calculees],
    ['loads.loads.vent', !calculees],
    ['finition.preparation', p.finition.type === 'peinture'],
    ['finition.categorie', p.finition.type === 'peinture'],
    ['finition.couches', p.finition.type === 'peinture'],
    ['finition.zincMicrons', p.finition.type === 'galvanisation'],
  ];
  // L'organe est éteint : seul son interrupteur garde un objet.
  const eteints: readonly Regle[] = [
    ['truss.', t.enabled],
    ['frame.haunch.', f.haunch.enabled],
    ['frame.ridgeHaunch.', f.ridgeHaunch.enabled],
    ['frame.gable', f.distinctGableFrame],
    ['secondary.purlins.', s.purlins.enabled],
    ['secondary.purlins.sagBars.', s.purlins.sagBars.enabled],
    ['secondary.rails.', s.rails.enabled],
    ['secondary.gablePosts.', s.gablePosts.enabled],
    ['ouvertures.', p.ouvertures.enabled],
    ['enveloppe.couverture.', p.enveloppe.couverture.enabled],
    ['enveloppe.bardage.', p.enveloppe.bardage.enabled],
    ['bracing.roof.', p.bracing.roof.enabled],
    ['bracing.wall.', p.bracing.wall.enabled],
    ['bracing.gable.', p.bracing.gable.enabled],
    ['connections.splice.', c.splice.enabled],
    ['connections.purlinCleat.', c.purlinCleat.enabled],
  ];
  const manque = (regles: readonly Regle[]): boolean => regles.some(([debut, objet]) => !objet && chemin.startsWith(debut));
  return manque(absents) || (!chemin.endsWith('.enabled') && manque(eteints));
}
