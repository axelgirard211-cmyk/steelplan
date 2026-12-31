import { aOublier, fichierDemande, immuable, nomDuCache } from './regles';

/**
 * SERVICE WORKER — garde l'application sur le poste et la sert de là.
 *
 * Construit à part sous le nom `sw.js` (voir `vite.horsLigne.ts`), qui remplace
 * les deux constantes ci-dessous par la liste des fichiers de la version et son
 * empreinte : le moindre changement de l'application change donc ce fichier, et
 * c'est à cela que le navigateur voit qu'une nouvelle version est là.
 */
declare const __VERSION__: string;
declare const __FICHIERS__: readonly string[];

/** Ce que la page peut lui demander. */
export type MessageAuServiceWorker = { readonly type: 'prendre-la-main' };

/*
 * Le strict nécessaire des types d'un service worker : la bibliothèque `webworker`
 * de TypeScript redéfinit la moitié de celle du navigateur, et les deux ne se
 * chargent pas ensemble.
 */
interface Evenement {
  waitUntil(p: Promise<unknown>): void;
}
interface EvenementDeRequete extends Evenement {
  readonly request: Request;
  respondWith(r: Promise<Response>): void;
}
interface Portee {
  readonly registration: { readonly scope: string };
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', f: (e: Evenement) => void): void;
  addEventListener(type: 'fetch', f: (e: EvenementDeRequete) => void): void;
  addEventListener(type: 'message', f: (e: { readonly data: MessageAuServiceWorker }) => void): void;
}

const sw = self as unknown as Portee;
const PORTEE = sw.registration.scope;
const ICI = nomDuCache(PORTEE, __VERSION__);
const FICHIERS: ReadonlySet<string> = new Set(__FICHIERS__);
/** Un hébergeur qui varie ses réponses selon l'en-tête ne change pas le fichier. */
const QUEL_QUE_SOIT_L_EN_TETE = { ignoreVary: true };

const adresse = (fichier: string): string => new URL(fichier, PORTEE).href;

async function garder(): Promise<void> {
  const cache = await caches.open(ICI);
  // Tout, ou rien : à moitié gardée, l'application lâcherait au premier onglet ouvert sans réseau.
  await Promise.all(
    [...FICHIERS].map(async (f) => {
      const connu = immuable(f) ? await caches.match(adresse(f), QUEL_QUE_SOIT_L_EN_TETE) : undefined;
      await cache.put(adresse(f), connu ?? (await telecharger(f)));
    }),
  );
}

async function telecharger(fichier: string): Promise<Response> {
  // ⚠ Hors empreinte, `reload` : le cache ordinaire du navigateur pouvait rendre
  // la page d'avant, qui appelle des fichiers que la nouvelle version n'a plus.
  const r = await fetch(adresse(fichier), { cache: immuable(fichier) ? 'default' : 'reload' });
  if (!r.ok) throw new Error(`${fichier} : ${r.status}`);
  // ⚠ Bien des hébergeurs rendent la page d'accueil, sans erreur, à la place d'un
  // fichier absent : gardée sous le nom d'un module, elle casserait l'application.
  if (!fichier.endsWith('.html') && /text\/html/i.test(r.headers.get('content-type') ?? '')) {
    throw new Error(`${fichier} : une page à la place du fichier`);
  }
  // ⚠ Certains hébergeurs redirigent `index.html` vers le dossier. Une réponse
  // marquée « redirigée » est refusée à l'ouverture d'une page : on la recopie.
  return r.redirected ? new Response(await r.blob(), { status: r.status, headers: r.headers }) : r;
}

async function servir(requete: Request, fichier: string): Promise<Response> {
  const url = adresse(fichier);
  const cache = await caches.open(ICI);
  return (
    (await cache.match(url, QUEL_QUE_SOIT_L_EN_TETE)) ??
    // Une page restée ouverte sur la version d'avant demande un de ses fichiers.
    (await caches.match(url, QUEL_QUE_SOIT_L_EN_TETE)) ??
    fetch(requete)
  );
}

sw.addEventListener('install', (e) => e.waitUntil(garder()));

sw.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((noms) => Promise.all(aOublier(noms, PORTEE, ICI).map((n) => caches.delete(n))))
      .then(() => sw.clients.claim()),
  ),
);

/*
 * ⚠ Une nouvelle version ATTEND qu'on la demande. Prendre la main d'elle-même
 * changerait l'application sous les doigts de celui qui dessine.
 */
sw.addEventListener('message', (e) => {
  if (e.data.type === 'prendre-la-main') void sw.skipWaiting();
});

sw.addEventListener('fetch', (e) => {
  const { method, url, mode } = e.request;
  const fichier = fichierDemande({ methode: method, url, navigation: mode === 'navigate' }, PORTEE, FICHIERS);
  if (fichier !== null) e.respondWith(servir(e.request, fichier));
});
