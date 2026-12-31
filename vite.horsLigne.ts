import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/**
 * Chaque bibliothèque dans son fichier, sans rien de SteelPlan dedans : elles
 * changent rarement, et une mise à jour ne retélécharge alors que notre code.
 *
 * ⚠ Les deux petits modules que Vite ajoute vont avec React. Laissés dans le
 * code de l'application, ils y rattachaient three et jsPDF : 1,9 Mo à reprendre
 * pour un mot changé.
 */
const BIBLIOTHEQUES: readonly (readonly [string, RegExp])[] = [
  ['react', /node_modules\/(react|react-dom|scheduler|zustand|immer)\/|vite\/preload-helper|commonjsHelpers/],
  ['three', /node_modules\/three\//],
  ['jspdf', /node_modules\/(jspdf|pako|fflate|iobuffer|fast-png|@babel\/runtime)\//],
];

/**
 * CONSTRUCTION DE `sw.js`.
 *
 * Le service worker est un point d'entrée de plus. Une fois tout le reste écrit,
 * il reçoit la liste des fichiers à garder et l'empreinte de leur contenu.
 */
export function horsLigne(): Plugin {
  let publics = '';
  return {
    name: 'steelplan-hors-ligne',
    apply: 'build',
    enforce: 'post',
    config: () => ({
      build: { rollupOptions: { output: { manualChunks: (id) => BIBLIOTHEQUES.find(([, r]) => r.test(id))?.[0] } } },
    }),
    configResolved(config) {
      publics = config.publicDir;
    },
    buildStart() {
      const source = fileURLToPath(new URL('./src/horsLigne/serviceWorker.ts', import.meta.url));
      this.emitFile({ type: 'chunk', id: source, fileName: 'sw.js' });
    },
    generateBundle: {
      // Après Vite, qui complète encore les chargements à la demande à cette étape.
      order: 'post',
      handler(_options, bundle) {
        const sw = bundle['sw.js'];
        if (!sw || sw.type !== 'chunk') return this.error('sw.js n’a pas été construit.');
        if (sw.imports.length > 0) this.error(`sw.js doit tenir en un fichier ; il importe ${sw.imports.join(', ')}.`);

        const contenus = new Map<string, string | Uint8Array>();
        for (const [nom, f] of Object.entries(bundle)) {
          if (nom !== 'sw.js' && !nom.endsWith('.map')) contenus.set(nom, f.type === 'chunk' ? f.code : f.source);
        }
        for (const nom of fichiersSous(publics)) contenus.set(nom, readFileSync(join(publics, nom)));
        if (!contenus.has('index.html')) this.error('index.html manque à la liste des fichiers gardés hors ligne.');

        const noms = [...contenus.keys()].sort();
        const empreinte = createHash('sha256');
        for (const n of noms) empreinte.update(n).update('\0').update(contenus.get(n)!).update('\0');
        sw.code = sw.code
          .replace('__VERSION__', () => JSON.stringify(empreinte.digest('hex').slice(0, 12)))
          .replace('__FICHIERS__', () => JSON.stringify(noms));
      },
    },
  };
}

function fichiersSous(dossier: string): string[] {
  return readdirSync(dossier, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(dossier, join(f.parentPath ?? f.path, f.name)).split(sep).join('/'));
}
