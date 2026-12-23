import { describe, expect, it } from 'vitest';
import { reperesParRaison } from '../fichiersMachine';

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

  it('n’écrit rien quand il n’y a rien à dire', () => {
    expect(reperesParRaison([])).toBe('');
  });
});
