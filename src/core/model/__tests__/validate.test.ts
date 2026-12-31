import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../defaults';
import type { ProjectParams } from '../project';
import { getTemplate } from '../templates';
import { validateProject, type Issue } from '../validate';

const ferme = getTemplate('ferme-treillis')!.build();

/** Ce que la validation dit d'un réglage, par son chemin. */
const dit = (p: ProjectParams, chemin: string): Issue[] => validateProject(p).filter((i) => i.path === chemin);

describe('une ferme a des poteaux, elle aussi', () => {
  // ⚠ Leurs contrôles attendaient une traverse à âme pleine : sous une ferme, une platine de
  // pied plus courte que son poteau partait à l'atelier sans un mot.
  it('refuse un profil de poteau inconnu', () => {
    expect(dit({ ...ferme, frame: { ...ferme.frame, columnProfile: 'HEA 999' } }, 'frame.columnProfile')).toHaveLength(1);
  });

  it('refuse des poteaux de pignon d’une autre hauteur que les courants', () => {
    const p = { ...ferme, frame: { ...ferme.frame, distinctGableFrame: true, gableColumnProfile: 'HEA 200' } };
    expect(dit(p, 'frame.gableColumnProfile')[0]?.message).toMatch(/même hauteur/);
  });

  it('refuse une platine de pied plus courte que le poteau', () => {
    const columnBase = { ...ferme.connections.columnBase, length: 250 };
    const p = { ...ferme, connections: { ...ferme.connections, columnBase } };
    expect(dit(p, 'connections.columnBase.length')[0]?.message).toMatch(/plus courte que la hauteur du poteau/);
  });
});

describe('platine de pied et poteaux de pignon', () => {
  // ⚠ Un poteau de pignon garde la hauteur des autres, pas leur largeur : sous un HEB 300 qui en
  // borde, la platine réglée pour des IPE 300 s'arrêtait à mi-semelle, sans un mot.
  const avec = (frame: Partial<ProjectParams['frame']>, columnBase: Partial<ProjectParams['connections']['columnBase']>, nBays = 5): ProjectParams => ({
    ...DEFAULT_PROJECT,
    grid: { ...DEFAULT_PROJECT.grid, nBays },
    frame: { ...DEFAULT_PROJECT.frame, columnProfile: 'IPE 300', distinctGableFrame: true, gableColumnProfile: 'HEB 300', ...frame },
    connections: { ...DEFAULT_PROJECT.connections, columnBase: { ...DEFAULT_PROJECT.connections.columnBase, ...columnBase } },
  });

  it('refuse une platine plus étroite que la semelle du plus large des deux', () => {
    const [i] = dit(avec({}, { width: 220 }), 'connections.columnBase.width');
    expect(i?.message).toContain('HEB 300 (300 mm)');
    expect(dit(avec({}, { width: 300 }), 'connections.columnBase.width')).toEqual([]);
    expect(dit(avec({ distinctGableFrame: false }, { width: 220 }), 'connections.columnBase.width')).toEqual([]);
  });

  it('refuse une tige sous la semelle du poteau de pignon', () => {
    // Quatre tiges à 125 mm de l'axe, en long et en travers : dehors sous un IPE 300, dessous sous un HEB 300.
    const serrees = { width: 350, length: 350 };
    expect(dit(avec({ distinctGableFrame: false }, serrees), 'connections.columnBase.length').map((x) => x.message)).toEqual([]);
    expect(dit(avec({}, serrees), 'connections.columnBase.length')[0]?.message).toContain('sous le poteau HEB 300');
  });

  it('ne juge pas un poteau que le bâtiment n’a pas : d’une seule travée, ses portiques sont courants', () => {
    expect(dit(avec({}, { width: 220 }, 1), 'connections.columnBase.width')).toEqual([]);
  });
});

describe('entrait retroussé', () => {
  const retroussee = (heightAtRidge: number): ProjectParams => ({ ...ferme, truss: { ...ferme.truss, straightTie: false, heightAtRidge } });

  it('laisse choisir la hauteur au faîtage tant que l’entrait ne descend pas', () => {
    expect(dit(retroussee(2100), 'truss.heightAtRidge')).toEqual([]);
  });

  it('prévient quand l’entrait descend sous ses appuis, et refuse qu’il touche le sol', () => {
    // Entrait droit : 1 400 mm à l'appui et 1 350 de montée (9 m à 15 %), soit 2 750 mm au faîtage, à 7 350 du sol.
    const [descend] = dit(retroussee(3050), 'truss.heightAtRidge');
    expect(descend?.level).toBe('avertissement');
    expect(descend?.message).toContain('300 mm');
    expect(dit(retroussee(7400), 'truss.heightAtRidge')[0]?.level).toBe('erreur');
  });

  it('ne parle plus de cette hauteur quand l’entrait est droit : la pente la donne', () => {
    expect(dit(ferme, 'truss.heightAtRidge')).toEqual([]);
  });
});

describe('ce qui se signale se lit sur le bâtiment', () => {
  const pannes = (s: Partial<ProjectParams['secondary']['purlins']>): ProjectParams => ({
    ...DEFAULT_PROJECT,
    secondary: { ...DEFAULT_PROJECT.secondary, purlins: { ...DEFAULT_PROJECT.secondary.purlins, ...s } },
  });

  it('juge l’entraxe OBTENU des pannes, réglées en nombre ou par entraxe', () => {
    // Rampant de 10 050 mm. Trois intervalles : 3 350 mm.
    const [large] = dit(pannes({ mode: 'nombre', count: 3 }), 'secondary.purlins.count');
    expect(large?.level).toBe('avertissement');
    expect(large?.message).toContain('3350 mm');
    // Cinq : 2 010 mm. L'entraxe demandé, resté à 3 000, ne sert pas.
    const cinq = validateProject(pannes({ mode: 'nombre', count: 5, spacing: 3000 }));
    expect(cinq.filter((i) => i.path.startsWith('secondary.purlins'))).toEqual([]);
    // Demandé à 2 600 : quatre intervalles de 2 512 mm.
    expect(dit(pannes({ spacing: 2600 }), 'secondary.purlins.spacing')[0]?.message).toContain('2512 mm');
  });

  it('juge le versant où elles sont le plus écartées', () => {
    // Faîtage à 5 m : rampants de 5,4 et 15,1 m, partagés en cinq.
    const p = { ...pannes({ mode: 'nombre', count: 5 }), grid: { ...DEFAULT_PROJECT.grid, asymmetric: true, slope: 40, slopeRight: 13.33 } };
    expect(dit(p, 'secondary.purlins.count')[0]?.message).toContain('3027 mm');
  });

  it('ne reproche pas l’absence de neige quand elle vient du site', () => {
    const sansNeige = { ...DEFAULT_PROJECT, loads: { ...DEFAULT_PROJECT.loads, loads: { ...DEFAULT_PROJECT.loads.loads, neige: 0, exploitation: 0 } } };
    expect(dit(sansNeige, 'loads.loads')).toHaveLength(1);
    expect(dit({ ...sansNeige, site: { ...sansNeige.site, mode: 'eurocode' } }, 'loads.loads')).toEqual([]);
  });
});

describe('nombres hors de sens', () => {
  const avec = (chemin: string, v: unknown): ProjectParams => {
    const p = structuredClone(DEFAULT_PROJECT) as any;
    const cles = chemin.split('.');
    const cle = cles.pop() as string;
    cles.reduce((o, k) => o[k], p)[cle] = v;
    return p as ProjectParams;
  };

  it('dit entre quoi le réglage se tient', () => {
    expect(dit(avec('connections.gusset.thickness', 0), 'connections.gusset.thickness')[0]?.message).toBe(
      'L’épaisseur des goussets se règle entre 3 et 100 mm (saisi : 0).',
    );
    expect(dit(avec('loads.factors.gammaQ', -1.5), 'loads.factors.gammaQ')[0]?.message).toBe('Le coefficient γQ se règle entre 0,5 et 3 (saisi : -1,5).');
  });

  it('compte les pièces en nombres entiers', () => {
    const p = avec('secondary.gablePosts.count', 2.5);
    expect(dit(p, 'secondary.gablePosts.count')[0]?.message).toBe('Le nombre de potelets par pignon est un entier, entre 1 et 100 (saisi : 2,5).');
  });

  it('reconnaît une charge donnée en daN/m²', () => {
    // La neige se dit « 45 » sur un chantier, et 0,45 kN/m² ici.
    expect(dit(avec('loads.loads.neige', 45), 'loads.loads.neige')[0]?.message).toBe(
      'La neige se règle entre 0 et 20 kN/m² (saisi : 45) : pour 45 daN/m², écrire 0,45.',
    );
  });

  it('refuse une tige d’ancrage hors de la série métrique, et nomme ses voisines', () => {
    const tige = (d: number): string[] => dit(avec('connections.columnBase.anchorDiameter', d), 'connections.columnBase.anchorDiameter').map((i) => i.message);
    expect(tige(26)).toEqual(['Pas de tige d’ancrage de 26 mm : prendre M24 ou M27.']);
    expect(tige(0)).toEqual(['Pas de tige d’ancrage de 0 mm : prendre M8.']);
    expect(tige(150)).toEqual(['Pas de tige d’ancrage de 150 mm : prendre M64.']);
    for (const d of [12, 18, 24, 36]) expect(tige(d), `M${d}`).toEqual([]);
  });

  it('refuse un rond ou un boulon qui ne se fabrique pas, et dit lesquels existent', () => {
    // ⚠ Un rond de 13 suspendait la génération : « Profil inconnu dans le catalogue : Rond Ø13 ».
    expect(dit(avec('secondary.purlins.sagBars.diameter', 13), 'secondary.purlins.sagBars.diameter')[0]?.message).toMatch(/Ø13.*12, 14, 16/);
    expect(dit(avec('connections.secondaryBolt.d', 13), 'connections.secondaryBolt.d')[0]?.message).toMatch(/M13.*12, 14, 16/);
    // Une seule faute, un seul message.
    expect(validateProject(avec('connections.ridge.bolt.d', 13)).filter((i) => i.level === 'erreur').map((i) => i.path)).toEqual(['connections.ridge.bolt.d']);
  });

  it('refuse une altitude pour laquelle l’annexe nationale ne donne pas la neige', () => {
    const p = { ...DEFAULT_PROJECT, site: { ...DEFAULT_PROJECT.site, mode: 'eurocode' as const, altitude: 2400 } };
    expect(dit(p, 'site.altitude')[0]?.message).toMatch(/2000 m.*à la main/);
  });

  it('refuse une ferme dont les deux membrures se touchent', () => {
    expect(dit({ ...ferme, truss: { ...ferme.truss, heightAtSupport: 60 } }, 'truss.heightAtSupport')[0]?.message).toMatch(/membrures/);
    const p = { ...ferme, truss: { ...ferme.truss, straightTie: false, heightAtRidge: 60 } };
    expect(dit(p, 'truss.heightAtRidge')[0]?.message).toMatch(/membrures/);
  });
});

describe('atelier', () => {
  const erreurs = (cle: keyof ProjectParams['atelier'], v: number): string[] =>
    dit({ ...DEFAULT_PROJECT, atelier: { ...DEFAULT_PROJECT.atelier, [cle]: v } }, `atelier.${cle}`)
      .filter((i) => i.level === 'erreur')
      .map((i) => i.message);

  it('refuse à son champ une longueur, un trait de scie ou une chute qui n’ont pas de sens', () => {
    // ⚠ Une barre d'un kilomètre et une chute réutilisable de −1 mm passaient, et faussaient tout le débit.
    const absurdes: readonly (readonly [keyof ProjectParams['atelier'], number])[] = [
      ['barreLaminee', 1_000_000], ['barreLaminee', -1], ['barreTube', 100_000], ['barreTube', 0],
      ['traitDeScie', 300], ['traitDeScie', -1], ['tombee', 5000], ['tombee', -5],
      ['chuteReutilisable', 100_000], ['chuteReutilisable', -1],
      ['toleLongueur', 90_000], ['toleLargeur', 20_000], ['toleLargeur', 0], ['jeuDecoupe', 900], ['jeuDecoupe', -1],
    ];
    for (const [cle, v] of absurdes) expect(erreurs(cle, v), `${cle} = ${v}`).toHaveLength(1);
    expect(erreurs('traitDeScie', 300)[0]).toBe('Le trait de scie se règle entre 0 et 20 mm (saisi : 300).');
  });

  it('laisse les barres de 6 à 24 m, les tôles du commerce et une scie sans trait', () => {
    for (const [cle, v] of [['barreLaminee', 6000], ['barreLaminee', 24_000], ['traitDeScie', 0], ['tombee', 0], ['chuteReutilisable', 0], ['toleLongueur', 12_000], ['toleLargeur', 2500], ['jeuDecoupe', 0]] as const) {
      expect(erreurs(cle, v), `${cle} = ${v}`).toEqual([]);
    }
  });
});
