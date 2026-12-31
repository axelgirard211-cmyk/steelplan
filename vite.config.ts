import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { horsLigne } from './vite.horsLigne';
import { unFichier } from './vite.unFichier';

const chemin = (relatif: string): string => fileURLToPath(new URL(relatif, import.meta.url));

/**
 * Deux constructions : `npm run build`, un site qui se garde sur le poste ; et
 * `npm run build:fichier`, une seule page à ouvrir d'un double-clic.
 */
export default defineConfig(({ mode }) => ({
  // Adresses relatives : `dist/` se pose tel quel à la racine d'un site ou dans un de ses dossiers.
  base: './',
  plugins: [react(), mode === 'fichier' ? unFichier() : horsLigne()],
  resolve: {
    alias: {
      '@core': chemin('./src/core'),
      '@ui': chemin('./src/ui'),
      '@state': chemin('./src/state'),
      // Voir src/export/absent.ts.
      canvg: chemin('./src/export/absent.ts'),
      dompurify: chemin('./src/export/absent.ts'),
      html2canvas: chemin('./src/export/absent.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
