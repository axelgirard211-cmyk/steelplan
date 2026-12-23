import { decimal, milliers } from '../math/nombre';
import { findProfile } from '../catalog/index';
import { rad2deg } from '../math/tolerance';
import { minEdgeDistance, minGauge, minPitch, positionsDesAncrages, tigeDAncrage, type EndPlateParams } from './connections';
import { grilleDePlatine, semellesDerrierePlatine } from '../geometry/holes';
import { horsBornes } from './bornes';
import { defautsDesTravees, dilatation } from './bracing';
import { memeHauteurDePoteau } from './frame';
import { leftSlopeRad, rafterLength, ridgeHeight, rightSlopeRad } from './grid';
import { ETATS_MAX } from './etats';
import { longueursTropCourtes } from './longueurs';
import { barresEstimees, PLAFONDS } from './plafonds';
import type { ProjectParams } from './project';
import { sansObjet } from './sansObjet';
import { distribute } from './secondary';
import { CLASSES_EXECUTION } from './atelier';
import { verifierChiffrage } from './validationChiffrage';
import { verifierEnveloppe } from './validationEnveloppe';
import { verifierFacades } from './validationFacades';
import { verifierFerme } from './validationFerme';
import { verifierGenou } from './validationGenou';
import { verifierJarrets } from './validationJarrets';

export type IssueLevel = 'erreur' | 'avertissement';

export interface Issue {
  readonly level: IssueLevel;
  /** Chemin du paramètre fautif, ex. « frame.columnProfile ». */
  readonly path: string;
  readonly message: string;
}

/**
 * Rubrique de saisie où se corrige un paramètre.
 *
 * ⚠ Les messages citaient le chemin interne (« grid.span ») : il ne dit rien à
 * qui saisit, et ne lui dit pas OÙ corriger. La rubrique, si : c'est le titre de
 * la fiche qui porte le champ.
 */
export function rubriqueDe(path: string): string {
  const racine = path.split(/[.[]/)[0] as keyof ProjectParams;
  if (path === 'frame.enabled' || racine === 'truss') return 'Toiture';
  return RUBRIQUES[racine] ?? 'Projet';
}

const RUBRIQUES: Partial<Record<keyof ProjectParams, string>> = {
  meta: 'Cartouche et indices',
  grid: 'Trame — paramètres',
  frame: 'Portique',
  secondary: 'Ossature secondaire',
  ouvertures: 'Ouvertures',
  enveloppe: 'Couverture et bardage',
  bracing: 'Contreventements',
  connections: 'Assemblages',
  site: 'Site et charges climatiques',
  loads: 'Charges et critères',
  finition: 'Traitement de surface',
  atelier: 'Atelier',
  prix: 'Chiffrage',
  devis: 'Devis client',
  freeMembers: 'Barres libres',
};

/** Au-delà, ce n'est plus un toit que ce logiciel sait poser : la traverse longe le poteau (rad). */
const PENTE_MAXI = (75 * Math.PI) / 180;

/**
 * Validation du modèle à la frontière du système : un projet chargé depuis un
 * fichier ou saisi dans l'interface passe obligatoirement par ici avant d'être
 * utilisé par le générateur. Une `erreur` empêche la génération, un
 * `avertissement` la laisse passer en signalant un choix douteux.
 */
export function validateProject(p: ProjectParams): Issue[] {
  /*
   * ⚠ Une erreur suspend le dessin : elle ne porte que sur un réglage qui agit. La platine
   * d'une traverse restée fausse bloquait la ferme qui l'a remplacée, au nom d'un champ que
   * l'écran ne montre plus.
   */
  const agit = ({ path }: { readonly path: string }): boolean => !sansObjet(path, p);
  const courtes = longueursTropCourtes(p).filter(agit);
  const insenses = [...courtes, ...horsBornes(p).filter((b) => agit(b) && !courtes.some((c) => c.path === b.path))];
  const out: Issue[] = insenses.map((i) => ({ level: 'erreur', ...i }));
  /** Un nombre hors de sens est déjà refusé à son champ : rien à en déduire. */
  const insense = (debut: string): boolean => insenses.some((i) => i.path.startsWith(debut));
  const err = (path: string, message: string) => {
    if (agit({ path }) && !insenses.some((i) => i.path === path)) out.push({ level: 'erreur', path, message });
  };
  const warn = (path: string, message: string) =>
    out.push({ level: 'avertissement', path, message });

  const profil = (path: string, id: string) => {
    if (!findProfile(id)) err(path, `Profil « ${id} » absent du catalogue.`);
  };
  /*
   * ⚠ Tournure SANS ACCORD : les libellés sont tantôt masculins (« l'entraxe »,
   * « le diamètre »), tantôt féminins (« la portée », « la hauteur »).
   * « doit être strictement positif » donnait « La portée doit être strictement
   * positif » — une faute dans le message même qui reproche une erreur de saisie.
   */
  const positif = (path: string, v: number, label: string) => {
    if (!(v > 0)) err(path, `${label} : une valeur strictement positive est attendue.`);
  };


  /* --- Atelier ----------------------------------------------------- */
  const at = p.atelier;
  positif('atelier.barreLaminee', at.barreLaminee, 'La longueur des barres laminées');
  positif('atelier.barreTube', at.barreTube, 'La longueur des barres de tubes');
  if (!(at.traitDeScie >= 0)) err('atelier.traitDeScie', 'Le trait de scie ne peut pas être négatif.');
  if (!(at.tombee >= 0)) err('atelier.tombee', 'La tombée d’about ne peut pas être négative.');
  if (!CLASSES_EXECUTION.includes(at.classeExecution)) {
    err('atelier.classeExecution', `Classe d’exécution « ${at.classeExecution} » inconnue (EXC1, EXC2 ou EXC3).`);
  }
  positif('atelier.toleLongueur', at.toleLongueur, 'La longueur des tôles du commerce');
  positif('atelier.toleLargeur', at.toleLargeur, 'La largeur des tôles du commerce');
  if (!(at.jeuDecoupe >= 0)) err('atelier.jeuDecoupe', 'Le jeu de découpe ne peut pas être négatif.');
  if (!(at.chuteMaxi > 0 && at.chuteMaxi <= 1)) {
    err('atelier.chuteMaxi', `La chute maximale est une part, entre 0 et 1 (saisi : ${at.chuteMaxi}).`);
  }
  if (at.barreLaminee < 6000 && !insense('atelier.barreLaminee')) {
    warn('atelier.barreLaminee', `Barres de ${at.barreLaminee} mm : les laminés se livrent couramment en 12 m.`);
  }

  verifierChiffrage(p, warn);

  /* --- Trame ------------------------------------------------------- */
  const g = p.grid;
  if (!Number.isInteger(g.nBays) || g.nBays < 1) {
    err('grid.nBays', 'Le bâtiment doit compter au moins une travée entière.');
  }
  positif('grid.baySpacing', g.baySpacing, "L'entraxe des portiques");
  positif('grid.span', g.span, 'La portée');
  positif('grid.eaveHeight', g.eaveHeight, "La hauteur à l'égout");
  /*
   * ⚠ PLAFONDS MÉTIER, bloquants. La génération est synchrone : un fichier à
   * 2 000 travées figeait l'onglet avant le moindre message. Les bornes restent
   * larges — aucun hangar réel ne les approche.
   */
  const plafond = (path: string, v: number, max: number, message: string) => {
    if (v > max) err(path, message);
  };
  plafond('grid.nBays', g.nBays, PLAFONDS.travees, `Au plus ${PLAFONDS.travees} travées : recouper le bâtiment par des joints.`);
  plafond('grid.baySpacing', g.baySpacing, PLAFONDS.entraxe, `Entraxe des portiques limité à ${PLAFONDS.entraxe / 1000} m.`);
  plafond('grid.span', g.span, PLAFONDS.portee, `Portée limitée à ${PLAFONDS.portee / 1000} m.`);
  plafond('grid.eaveHeight', g.eaveHeight, PLAFONDS.hauteur, `Hauteur à l'égout limitée à ${PLAFONDS.hauteur / 1000} m.`);

  for (const [path, rad] of [
    ['grid.slope', leftSlopeRad(g)],
    ['grid.slopeRight', rightSlopeRad(g)],
  ] as const) {
    if (rad <= 0) err(path, 'La pente doit être strictement positive.');
    else if (!(rad <= PENTE_MAXI)) err(path, `La pente doit rester sous ${Math.round(rad2deg(PENTE_MAXI))}° (${Math.round(100 * Math.tan(PENTE_MAXI))} %).`);
    else if (rad > Math.PI / 4) {
      warn(path, `Pente de ${decimal(rad2deg(rad), 1)}° : inhabituelle en bâtiment industriel.`);
    }
  }
  if (g.baySpacing > 12000) {
    warn('grid.baySpacing', `Entraxe de ${decimal(g.baySpacing / 1000, 1)} m : pannes très sollicitées.`);
  }
  /*
   * ⚠ Une trame fausse fausse tout ce qu'on en déduit. Une portée négative
   * faisait signaler, en plus, un jarret « plus long que le rampant de −15 m » :
   * deux fautes affichées pour une seule saisie. Les contrôles qui dépendent de
   * la trame attendent qu'elle soit juste.
   */
  // Une pente raide sur une grande portée monte le faîtage sans limite.
  if (!out.some((i) => i.level === 'erreur' && i.path.startsWith('grid.')) && !(ridgeHeight(g) <= PLAFONDS.faitage)) {
    err('grid.slope', `Faîtage à plus de ${PLAFONDS.faitage / 1000} m : réduire la pente ou la portée.`);
  }
  const trameValide = !out.some((i) => i.level === 'erreur' && i.path.startsWith('grid.'));

  /* --- Structure principale ---------------------------------------- */
  // Les poteaux existent dans les deux cas : ces deux options ne commandent que
  // la nature de la toiture, traverse à âme pleine ou ferme treillis.
  if (!p.frame.enabled && !p.truss.enabled) {
    err('frame.enabled', 'Aucune toiture : activer la traverse à âme pleine ou la ferme treillis.');
  }
  if (p.frame.enabled && p.truss.enabled) {
    err('truss.enabled', 'Traverse à âme pleine et ferme treillis sont activées simultanément : choisir l’une des deux.');
  }

  // Une ferme pose sur les mêmes poteaux qu'une traverse.
  const f = p.frame;
  profil('frame.columnProfile', f.columnProfile);
  profil('frame.gableColumnProfile', f.gableColumnProfile);
  profil('frame.rafterProfile', f.rafterProfile);
  profil('frame.gableRafterProfile', f.gableRafterProfile);
  const platinesIllisibles = insense('connections.rafterToColumn.thickness') || insense('connections.ridge.thickness');
  if (f.enabled && !insense('frame.') && !platinesIllisibles) verifierJarrets(p, trameValide, err, warn);

  if (p.truss.enabled) {
    const t = p.truss;
    profil('truss.topChordProfile', t.topChordProfile);
    profil('truss.bottomChordProfile', t.bottomChordProfile);
    profil('truss.postProfile', t.postProfile);
    profil('truss.diagonalProfile', t.diagonalProfile);
    plafond('truss.nPanels', t.nPanels, PLAFONDS.panneaux, `Une ferme compte au plus ${PLAFONDS.panneaux} panneaux.`);
    verifierFerme(p, trameValide, err, warn);
  }

  /* --- Ossature secondaire ----------------------------------------- */
  const s = p.secondary;
  if (s.purlins.enabled) {
    profil('secondary.purlins.profile', s.purlins.profile);
    // L'entraxe OBTENU, sur le versant où elles sont le plus écartées : c'est lui que franchit le bac.
    if (trameValide && !insense('secondary.purlins')) {
      const versants = g.roofType === 'monopente' ? (['gauche'] as const) : (['gauche', 'droite'] as const);
      const { mode, spacing, count } = s.purlins;
      const obtenu = Math.round(Math.max(...versants.map((c) => distribute(rafterLength(g, c), mode, spacing, count).actualSpacing)));
      if (obtenu > 2500) {
        warn(`secondary.purlins.${mode === 'entraxe' ? 'spacing' : 'count'}`, `Entraxe de pannes de ${obtenu} mm : vérifier la portée admissible du bac.`);
      }
    }
  }
  if (s.rails.enabled) {
    profil('secondary.rails.profile', s.rails.profile);
    if (trameValide && s.rails.sillHeight >= g.eaveHeight) {
      err('secondary.rails.sillHeight', 'Le soubassement atteint ou dépasse la hauteur à l’égout.');
    }
  }
  if (s.gablePosts.enabled) {
    profil('secondary.gablePosts.profile', s.gablePosts.profile);
  }

  profil('ouvertures.profile', p.ouvertures.profile);
  profil('connections.purlinCleat.profile', p.connections.purlinCleat.profile);

  /*
   * ⚠ GARDE SUR LE NOMBRE DE BARRES. Les plafonds de trame ne suffisent pas : un
   * entraxe de pannes de 1 mm sur 100 m de rampant en génère 100 000 par travée.
   * Le compte est estimé à partir des seuls paramètres, AVANT toute génération.
   */
  // Un entraxe trop court, déjà signalé à son champ, ferait compter des milliers de barres.
  if (trameValide && !insense('secondary.')) {
    const { total, principal } = barresEstimees(p);
    if (!(total <= PLAFONDS.barres)) {
      err(principal, `Environ ${Number.isFinite(total) ? milliers(total) : '∞'} barres à générer (au plus ${milliers(PLAFONDS.barres)}) : augmenter l’entraxe ou réduire le nombre d’éléments.`);
    }
  }
  plafond('ouvertures.items', p.ouvertures.items.length, PLAFONDS.ouvertures, `Au plus ${PLAFONDS.ouvertures} ouvertures.`);
  plafond('etats', p.etats.length, ETATS_MAX, `Au plus ${ETATS_MAX} variantes et indices dans un même fichier : en supprimer.`);
  plafond('freeMembers', p.freeMembers.length, PLAFONDS.barresLibres, `Au plus ${PLAFONDS.barresLibres} barres libres.`);

  /* --- Contreventements -------------------------------------------- */
  for (const [path, set] of [
    ['bracing.roof', p.bracing.roof],
    ['bracing.wall', p.bracing.wall],
    ['bracing.gable', p.bracing.gable],
  ] as const) {
    if (!set.enabled) continue;
    profil(`${path}.profile`, set.profile);
    for (const m of defautsDesTravees(set.bays, trameValide ? g.nBays : null)) err(`${path}.bays`, m);
  }
  if (!p.bracing.roof.enabled && !p.bracing.wall.enabled) {
    warn('bracing', 'Aucun contreventement : la stabilité longitudinale du bâtiment n’est pas assurée.');
  }
  if (trameValide) dilatation(p, warn);

  /* --- Assemblages -------------------------------------------------- */
  const platine = (path: string, e: EndPlateParams) => {
    if (!(Number.isInteger(e.rows) && e.rows >= 2)) err(`${path}.rows`, 'Une platine d’about comporte au moins 2 rangées de boulons.');
    plafond(`${path}.rows`, e.rows, PLAFONDS.rangees, `Au plus ${PLAFONDS.rangees} rangées de boulons par platine.`);
    plafond(`${path}.cols`, e.cols, PLAFONDS.filesBoulons, `Au plus ${PLAFONDS.filesBoulons} files de boulons par platine.`);
    if (insense(`${path}.bolt`)) return;
    const eMin = minEdgeDistance(e.bolt);
    if (e.edgeDistance < eMin) {
      err(`${path}.edgeDistance`, `Pince de ${e.edgeDistance} mm inférieure au minimum EN 1993-1-8 (${eMin.toFixed(0)} mm pour un M${e.bolt.d}).`);
    }
    const gMin = minGauge(e.bolt);
    if (e.cols > 1 && e.gauge < gMin) {
      err(`${path}.gauge`, `Entraxe de files de ${e.gauge} mm inférieur au minimum (${gMin.toFixed(0)} mm pour un M${e.bolt.d}).`);
    }
  };
  platine('connections.rafterToColumn', p.connections.rafterToColumn);
  platine('connections.ridge', p.connections.ridge);
  if (p.frame.enabled && !insense('connections.rafterToColumn')) verifierGenou(p, err, warn);

  // Éclisse posée : bornée comme une platine (un million de rangées figeait la génération).
  if (p.connections.splice.enabled) {
    const sp = p.connections.splice;
    if (!(Number.isInteger(sp.rows) && sp.rows >= 2)) err('connections.splice.rows', 'Une éclisse comporte au moins 2 rangées de boulons.');
    plafond('connections.splice.rows', sp.rows, PLAFONDS.rangees, `Au plus ${PLAFONDS.rangees} rangées de boulons par éclisse.`);
  }

  /*
   * ⚠ Les rangées doivent TENIR sur la platine : entre les deux pinces, à 2,2 d0
   * l'une de l'autre au moins, et hors des semelles de la traverse. Six rangées
   * de M20 sur un IPE 240 se touchaient, et rien ne le disait.
   */
  const rafter = findProfile(p.frame.rafterProfile);
  // Une grille démesurée est déjà refusée plus haut : ne pas la construire.
  const grillesRaisonnables =
    !insense('connections.rafterToColumn') &&
    !insense('connections.ridge') &&
    [p.connections.rafterToColumn, p.connections.ridge].every((e) => e.rows <= PLAFONDS.rangees && e.cols <= PLAFONDS.filesBoulons);
  if (trameValide && grillesRaisonnables && p.frame.enabled && rafter && rafter.shape === 'I') {
    const cosA = Math.cos(leftSlopeRad(p.grid));
    for (const [path, e, haunch] of [
      ['connections.rafterToColumn', p.connections.rafterToColumn, p.frame.haunch],
      ['connections.ridge', p.connections.ridge, p.frame.ridgeHaunch],
    ] as const) {
      if (path === 'connections.ridge' && p.grid.roofType === 'monopente') continue;
      const hauteur = haunch.enabled ? Math.max(haunch.depth, rafter.h / cosA) : rafter.h / cosA;
      const grille = grilleDePlatine({ ...e, hauteurUtile: hauteur, semelles: semellesDerrierePlatine(rafter.h, rafter.tf, cosA, hauteur) });
      const bas = Math.min(...grille.map((q) => q.z));
      if (hauteur / 2 + bas < e.edgeDistance - 1) {
        err(
          `${path}.rows`,
          `${e.rows} rangées de M${e.bolt.d} ne tiennent pas sur la platine (${Math.round(hauteur)} mm utiles, entraxe mini ${Math.ceil(minPitch(e.bolt))} mm, semelles évitées) : réduire le nombre de rangées${haunch.enabled ? '' : ' ou ajouter un jarret'}.`,
        );
      }
    }
  }

  // Portique de pignon distinct : ses POTEAUX ont la hauteur des poteaux courants. Sa traverse, elle,
  // peut différer : le portique est relevé pour en aligner le dessus.
  const [courant, pignon] = [findProfile(f.columnProfile), findProfile(f.gableColumnProfile)];
  if (courant && pignon && !memeHauteurDePoteau(courant.id, pignon.id)) {
    err(
      'frame.gableColumnProfile',
      `Poteau de pignon ${pignon.id} (h = ${pignon.h} mm) de hauteur différente du poteau courant ${courant.id} (h = ${courant.h} mm) : les lisses de long pan ne seraient plus dans un même plan. Choisir un profil de même hauteur.`,
    );
  }

  const cb = p.connections.columnBase;
  if (cb.anchorCount <= PLAFONDS.ancrages && !insense('connections.columnBase')) {
    const col = findProfile(p.frame.columnProfile);
    if (col && cb.length < col.h) {
      err('connections.columnBase.length', `Platine de pied (${cb.length} mm) plus courte que la hauteur du poteau ${col.id} (${col.h} mm).`);
    }
    if (col && cb.width < col.b) {
      err('connections.columnBase.width', `Platine de pied (${cb.width} mm) plus étroite que la semelle du poteau ${col.id} (${col.b} mm).`);
    }
    /*
     * Chaque écrou d'ancrage doit tomber HORS du poteau : une tige implantée sous
     * la semelle traverse le profil — on ne la serre pas, on ne la monte même pas.
     */
    const cle = 0.87 * tigeDAncrage(cb).bolt.d;
    const dessous = col
      ? positionsDesAncrages(cb).some((a) => Math.abs(a.z) < col.h / 2 + cle && Math.abs(a.y) < col.b / 2 + cle)
      : false;
    if (col && dessous) {
      err(
        'connections.columnBase.length',
        `Tiges d'ancrage sous le poteau ${col.id} : allongez la platine de pied (${cb.length} mm) — il faut au moins ${Math.ceil(col.h / 2 + cle)} mm de l'axe à chaque tige.`,
      );
    }
  }
  plafond('connections.columnBase.anchorCount', cb.anchorCount, PLAFONDS.ancrages, `Au plus ${PLAFONDS.ancrages} tiges d’ancrage par pied.`);
  if (!Number.isInteger(cb.anchorCount) || cb.anchorCount < 1) {
    err('connections.columnBase.anchorCount', 'Le nombre de tiges d’ancrage est un entier, au moins 1.');
  }
  if (p.frame.baseFixity === 'encastre' && cb.anchorCount < 4) {
    err('connections.columnBase.anchorCount', 'Un pied encastré demande au moins 4 tiges d’ancrage.');
  }

  verifierFacades(p, err, warn);
  verifierEnveloppe(p, trameValide, err, warn);

  /* --- Charges ------------------------------------------------------ */
  const l = p.loads;
  if (p.site.mode !== 'eurocode' && l.loads.neige === 0 && l.loads.exploitation === 0) {
    warn('loads.loads', 'Ni neige ni charge d’exploitation : les vérifications seront peu représentatives.');
  }
  for (const [k, v] of Object.entries(l.deflection)) {
    if (v < 50 && !insense(`loads.deflection.${k}`)) warn(`loads.deflection.${k}`, `Limite de flèche L/${v} : très permissive.`);
  }

  /* --- Barres libres ------------------------------------------------ */
  const vus = new Set<string>();
  for (const m of p.freeMembers) {
    profil(`freeMembers.${m.id}.profile`, m.profile);
    if (vus.has(m.id)) err(`freeMembers.${m.id}`, `Identifiant de barre libre en double : « ${m.id} ».`);
    vus.add(m.id);
    const d = Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z);
    if (d < 1) err(`freeMembers.${m.id}`, 'Barre de longueur nulle.');
  }

  /* --- Cartouche et historique des indices -------------------------- */
  /*
   * AVERTISSEMENT, pas erreur : un écart ne rend pas le dossier faux, il le rend
   * douteux. Le modèle reste générable ; le projeteur doit simplement savoir que
   * son cartouche et son tableau d'indices ne disent pas la même chose.
   */
  const revs = p.meta.revisions;
  const derniere = revs[revs.length - 1];
  if (derniere && derniere.indice !== p.meta.indice) {
    warn(
      'meta.indice',
      `Le cartouche est à l’indice « ${p.meta.indice} » mais la dernière diffusion ` +
        `inscrite est l’indice « ${derniere.indice} ».`,
    );
  }
  const indices = new Set<string>();
  for (const r of revs) {
    if (indices.has(r.indice)) {
      warn('meta.revisions', `L’indice « ${r.indice} » figure deux fois dans l’historique.`);
    }
    indices.add(r.indice);
  }

  return out;
}

/** Le projet est-il générable (aucune erreur bloquante) ? */
export function isValid(issues: readonly Issue[]): boolean {
  return !issues.some((i) => i.level === 'erreur');
}
