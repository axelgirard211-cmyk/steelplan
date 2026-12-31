import { useEffect, useRef, useState } from 'react';
import { LANGUES, useLangue, useT, type Langue } from '../i18n';
import { installer, useHorsLigne } from './horsLigne';
import { IconeCoche, IconeMenu } from './icones';

export type Theme = 'clair' | 'sombre' | 'auto';

interface Props {
  readonly theme: Theme;
  readonly onTheme: (t: Theme) => void;
  readonly onNouveau: () => void;
  readonly onCatalogue: () => void;
  readonly onAide: () => void;
}

/**
 * LE MENU ☰ — les commandes qu'on n'emploie pas à chaque minute.
 *
 * Nouveau, Ouvrir, le thème, la langue, le catalogue et l'aide occupaient
 * l'en-tête au même rang qu'Enregistrer et Annuler : neuf commandes de même
 * poids, où l'œil ne trouvait plus les deux qui servent sans cesse. Elles
 * restent à un clic, et leurs raccourcis clavier ne changent pas.
 *
 * Ouvrir et Enregistrer sous passent par les évènements que `BarreDeFichier`
 * écoute déjà pour les raccourcis : une seule implémentation de chaque action.
 */
export function MenuPrincipal({ theme, onTheme, onNouveau, onCatalogue, onAide }: Props): JSX.Element {
  const t = useT();
  const langue = useLangue((s) => s.langue);
  const choisirLangue = useLangue((s) => s.choisir);
  const { etat, installable } = useHorsLigne();
  const [ouvert, setOuvert] = useState(false);
  const racine = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);

  // Un clic ailleurs ou Échap referme ; Échap rend le focus au bouton.
  useEffect(() => {
    if (!ouvert) return undefined;
    const clic = (e: MouseEvent): void => {
      if (racine.current && !racine.current.contains(e.target as Node)) setOuvert(false);
    };
    const touche = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOuvert(false);
        bouton.current?.focus();
      }
    };
    document.addEventListener('mousedown', clic);
    document.addEventListener('keydown', touche, true);
    return () => {
      document.removeEventListener('mousedown', clic);
      document.removeEventListener('keydown', touche, true);
    };
  }, [ouvert]);

  const puis = (action: () => void) => (): void => {
    setOuvert(false);
    action();
  };
  const evenement = (nom: string) => puis(() => window.dispatchEvent(new Event(`steelplan:${nom}`)));

  return (
    <div className="menu-principal" ref={racine}>
      <button
        ref={bouton}
        type="button"
        className="plat icone-seule"
        aria-haspopup="true"
        aria-expanded={ouvert}
        aria-label={t('menu.libelle')}
        title={t('menu.libelle')}
        onClick={() => setOuvert((v) => !v)}
      >
        <IconeMenu />
      </button>
      {ouvert && (
        <div className="menu-panneau">
          <button type="button" className="menu-item" onClick={puis(onNouveau)}>
            {t('menu.nouveau')} <kbd>Ctrl N</kbd>
          </button>
          <button type="button" className="menu-item" onClick={evenement('ouvrir')}>
            {t('menu.ouvrir')} <kbd>Ctrl O</kbd>
          </button>
          <button type="button" className="menu-item" onClick={evenement('enregistrer-sous')}>
            {t('menu.enregistrerSous')} <kbd>Ctrl ⇧ S</kbd>
          </button>
          <hr />
          <button type="button" className="menu-item" onClick={puis(onCatalogue)}>
            {t('menu.catalogue')} <kbd>7</kbd>
          </button>
          <button type="button" className="menu-item" onClick={puis(onAide)}>
            {t('menu.raccourcis')} <kbd>?</kbd>
          </button>
          {installable && (
            <button type="button" className="menu-item" onClick={puis(installer)}>
              {t('menu.installer')}
            </button>
          )}
          <hr />
          <div className="menu-reglage">
            <span>{t('entete.theme')}</span>
            <div className="segmente" role="group" aria-label={t('entete.theme')}>
              {(['auto', 'clair', 'sombre'] as const).map((v) => (
                <button key={v} type="button" aria-pressed={theme === v} onClick={() => onTheme(v)}>
                  {t(v === 'auto' ? 'entete.theme.autoCourt' : `entete.theme.${v}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="menu-reglage">
            <span>{t('langue.libelle')}</span>
            {/* Chaque langue est nommée dans sa propre langue : on la reconnaît
                même sans lire celle de l'interface. */}
            <div className="segmente" role="group" aria-label={t('langue.libelle')}>
              {LANGUES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  lang={l.code}
                  aria-pressed={langue === l.code}
                  onClick={() => choisirLangue(l.code as Langue)}
                >
                  {l.nom}
                </button>
              ))}
            </div>
          </div>
          {etat !== 'indisponible' && (
            <p className={`menu-etat ${etat}`} title={etat === 'echec' ? t('horsLigne.echec.titre') : undefined}>
              {etat === 'pret' && <IconeCoche />}
              {t(`horsLigne.${etat}`)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
