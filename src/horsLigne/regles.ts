/**
 * TRAVAILLER SANS RÉSEAU — les règles, sans une ligne de navigateur.
 *
 * À l'atelier, sur un chantier, dans un bungalow : le réseau manque là où l'on a
 * besoin des plans. L'application se garde donc en entier sur le poste à la
 * première visite, et s'ouvre ensuite de là, réseau ou pas.
 *
 * ⚠ Ne rien importer ici ni d'ici depuis la page : `serviceWorker.ts` doit tenir
 * dans un seul fichier, et un module commun aux deux en ferait deux.
 */

/**
 * Le nom sous lequel une version est gardée. La portée en fait partie : deux
 * SteelPlan posés dans deux dossiers d'un même site n'ont pas à se vider l'un
 * l'autre.
 */
export function nomDuCache(portee: string, version: string): string {
  return `steelplan ${new URL(portee).pathname} ${version}`;
}

/**
 * Les versions à oublier quand `ici` prend la place.
 *
 * ⚠ La précédente RESTE. Une page ouverte avant la mise à jour tourne encore sur
 * elle et charge ses onglets à la demande : son fichier effacé, « Plans » ou
 * « Fabriquer » ne s'ouvrait plus, et le travail en cours avec.
 *
 * @param noms tous les caches du site, du plus ancien au plus récent.
 */
export function aOublier(noms: readonly string[], portee: string, ici: string): string[] {
  const miens = noms.filter((n) => n.startsWith(nomDuCache(portee, '')) && n !== ici);
  return miens.slice(0, -1);
}

/** Un fichier dont le nom porte l'empreinte du contenu : le même nom, c'est le même fichier. */
export function immuable(fichier: string): boolean {
  return /^assets\/.+-[\w-]{8}\.\w+$/.test(fichier);
}

export interface Demande {
  readonly methode: string;
  readonly url: string;
  /** L'ouverture d'une page, et non le chargement d'un fichier par elle. */
  readonly navigation: boolean;
}

/**
 * Le fichier gardé qui répond à une demande, ou `null` pour la laisser au réseau.
 *
 * Seule la page elle-même répond à une navigation : une adresse inconnue du même
 * dossier est une autre page du site, pas SteelPlan.
 */
export function fichierDemande(d: Demande, portee: string, fichiers: ReadonlySet<string>): string | null {
  if (d.methode !== 'GET') return null;
  const [url, base] = [new URL(d.url), new URL(portee)];
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null;
  const chemin = decodeURIComponent(url.pathname.slice(base.pathname.length));
  if (d.navigation) return chemin === '' || chemin === 'index.html' ? 'index.html' : null;
  // Un fichier à empreinte inconnu ici appartient à la version d'avant, gardée elle aussi.
  return fichiers.has(chemin) || immuable(chemin) ? chemin : null;
}
