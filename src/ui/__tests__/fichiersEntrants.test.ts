import { afterEach, describe, expect, it } from 'vitest';
import { serializeProject } from '../../core/io/serialize';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import { fichierCourant, oublierFichierCourant, ouvrirDepuis } from '../fichier';
import { sourceDeposee } from '../fichiersEntrants';

const texte = serializeProject({ ...DEFAULT_PROJECT, meta: { ...DEFAULT_PROJECT.meta, nom: 'Hangar Morel' } });
const fichier = (nom: string, contenu = texte): File => new File([contenu], nom);

/** Un dépôt, avec ou sans l'accès direct aux fichiers que donne Chrome. */
function depot(f: File, poignee?: unknown): DataTransfer {
  const item = { kind: 'file', getAsFile: () => f, ...(poignee ? { getAsFileSystemHandle: async () => poignee } : {}) };
  return { files: [f], items: [item] } as unknown as DataTransfer;
}

const poigneeDe = (f: File) => ({ kind: 'file', name: f.name, getFile: async () => f, createWritable: () => Promise.reject(new Error('non testé')) });

afterEach(oublierFichierCourant);

describe('un projet déposé sur la fenêtre', () => {
  it('s’ouvre avec son fichier : « Enregistrer » y récrit', async () => {
    const f = fichier('morel.steelplan');
    const p = await ouvrirDepuis((await sourceDeposee(depot(f, poigneeDe(f))))!);
    expect(p.meta.nom).toBe('Hangar Morel');
    expect(fichierCourant()).toBe('morel.steelplan');
  });

  it('s’ouvre aussi dans un navigateur qui ne donne que le contenu ; « Enregistrer » redemandera où', async () => {
    const p = await ouvrirDepuis((await sourceDeposee(depot(fichier('morel.steelplan'))))!);
    expect(p.meta.nom).toBe('Hangar Morel');
    expect(fichierCourant()).toBeNull();
  });

  it('accepte l’ancienne extension .json, quelle que soit la casse', async () => {
    expect(await sourceDeposee(depot(fichier('morel.JSON')))).not.toBeNull();
  });

  it('un autre document n’est pas un projet', async () => {
    expect(await sourceDeposee(depot(fichier('devis.pdf')))).toBeNull();
  });

  it('un fichier abîmé ne remplace pas le fichier courant', async () => {
    const bon = fichier('morel.steelplan');
    await ouvrirDepuis(poigneeDe(bon));
    await expect(ouvrirDepuis(poigneeDe(fichier('abime.steelplan', '{')))).rejects.toThrow();
    expect(fichierCourant()).toBe('morel.steelplan');
  });
});
