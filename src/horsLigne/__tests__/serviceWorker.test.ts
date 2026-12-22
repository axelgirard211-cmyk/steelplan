import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nomDuCache } from '../regles';

/**
 * Le service worker, dans un navigateur réduit à ce qu'il en emploie : des
 * caches en mémoire et un « réseau » dont on choisit les réponses.
 */
const PORTEE = 'https://exemple.fr/';
const FICHIERS = ['index.html', 'assets/index-AAAAAAAA.js', 'assets/scene-BBBBBBBB.js'];

type Cache = Map<string, Response>;
let caches_: Map<string, Cache>;
let reseau: Map<string, () => Response>;
let demandes: string[];
let ecouteurs: Map<string, (e: unknown) => void>;
let mainPrise: number;

function reponse(texte: string, type = 'text/javascript'): () => Response {
  return () => new Response(texte, { headers: { 'content-type': type } });
}

beforeEach(async () => {
  caches_ = new Map();
  demandes = [];
  ecouteurs = new Map();
  mainPrise = 0;
  reseau = new Map([
    [`${PORTEE}index.html`, reponse('page', 'text/html')],
    [`${PORTEE}assets/index-AAAAAAAA.js`, reponse('entrée')],
    [`${PORTEE}assets/scene-BBBBBBBB.js`, reponse('scène')],
  ]);
  vi.stubGlobal('__VERSION__', 'v2');
  vi.stubGlobal('__FICHIERS__', FICHIERS);
  vi.stubGlobal('caches', {
    open: async (nom: string) => {
      const c = caches_.get(nom) ?? new Map<string, Response>();
      caches_.set(nom, c);
      return {
        put: async (url: string, r: Response) => void c.set(url, r),
        match: async (url: string) => c.get(url)?.clone(),
      };
    },
    keys: async () => [...caches_.keys()],
    delete: async (nom: string) => caches_.delete(nom),
    match: async (url: string) => [...caches_.values()].find((c) => c.has(url))?.get(url)?.clone(),
  });
  vi.stubGlobal('fetch', async (r: string | Request) => {
    const url = typeof r === 'string' ? r : r.url;
    demandes.push(url);
    const rendre = reseau.get(url);
    if (!rendre) throw new TypeError('Failed to fetch');
    return rendre();
  });
  vi.stubGlobal('self', {
    registration: { scope: PORTEE },
    clients: { claim: async () => undefined },
    skipWaiting: async () => void mainPrise++,
    addEventListener: (type: string, f: (e: unknown) => void) => void ecouteurs.set(type, f),
  });
  vi.resetModules();
  await import('../serviceWorker');
});

afterEach(() => vi.unstubAllGlobals());

/** Déclenche `install` ou `activate`, et attend ce que le navigateur attendrait. */
async function cycle(type: 'install' | 'activate'): Promise<void> {
  let attendu: Promise<unknown> = Promise.resolve();
  ecouteurs.get(type)!({ waitUntil: (p: Promise<unknown>) => void (attendu = p) });
  await attendu;
}

/** La réponse du service worker, ou `null` s'il laisse faire le réseau. */
async function demander(chemin: string, mode = 'cors'): Promise<string | null> {
  let rendu: Promise<Response> | null = null;
  const request = { method: 'GET', url: PORTEE + chemin, mode };
  ecouteurs.get('fetch')!({ request, respondWith: (r: Promise<Response>) => void (rendu = r) });
  return rendu ? (await (rendu as Promise<Response>)).text() : null;
}

const garde = (version: string, contenu: Record<string, string>): void => {
  const c: Cache = new Map();
  for (const [f, texte] of Object.entries(contenu)) c.set(PORTEE + f, new Response(texte));
  caches_.set(nomDuCache(PORTEE, version), c);
};

describe('service worker', () => {
  it('une fois installé, tout s’ouvre sans réseau', async () => {
    await cycle('install');
    reseau.clear();
    expect(await demander('', 'navigate')).toBe('page');
    expect(await demander('assets/index-AAAAAAAA.js')).toBe('entrée');
    expect(await demander('assets/scene-BBBBBBBB.js')).toBe('scène');
  });

  it('un fichier qui manque fait échouer l’installation : à moitié gardée, l’application lâcherait sans réseau', async () => {
    reseau.set(`${PORTEE}assets/scene-BBBBBBBB.js`, () => new Response('', { status: 404 }));
    await expect(cycle('install')).rejects.toThrow(/scene-BBBBBBBB.* 404/);
  });

  it('refuse la page d’accueil servie à la place d’un module absent', async () => {
    reseau.set(`${PORTEE}assets/scene-BBBBBBBB.js`, reponse('<!doctype html>', 'text/html'));
    await expect(cycle('install')).rejects.toThrow(/scene-BBBBBBBB/);
  });

  it('garde la page même chez un hébergeur qui redirige index.html', async () => {
    reseau.set(`${PORTEE}index.html`, () =>
      Object.defineProperty(reponse('page', 'text/html')(), 'redirected', { value: true }),
    );
    await cycle('install');
    const page = caches_.get(nomDuCache(PORTEE, 'v2'))!.get(`${PORTEE}index.html`)!;
    expect(page.redirected).toBe(false);
    expect(await page.text()).toBe('page');
  });

  it('ne retélécharge pas un module inchangé, mais toujours la page', async () => {
    garde('v1', { 'index.html': 'ancienne page', 'assets/scene-BBBBBBBB.js': 'scène' });
    await cycle('install');
    expect(demandes).toContain(`${PORTEE}index.html`);
    expect(demandes).not.toContain(`${PORTEE}assets/scene-BBBBBBBB.js`);
    expect(await demander('', 'navigate')).toBe('page');
  });

  it('sert encore les modules de la version d’avant à la page restée ouverte', async () => {
    garde('v1', { 'assets/PlansPanel-CCCCCCCC.js': 'plans d’avant' });
    await cycle('install');
    await cycle('activate');
    expect(await demander('assets/PlansPanel-CCCCCCCC.js')).toBe('plans d’avant');
  });

  it('oublie les versions plus anciennes', async () => {
    garde('v0', {});
    garde('v1', {});
    await cycle('install');
    await cycle('activate');
    expect([...caches_.keys()]).toEqual([nomDuCache(PORTEE, 'v1'), nomDuCache(PORTEE, 'v2')]);
  });

  it('laisse au réseau ce qui n’est pas à lui', async () => {
    await cycle('install');
    expect(await demander('api/prix')).toBeNull();
  });

  it('ne prend la main que si la page le demande', async () => {
    await cycle('install');
    expect(mainPrise).toBe(0);
    ecouteurs.get('message')!({ data: { type: 'prendre-la-main' } });
    expect(mainPrise).toBe(1);
  });
});
