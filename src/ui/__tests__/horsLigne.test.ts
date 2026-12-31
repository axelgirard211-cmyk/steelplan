import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Le service worker vu de la page : un état qui avance, et ce qu'on lui a dit. */
class Travailleur extends EventTarget {
  readonly messages: unknown[] = [];
  constructor(public state: string) {
    super();
  }
  avancer(etat: string): void {
    this.state = etat;
    this.dispatchEvent(new Event('statechange'));
  }
  postMessage(m: unknown): void {
    this.messages.push(m);
  }
}

class Enregistrement extends EventTarget {
  installing: Travailleur | null = null;
  waiting: Travailleur | null = null;
  active: Travailleur | null = null;
  verifications = 0;
  update(): Promise<void> {
    this.verifications++;
    return Promise.resolve();
  }
  /** Le navigateur a trouvé un `sw.js` différent. */
  trouver(): Travailleur {
    this.installing = new Travailleur('installing');
    this.dispatchEvent(new Event('updatefound'));
    return this.installing;
  }
  /** Téléchargé en entier : il attend, ou prend la place s'il n'y a personne. */
  installe(t: Travailleur): void {
    this.installing = null;
    this.waiting = t;
    t.avancer('installed');
  }
  activer(t: Travailleur): void {
    this.waiting = null;
    this.active = t;
    t.avancer('activated');
  }
}

class Conteneur extends EventTarget {
  refus = false;
  constructor(readonly enregistrement: Enregistrement) {
    super();
  }
  register(): Promise<Enregistrement> {
    return this.refus ? Promise.reject(new Error('refusé')) : Promise.resolve(this.enregistrement);
  }
}

let module: typeof import('../horsLigne');
let r: Enregistrement;
let c: Conteneur;

const brancher = (): Promise<void> => module.brancher(c as unknown as ServiceWorkerContainer);
const etat = () => module.useHorsLigne.getState();

beforeEach(async () => {
  vi.resetModules();
  module = await import('../horsLigne');
  r = new Enregistrement();
  c = new Conteneur(r);
});

describe('à la première visite', () => {
  it('l’application se prépare, puis se dit utilisable sans réseau', async () => {
    r.installing = new Travailleur('installing');
    await brancher();
    expect(etat().etat).toBe('preparation');
    const t = r.installing;
    r.installe(t);
    expect(etat().etat).toBe('pret');
    // Rien d'ancien à remplacer : la première version n'est pas une « nouvelle ».
    expect(etat().nouvelleVersion).toBe(false);
  });

  it('un téléchargement interrompu se dit, plutôt que de promettre le hors ligne', async () => {
    r.installing = new Travailleur('installing');
    await brancher();
    r.installing.avancer('redundant');
    expect(etat().etat).toBe('echec');
  });

  it('un navigateur qui refuse se dit aussi', async () => {
    c.refus = true;
    await brancher();
    expect(etat().etat).toBe('echec');
  });
});

describe('aux visites suivantes', () => {
  beforeEach(() => {
    r.active = new Travailleur('activated');
  });

  it('prête d’emblée, sans rien annoncer', async () => {
    await brancher();
    expect(etat()).toMatchObject({ etat: 'pret', nouvelleVersion: false });
  });

  it('annonce une version arrivée pendant le travail, une fois téléchargée en entier', async () => {
    await brancher();
    const t = r.trouver();
    expect(etat().nouvelleVersion).toBe(false);
    r.installe(t);
    expect(etat().nouvelleVersion).toBe(true);
  });

  it('annonce celle qui attendait déjà à l’ouverture', async () => {
    r.waiting = new Travailleur('installed');
    await brancher();
    expect(etat().nouvelleVersion).toBe(true);
  });

  it('une mise à jour ratée ne retire pas l’usage sans réseau', async () => {
    await brancher();
    r.trouver().avancer('redundant');
    expect(etat()).toMatchObject({ etat: 'pret', nouvelleVersion: false });
  });
});

describe('la mise à jour', () => {
  const recharger = vi.fn();
  beforeEach(() => {
    r.active = new Travailleur('activated');
    recharger.mockClear();
    vi.stubGlobal('window', { location: { reload: recharger } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ne recharge la page qu’une fois la nouvelle version en place', async () => {
    const t = new Travailleur('installed');
    r.waiting = t;
    await brancher();
    module.mettreAJour();
    expect(t.messages).toEqual([{ type: 'prendre-la-main' }]);
    expect(recharger).not.toHaveBeenCalled();
    c.dispatchEvent(new Event('controllerchange'));
    expect(recharger).toHaveBeenCalledTimes(1);
  });

  it('demandée dans une autre fenêtre, elle ne recharge pas celle-ci', async () => {
    r.waiting = new Travailleur('installed');
    await brancher();
    c.dispatchEvent(new Event('controllerchange'));
    expect(recharger).not.toHaveBeenCalled();
    expect(etat().nouvelleVersion).toBe(true);
  });

  it('déjà prise ailleurs, elle n’attend plus rien pour recharger', async () => {
    r.waiting = new Travailleur('installed');
    await brancher();
    r.activer(r.waiting);
    module.mettreAJour();
    expect(recharger).toHaveBeenCalledTimes(1);
  });

  it('se cherche au retour sur la fenêtre, une fois l’heure au plus', async () => {
    await brancher();
    const debut = Date.now();
    module.reverifier(debut + 10 * 60_000);
    expect(r.verifications).toBe(0);
    module.reverifier(debut + 61 * 60_000);
    module.reverifier(debut + 62 * 60_000);
    expect(r.verifications).toBe(1);
  });
});

describe('l’installation sur l’ordinateur', () => {
  it('se propose quand le navigateur la permet, et une seule fois par invitation', () => {
    const fenetre = new EventTarget();
    module.ecouterInstallation(fenetre as unknown as Window);
    expect(etat().installable).toBe(false);
    const prompt = vi.fn(async () => undefined);
    const invitation = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
    fenetre.dispatchEvent(invitation);
    // Sans quoi le navigateur poserait sa propre barre par-dessus l'écran.
    expect(invitation.defaultPrevented).toBe(true);
    expect(etat().installable).toBe(true);
    module.installer();
    module.installer();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(etat().installable).toBe(false);
  });
});
