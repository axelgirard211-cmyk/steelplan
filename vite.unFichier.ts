import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/**
 * SteelPlan EN UN SEUL FICHIER : `dist-fichier/SteelPlan.html`.
 *
 * Il s'envoie par courriel ou se pose sur une clé, et s'ouvre d'un double-clic,
 * sans serveur, sans installation et sans réseau.
 *
 * ⚠ Une page ouverte depuis le disque n'a le droit de charger aucun module à
 * côté d'elle : tout doit être DEDANS, le code des calculs de fond compris.
 */
export function unFichier(): Plugin[] {
  return [
    {
      name: 'steelplan-fil-dans-la-page',
      apply: 'build',
      enforce: 'pre',
      transform(code, id) {
        if (!id.includes('/src/')) return null;
        const fil = /new Worker\(new URL\('([^']+)', import\.meta\.url\), \{ type: 'module' \}\)/;
        const chemin = fil.exec(code)?.[1];
        return chemin ? `import Fil from '${chemin}?worker&inline';\n${code.replace(fil, 'new Fil()')}` : null;
      },
    },
    {
      name: 'steelplan-un-fichier',
      apply: 'build',
      enforce: 'post',
      config: () => ({
        build: {
          outDir: 'dist-fichier',
          copyPublicDir: false,
          cssCodeSplit: false,
          chunkSizeWarningLimit: 10_000,
          rollupOptions: { output: { inlineDynamicImports: true } },
        },
      }),
      generateBundle: {
        // ⚠ Après Vite, qui complète encore les chargements à la demande à cette étape.
        order: 'post',
        handler(_options, bundle) {
          const page = bundle['index.html'];
          if (page?.type !== 'asset') return this.error('index.html manque.');
          let html = String(page.source);
          /** ⚠ Remplacé par une fonction : `$&` dans un texte minifié serait sinon interprété. */
          const poser = (motif: RegExp, par: string): void => {
            if (!motif.test(html)) this.error(`Rien à remplacer pour ${motif}.`);
            html = html.replace(motif, () => par);
          };
          for (const [nom, f] of Object.entries(bundle)) {
            if (f === page) continue;
            if (f.type === 'chunk') {
              poser(/<script type="module"[^>]*><\/script>/, '');
              // Dans une page, `</script` et `<!--` coupent le code même au milieu d'un texte.
              const code = f.code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
              poser(/<\/body>/, `<script type="module">${code}</script>\n  </body>`);
            } else if (nom.endsWith('.css')) {
              poser(/<link rel="stylesheet"[^>]*>/, `<style>${String(f.source)}</style>`);
            } else {
              this.error(`${nom} ne tient pas dans la page.`);
            }
            delete bundle[nom];
          }
          const icone = readFileSync(new URL('./public/icones/steelplan.svg', import.meta.url), 'utf8');
          poser(/<link rel="icon"[^>]*>/, `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icone)}" />`);
          // Installer et copier sur le poste n'ont pas de sens : le fichier EST la copie.
          poser(/<link rel="apple-touch-icon"[^>]*>\s*/, '');
          poser(/<link rel="manifest"[^>]*>\s*/, '');
          page.source = html;
          page.fileName = 'SteelPlan.html';
        },
      },
    },
  ];
}
