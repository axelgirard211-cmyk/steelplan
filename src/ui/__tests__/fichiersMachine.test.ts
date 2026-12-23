import { describe, expect, it } from 'vitest';
import { buildProject } from '../../core/build/buildProject';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import { lotDstvDuModele, reperesParRaison } from '../fichiersMachine';

describe('repères que la machine ne finit pas', () => {
  it('dit une raison une seule fois, avec tous ses repères', () => {
    expect(
      reperesParRaison([
        { mark: 'LN1', raison: 'tige à fileter' },
        { mark: 'CV1', raison: 'fente à scier' },
        { mark: 'LN2', raison: 'tige à fileter' },
      ]),
    ).toBe('LN1, LN2 (tige à fileter) ; CV1 (fente à scier)');
  });

  it('nomme les jarrets : la machine n’en reçoit aucun fichier, ils se tracent d’après leur plan', () => {
    // ⚠ Douze jarrets manquaient au lot sans que rien ne le dise.
    const lot = lotDstvDuModele(buildProject(DEFAULT_PROJECT), DEFAULT_PROJECT.meta);
    expect(lot.fichiers.some((f) => f.nom.startsWith('JA'))).toBe(false);
    expect(lot.ecartes.filter((e) => e.mark === 'JA1')).toEqual([{ mark: 'JA1', raison: 'jarret, à tracer et à découper dans son profil' }]);
  });

  it('n’écrit rien quand il n’y a rien à dire', () => {
    expect(reperesParRaison([])).toBe('');
  });
});
