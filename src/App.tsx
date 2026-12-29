import { lazy, Suspense, useEffect, useState } from 'react';
import { CataloguePanel } from './ui/panels/CataloguePanel';
import { ProjetPanel } from './ui/panels/ProjetPanel';
import { selectCanRedo, selectCanUndo, useProjectStore } from './state/store';
import { AideRaccourcis } from './ui/AideRaccourcis';
import { BarreDeFichier } from './ui/BarreDeFichier';
import { BandeauModele, BarriereErreur } from './ui/GardeFou';
import { dansUnChamp, trouverRaccourci } from './ui/raccourcis';
import { ETAPES, etapeDe, useNavigation, type Etape, type Onglet } from './state/navigation';
import { MenuPrincipal, type Theme } from './ui/MenuPrincipal';
import { useEtatDuProjet, type EtatDuProjet } from './ui/useEtatDuProjet';
import { num } from './ui/format';
import { useT, type Cle } from './i18n';
import {
  IconeAnnuler,
  IconeCoche,
  IconeCube,
  IconeEdition,
  IconeProjet,
  IconeRetablir,
  IconeVariantes,
  Marque,
} from './ui/icones';

/*
 * ⚠ La vue 3D est chargée À LA DEMANDE. Elle embarque tout le moteur de rendu —
 * plusieurs centaines de kilo-octets — que l'onglet Projet, celui qui s'ouvre en
 * premier, n'utilise pas. Le charger d'emblée faisait attendre la première
 * saisie derrière un moteur 3D qu'on n'avait pas encore demandé.
 */
const Vue3dPanel = lazy(() =>
  import('./ui/panels/Vue3dPanel').then((m) => ({ default: m.Vue3dPanel })),
);
// La page d'édition embarque elle aussi le moteur 3D : même chargement à la demande.
const EditionPanel = lazy(() =>
  import('./ui/edition/EditionPanel').then((m) => ({ default: m.EditionPanel })),
);
const VariantesPanel = lazy(() =>
  import('./ui/comparaison/VariantesPanel').then((m) => ({ default: m.VariantesPanel })),
);
// Plans, nomenclatures et vérifications : rien de cela n'est lu à l'ouverture,
// qui se fait sur l'onglet Projet. Les charger d'emblée alourdissait le premier
// paquet de tout le dessin et de toutes les vérifications.
const PlansPanel = lazy(() => import('./ui/panels/PlansPanel').then((m) => ({ default: m.PlansPanel })));
const NomenclaturesPanel = lazy(() =>
  import('./ui/panels/NomenclaturesPanel').then((m) => ({ default: m.NomenclaturesPanel })),
);
const VerificationsPanel = lazy(() =>
  import('./ui/panels/VerificationsPanel').then((m) => ({ default: m.VerificationsPanel })),
);


/**
 * Les ÉTAPES, dans l'ordre du travail : concevoir, vérifier, dessiner,
 * fabriquer. Une barre qui suit le travail se lit comme un mode d'emploi —
 * à condition de ne pas en dire plus : les vues 3D appartiennent à l'étape
 * Concevoir, et le catalogue, simple consultation, passe dans le menu.
 */
const LIBELLE_ETAPE: Readonly<Record<Etape, Cle>> = {
  concevoir: 'etape.concevoir',
  verifier: 'etape.verifier',
  plans: 'etape.plans',
  fabriquer: 'etape.fabriquer',
};

/** Les vues de l'étape Concevoir : la saisie, le modèle, l'édition, les variantes. */
const VUES_CONCEVOIR: readonly { readonly id: Onglet; readonly libelle: Cle; readonly icone: () => JSX.Element; readonly touche: string }[] = [
  { id: 'projet', libelle: 'vue.parametres', icone: IconeProjet, touche: '1' },
  { id: 'vue3d', libelle: 'vue.modele3d', icone: IconeCube, touche: '5' },
  { id: 'edition', libelle: 'vue.edition', icone: IconeEdition, touche: '6' },
  { id: 'variantes', libelle: 'vue.variantes', icone: IconeVariantes, touche: '8' },
];

/** L'étape est-elle accomplie ? Seules la saisie et la vérification le disent. */
function etapeFaite(e: Etape, etat: EtatDuProjet | null): boolean {
  if (!etat) return false;
  if (e === 'concevoir') return etat.erreurs === 0;
  if (e === 'verifier') return !etat.horsDomaine && !etat.sansTaux && etat.enDefaut + etat.tombent + etat.sansAppui + etat.horsCalcul === 0;
  return false;
}

/** L'état du projet, porté par l'onglet où il se lit en détail. */
function Pastille({ onglet, etat }: { onglet: Onglet; etat: EtatDuProjet | null }): JSX.Element | null {
  const t = useT();
  if (!etat) return null;
  if (onglet === 'projet' && etat.erreurs > 0) {
    return (
      <span className="pastille-onglet erreur" title={t('pastille.erreursSaisie', { n: etat.erreurs })}>
        {etat.erreurs}
      </span>
    );
  }
  if (onglet === 'verifications') {
    // ⚠ Avant tout taux : ces portiques n'en ont pas, et les autres paraîtraient suffire.
    if (etat.tombent > 0) {
      return (
        <span className="pastille-onglet erreur" title={t('pastille.tombent.titre', { n: etat.tombent })}>
          {t('pastille.tombent')}
        </span>
      );
    }
    if (etat.sansAppui > 0) {
      return (
        <span className="pastille-onglet erreur" title={t('pastille.sansAppui.titre', { n: etat.sansAppui })}>
          {t('pastille.sansAppui')}
        </span>
      );
    }
    if (etat.horsDomaine) {
      return (
        <span
          className="pastille-onglet erreur"
          title={
            t('pastille.horsDomaine.titre') +
            (etat.enDefaut > 0 ? t('pastille.horsDomaine.etEnDefaut', { n: etat.enDefaut }) : '')
          }
        >
          {t('pastille.horsDomaine')}
        </span>
      );
    }
    return etat.enDefaut > 0 ? (
      <span className="pastille-onglet erreur" title={t('pastille.enDefaut.titre', { n: etat.enDefaut })}>
        {t('pastille.enDefaut', { n: etat.enDefaut })}
      </span>
    ) : etat.horsCalcul > 0 ? (
      <span className="pastille-onglet erreur" title={t('pastille.horsCalcul.titre', { n: etat.horsCalcul })}>
        {t('pastille.horsCalcul')}
      </span>
    ) : etat.sansTaux ? (
      <span className="pastille-onglet neutre" title={t('pastille.sansTaux.titre')}>
        {t('pastille.sansTaux')}
      </span>
    ) : (
      <span className="pastille-onglet ok" title={t('pastille.taux.titre')}>
        {t('pastille.taux', { taux: num(etat.tauxMax, 2) })}
      </span>
    );
  }
  if (onglet === 'nomenclatures') {
    return (
      <span className="pastille-onglet neutre" title={t('pastille.prix.titre', { prix: num(etat.prixHT, 0) })}>
        {num(etat.masseKg / 1000, 1)} t
      </span>
    );
  }
  return null;
}

/** Onglet visé par chaque raccourci de navigation. */
const ONGLET_PAR_RACCOURCI: Readonly<Record<string, Onglet>> = {
  'onglet-projet': 'projet',
  'onglet-vue3d': 'vue3d',
  'onglet-plans': 'plans',
  'onglet-edition': 'edition',
  'onglet-nomenclatures': 'nomenclatures',
  'onglet-verifications': 'verifications',
  'onglet-catalogue': 'catalogue',
  'onglet-variantes': 'variantes',
};

const CLE_THEME = 'steelplan.theme';

/*
 * ⚠ Le thème choisi est RETENU par le navigateur. Il revenait à « Thème
 * système » à chaque rechargement : choisir le clair pour travailler en plein
 * jour obligeait à le redemander à chaque ouverture.
 *
 * Préférence d'affichage seulement, propre à ce navigateur — jamais une donnée
 * du projet. Le stockage peut être refusé (navigation privée, données bloquées) :
 * chaque accès est protégé, et l'on retombe alors sur le thème du système.
 */
function themeMemorise(): Theme {
  try {
    const v = localStorage.getItem(CLE_THEME);
    return v === 'clair' || v === 'sombre' || v === 'auto' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

function memoriserTheme(t: Theme): void {
  try {
    localStorage.setItem(CLE_THEME, t);
  } catch {
    /* stockage indisponible : le choix vaut pour la session */
  }
}

export function App(): JSX.Element {
  // L'onglet est partagé : une pièce cliquée en 3D peut ouvrir sa planche en 2D.
  const onglet = useNavigation((s) => s.onglet);
  const setOnglet = useNavigation((s) => s.setOnglet);
  const [theme, setTheme] = useState<Theme>(themeMemorise);
  const [aide, setAide] = useState(false);
  const [demandeGabarits, setDemandeGabarits] = useState(0);

  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const canUndo = useProjectStore(selectCanUndo);
  const canRedo = useProjectStore(selectCanRedo);
  const nbEditions = useProjectStore((s) => s.past.length);
  const meta = useProjectStore((s) => s.project.meta);
  const allerA = useNavigation((s) => s.allerA);
  const etat = useEtatDuProjet();
  const t = useT();

  useEffect(() => {
    const el = document.documentElement;
    if (theme === 'auto') el.removeAttribute('data-theme');
    else el.setAttribute('data-theme', theme);
    memoriserTheme(theme);
    // La barre de titre de l'application installée suit le thème choisi, pas celui du système.
    const fond = getComputedStyle(el).getPropertyValue('--fond-panneau').trim();
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', fond));
  }, [theme]);

  /**
   * Raccourcis clavier, tous issus de la même déclaration.
   *
   * ⚠ Les actions fichier sont relayées par des évènements plutôt qu'appelées
   * ici : elles ont besoin d'un état (poignée du fichier courant, messages) qui
   * vit dans `BarreDeFichier`. Le dupliquer dans deux composants garantirait
   * qu'un jour l'un enregistre et l'autre pas.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const r = trouverRaccourci(e, e.target);
      if (!r) return;

      const onglets = ONGLET_PAR_RACCOURCI[r.id];
      if (onglets) {
        e.preventDefault();
        setOnglet(onglets);
        return;
      }

      switch (r.id) {
        case 'undo':
          e.preventDefault();
          undo();
          return;
        case 'redo':
          e.preventDefault();
          redo();
          return;
        case 'aide':
          e.preventDefault();
          setAide((v) => !v);
          return;
        case 'fermer':
          if (aide) {
            e.preventDefault();
            setAide(false);
          }
          return;
        case 'nouveau':
          e.preventDefault();
          setDemandeGabarits((n) => n + 1);
          return;
        case 'ouvrir':
        case 'enregistrer':
        case 'enregistrer-sous': {
          e.preventDefault();
          // Le brouillon d'un champ en cours de frappe passe d'abord au projet :
          // sinon on enregistrait la valeur d'avant, sans rien signaler.
          const actif = document.activeElement;
          if (actif instanceof HTMLElement && dansUnChamp(actif)) actif.blur();
          window.dispatchEvent(new Event(`steelplan:${r.id}`));
          return;
        }
        default:
          // Les raccourcis de vue 3D sont traités par le panneau lui-même : il
          // est le seul à détenir la scène.
          return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, aide]);

  const etapeCourante = etapeDe(onglet);

  return (
    <div className="app">
      <header className="entete">
        <div className="marque">
          <Marque />
          <h1>SteelPlan</h1>
        </div>
        {/* Le projet ouvert, toujours en vue : son nom mène au cartouche. */}
        <button type="button" className="projet-courant" onClick={() => allerA('Cartouche et indices')} title={t('entete.projetCourant.titre')}>
          <span className="nom">{meta.nom || t('entete.projetSansNom')}</span>
          {meta.indice && <span className="indice">{t('entete.indice', { indice: meta.indice })}</span>}
        </button>

        <nav className="etapes" role="tablist" aria-label={t('etapes.libelle')}>
          {ETAPES.map((e, i) => {
            const faite = etapeFaite(e.id, etat);
            return (
              <button
                key={e.id}
                type="button"
                role="tab"
                className={faite ? 'etape faite' : 'etape'}
                aria-selected={etapeCourante === e.id}
                onClick={() => setOnglet(e.entree)}
                title={t('etape.titre', { etape: t(LIBELLE_ETAPE[e.id]), touche: i + 1 })}
              >
                <span className="numero" aria-hidden="true">{faite ? <IconeCoche /> : i + 1}</span>
                <span>{t(LIBELLE_ETAPE[e.id])}</span>
                <Pastille onglet={e.entree} etat={etat} />
              </button>
            );
          })}
        </nav>

        {/*
          * Les commandes de tous les instants, et elles seules : enregistrer,
          * annuler, rétablir. Le reste est dans le menu ☰.
          */}
        <div className="entete-droite">
          <BarreDeFichier
            demandeGabarits={demandeGabarits}
            onGabaritsTraites={() => setDemandeGabarits(0)}
          />
          <button
            type="button"
            className="plat icone-seule"
            onClick={undo}
            disabled={!canUndo}
            aria-label={t('entete.annuler')}
            title={t('entete.annuler.titre', { n: nbEditions })}
          >
            <IconeAnnuler />
          </button>
          <button
            type="button"
            className="plat icone-seule"
            onClick={redo}
            disabled={!canRedo}
            aria-label={t('entete.retablir')}
            title={t('entete.retablir.titre')}
          >
            <IconeRetablir />
          </button>
          <MenuPrincipal
            theme={theme}
            onTheme={setTheme}
            onNouveau={() => setDemandeGabarits((n) => n + 1)}
            onCatalogue={() => setOnglet('catalogue')}
            onAide={() => setAide(true)}
          />
        </div>
      </header>

      {etapeCourante === 'concevoir' && (
        <nav className="sous-barre" role="tablist" aria-label={t('vues.libelle')}>
          <div className="segmente">
            {VUES_CONCEVOIR.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={onglet === v.id}
                onClick={() => setOnglet(v.id)}
                title={`${t(v.libelle)} — ${v.touche}`}
              >
                <v.icone />
                <span>{t(v.libelle)}</span>
              </button>
            ))}
          </div>
        </nav>
      )}
      {onglet === 'catalogue' && (
        <nav className="sous-barre">
          <button type="button" className="plat" onClick={() => setOnglet('projet')}>
            ← {t('menu.retour')}
          </button>
          <strong>{t('menu.catalogue')}</strong>
        </nav>
      )}

      <BandeauModele />
      <main className="corps">
        <BarriereErreur cle={onglet} onAnnuler={undo}>
        {onglet === 'projet' ? (
          <ProjetPanel />
        ) : onglet === 'vue3d' ? (
          <Suspense fallback={<p className="chargement">{t('chargement.vue3d')}</p>}>
            <Vue3dPanel />
          </Suspense>
        ) : onglet === 'plans' ? (
          <Suspense fallback={<p className="chargement">{t('chargement.plans')}</p>}>
            <PlansPanel />
          </Suspense>
        ) : onglet === 'edition' ? (
          <Suspense fallback={<p className="chargement">{t('chargement.edition')}</p>}>
            <EditionPanel />
          </Suspense>
        ) : onglet === 'variantes' ? (
          <Suspense fallback={<p className="chargement">{t('chargement.variantes')}</p>}>
            <VariantesPanel />
          </Suspense>
        ) : onglet === 'nomenclatures' ? (
          <Suspense fallback={<p className="chargement">{t('chargement.nomenclatures')}</p>}>
            <NomenclaturesPanel />
          </Suspense>
        ) : onglet === 'verifications' ? (
          <Suspense fallback={<p className="chargement">{t('chargement.verifications')}</p>}>
            <VerificationsPanel />
          </Suspense>
        ) : (
          <CataloguePanel />
        )}
        </BarriereErreur>
      </main>

      <AideRaccourcis ouvert={aide} onFermer={() => setAide(false)} />
    </div>
  );
}
