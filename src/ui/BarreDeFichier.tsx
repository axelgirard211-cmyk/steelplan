import { useCallback, useEffect, useRef, useState } from 'react';
import { FormatError } from '../core/io/serialize';
import { creerAutosave, oublierAuto, relireAuto, type Autosave } from '../core/io/storage';
import { avecGrilleEntreprise } from '../core/io/grilleEntreprise';
import type { ProjectParams } from '../core/model/project';
import type { Template } from '../core/model/templates';
import { useNavigation } from '../state/navigation';
import { useProjectStore } from '../state/store';
import { GabaritsDialog } from './GabaritsDialog';
import { Assistant } from './assistant/Assistant';
import { enregistrer, fichierCourant, oublierFichierCourant, ouvrir, ouvrirDepuis } from './fichier';
import { useFichiersEntrants } from './fichiersEntrants';
import { mettreAJour, useHorsLigne } from './horsLigne';
import { demanderReprise, lireReprise, quitter } from './reprise';
import { t, useT } from '../i18n';

/** Lue une fois, au chargement de la page : elle ne vaut que pour cette ouverture. */
const REPRISE = lireReprise();

/**
 * ACTIONS FICHIER ET SAUVEGARDE AUTOMATIQUE.
 *
 * Trois exigences tenues ici :
 *  - l'autosave est un FILET, jamais un obstacle : elle ne bloque rien et son
 *    indisponibilité est dite, pas cachée ;
 *  - la restauration est PROPOSÉE, jamais imposée : écraser silencieusement le
 *    projet ouvert avec une session précédente serait pire que de la perdre ;
 *  - quitter avec des modifications non enregistrées demande confirmation.
 */
export function BarreDeFichier({
  demandeGabarits,
  onGabaritsTraites,
}: {
  /** Le raccourci Ctrl+N passe par ici plutôt que de dupliquer la logique. */
  demandeGabarits: number;
  onGabaritsTraites: () => void;
}): JSX.Element {
  const project = useProjectStore((s) => s.project);
  const loadProject = useProjectStore((s) => s.loadProject);
  const nbEditions = useProjectStore((s) => s.past.length);
  const tr = useT();

  const [gabarits, setGabarits] = useState(false);
  const [assistant, setAssistant] = useState(false);
  const [message, setMessage] = useState<{ texte: string; erreur: boolean } | null>(null);
  const [aRestaurer, setARestaurer] = useState<Autosave | null>(null);
  /*
   * ⚠ « MODIFIÉ » NE SE DÉDUIT PAS DE L'HISTORIQUE. On testait « des éditions,
   * et jamais enregistré » : après un premier enregistrement, plus rien n'était
   * signalé, et une heure de travail se perdait en fermant l'onglet sans un mot.
   * On retient donc le projet tel qu'il est dans son fichier, et on compare.
   * `horsFichier` couvre la session restaurée : sans historique, elle n'existe
   * pourtant dans aucun fichier.
   */
  const [reference, setReference] = useState<ProjectParams | null>(null);
  const [horsFichier, setHorsFichier] = useState(false);
  /*
   * ⚠ Tant que l'utilisateur n'a pas répondu à « Restaurer ? », l'autosave se
   * tait : elle écrasait la session retrouvée par le projet par défaut 1,5 s
   * après l'ouverture — un rechargement à ce moment, et tout était perdu.
   */
  const [pret, setPret] = useState(false);
  const modifie = reference ? project !== reference : nbEditions > 0 || horsFichier;
  /*
   * ⚠ …mais seulement tant qu'on ne travaille pas : laissée sans réponse, la
   * question coupait aussi la sauvegarde du travail NEUF, sans le dire. La
   * session retrouvée reste restaurable pendant la visite : elle est en mémoire.
   */
  const actif = pret || modifie;
  // Ce que l'autosave retient : une session sans modification ne vaut pas d'être proposée.
  const aSauver = modifie ? Math.max(nbEditions, 1) : 0;

  const autosave = useRef(creerAutosave());
  /*
   * Une nouvelle version se propose à la place de l'état de la sauvegarde.
   * ⚠ Seulement si celle-ci tient le travail, et pas tant qu'une session
   * retrouvée attend sa réponse : elle n'est plus qu'en mémoire, et recharger la
   * page l'effacerait.
   */
  const nouvelleVersion = useHorsLigne((s) => s.nouvelleVersion);
  const proposerMiseAJour = nouvelleVersion && autosave.current.disponible && !aRestaurer;

  // Le raccourci clavier ouvre le sélecteur de gabarits.
  useEffect(() => {
    if (demandeGabarits > 0) {
      setGabarits(true);
      onGabaritsTraites();
    }
  }, [demandeGabarits, onGabaritsTraites]);

  /* --- Restauration au démarrage --- */
  useEffect(() => {
    const trouve = relireAuto();
    // Au retour d'une mise à jour, le travail reprend de lui-même : rien à demander.
    if (trouve && REPRISE) {
      charger(trouve.project, null);
      setHorsFichier(trouve.edits > 0);
      useNavigation.getState().setOnglet(REPRISE);
      signaler(t('horsLigne.aJour'));
      return;
    }
    // On ne propose que s'il y avait un travail commencé : restaurer un projet
    // par défaut intact n'apporte rien et transforme l'ouverture en question.
    if (trouve && trouve.edits > 0) setARestaurer(trouve);
    else {
      setPret(true);
      // ⚠ Toute première visite, sans travail à restaurer : l'assistant s'ouvre
      // de lui-même, une fois. Ensuite, il attend derrière « Nouveau ».
      if (premiereVisite()) setAssistant(true);
    }
    // À l'ouverture seulement : `charger` et `signaler` ne changent pas.
  }, []);

  /* --- Enregistrement automatique à chaque changement --- */
  useEffect(() => {
    if (actif) autosave.current.planifier(project, aSauver);
  }, [project, aSauver, actif]);

  /* --- Filet de fermeture : enregistrer, et prévenir --- */
  useEffect(() => {
    const avantFermeture = (e: BeforeUnloadEvent): void => {
      const garde = actif && autosave.current.immediat(project, aSauver);
      if (quitter({ modifie, garde, onglet: useNavigation.getState().onglet }) === 'confirmer') {
        e.preventDefault();
        // Les navigateurs imposent leur propre texte ; il suffit d'annuler.
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', avantFermeture);
    return () => window.removeEventListener('beforeunload', avantFermeture);
  }, [project, aSauver, modifie, actif]);

  /*
   * Une confirmation s'efface d'elle-même ; une ERREUR reste jusqu'à ce qu'on la
   * ferme — partie au bout de 8 s, elle pouvait n'avoir jamais été lue.
   */
  const minuterie = useRef<ReturnType<typeof setTimeout>>();
  const signaler = useCallback((texte: string, erreur = false): void => {
    clearTimeout(minuterie.current);
    setMessage({ texte, erreur });
    if (!erreur) minuterie.current = setTimeout(() => setMessage(null), 3500);
  }, []);

  const remplacer = useCallback(
    (p: ProjectParams, ref: ProjectParams | null): void => {
      loadProject(p);
      setReference(ref);
      setHorsFichier(false);
    },
    [loadProject],
  );

  /** Un projet remplace le courant : la question de restauration est tranchée. */
  const charger = useCallback(
    (p: ProjectParams, ref: ProjectParams | null): void => {
      remplacer(p, ref);
      setARestaurer(null);
      setPret(true);
    },
    [remplacer],
  );

  /*
   * ⚠ Le projet est lu dans le STORE au moment de l'action, pas dans la
   * fermeture : Ctrl+S pendant la frappe d'un champ valide d'abord le champ
   * (App), et le projet capturé au dernier rendu n'avait pas encore sa valeur.
   */
  const faireEnregistrer = useCallback(
    async (sous: boolean): Promise<void> => {
      const p = useProjectStore.getState().project;
      try {
        const r = await enregistrer(p, sous);
        if (r === 'annule') return;
        setReference(p);
        setHorsFichier(false);
        signaler(
          r === 'telecharge'
            ? t('fichier.telecharge')
            : t('fichier.enregistreDans', { fichier: fichierCourant() ?? t('fichier.fichierChoisi') }),
        );
      } catch (e) {
        signaler(t('fichier.enregistrementImpossible', { erreur: (e as Error).message }), true);
      }
    },
    [signaler],
  );

  /**
   * @param lire rend le projet à ouvrir, ou `null` si l'on a renoncé.
   * @param poser ce que l'ouverture tranche avec elle (voir `useFichiersEntrants`).
   */
  const faireOuvrir = useCallback(async (lire: () => Promise<ProjectParams | null> = ouvrir, poser = charger): Promise<void> => {
    const s = useProjectStore.getState();
    const modifieMaintenant = reference ? s.project !== reference : s.past.length > 0 || horsFichier;
    if (
      modifieMaintenant &&
      !confirm(t('fichier.abandonnerModifications'))
    )
      return;
    try {
      const p = await lire();
      if (!p) return;
      poser(p, p);
      signaler(t('fichier.projetOuvert', { nom: p.meta.nom }));
    } catch (e) {
      signaler(
        e instanceof FormatError ? e.message : t('fichier.ouvertureImpossible', { erreur: (e as Error).message }),
        true,
      );
    }
  }, [charger, reference, horsFichier, signaler]);

  const survol = useFichiersEntrants((attendue, origine) => {
    void attendue.then((source) => {
      if (!source) {
        signaler(t('fichier.depotRefuse'), true);
        return;
      }
      setAssistant(false);
      setGabarits(false);
      /*
       * ⚠ Ouvert d'un double-clic, le projet arrive avec la page : la question
       * « Restaurer ? » s'affiche au même instant, et personne n'y a répondu. Elle
       * reste posée — y répondre à sa place effacerait le travail retrouvé.
       */
      return faireOuvrir(() => ouvrirDepuis(source), origine === 'lancement' ? remplacer : charger);
    });
  });

  const appliquerGabarit = useCallback(
    (g: Template): void => {
      // Un nouveau projet part avec les prix de l'entreprise, s'ils sont mémorisés.
      charger(avecGrilleEntreprise(g.build()), null);
      oublierFichierCourant();
      setGabarits(false);
      signaler(t('fichier.gabaritCharge', { nom: g.nom }));
    },
    [charger, signaler],
  );

  // Exposé au reste de l'application par les raccourcis clavier.
  useEffect(() => {
    const actions: Record<string, () => void> = {
      'steelplan:enregistrer': () => void faireEnregistrer(false),
      'steelplan:enregistrer-sous': () => void faireEnregistrer(true),
      'steelplan:ouvrir': () => void faireOuvrir(),
    };
    const ecouteurs = Object.entries(actions).map(([nom, fn]) => {
      const h = (): void => fn();
      window.addEventListener(nom, h);
      return () => window.removeEventListener(nom, h);
    });
    return () => ecouteurs.forEach((off) => off());
  }, [faireEnregistrer, faireOuvrir]);

  return (
    <>
      {/* Nouveau et Ouvrir sont dans le menu ☰ (et sous Ctrl+N, Ctrl+O) : seul
          Enregistrer, qui sert sans cesse, reste dans l'en-tête. */}
      <button
        type="button"
        className="primaire"
        onClick={() => void faireEnregistrer(false)}
        title={modifie ? tr('fichier.nonEnregistre.titre') : 'Ctrl+S'}
      >
        {tr('fichier.enregistrer')}{modifie ? ' •' : ''}
      </button>

      <GabaritsDialog
        ouvert={gabarits}
        travauxEnCours={aSauver}
        onChoisir={appliquerGabarit}
        onAssistant={() => {
          setGabarits(false);
          setAssistant(true);
        }}
        onFermer={() => setGabarits(false)}
      />
      {assistant && (
        <Assistant
          travauxEnCours={aSauver}
          onCreer={(p, remarque) => {
            charger(avecGrilleEntreprise(p), null);
            oublierFichierCourant();
            setAssistant(false);
            signaler(`${t('fichier.projetCree', { nom: p.meta.nom || t('fichier.sansNom') })}${remarque ? ` ${remarque}` : ''}`, Boolean(remarque));
          }}
          onFermer={() => setAssistant(false)}
        />
      )}

      {survol && <div className="depot">{tr('fichier.deposer')}</div>}

      {/* Régions toujours présentes : un lecteur d'écran n'annonce que ce qui
          CHANGE dans une région déjà là, pas une région qui apparaît. */}
      <span role="alert" className={message?.erreur ? 'notice erreur' : 'visually-hidden'}>
        {message?.erreur ? message.texte : ''}
        {message?.erreur && (
          <button type="button" className="plat fermer-notice" aria-label={tr('fichier.fermerMessage')} onClick={() => setMessage(null)}>
            ✕
          </button>
        )}
      </span>
      <span role="status" className={message && !message.erreur ? 'notice' : 'notice discret'}>
        {message && !message.erreur
          ? message.texte
          : message || proposerMiseAJour
            ? ''
            : autosave.current.disponible
              ? actif
                ? tr('fichier.autosave.active')
                : tr('fichier.autosave.enAttente')
              : tr('fichier.autosave.indisponible')}
      </span>
      {proposerMiseAJour && !message && (
        <button
          type="button"
          className="plat"
          title={tr('horsLigne.mettreAJour.titre')}
          onClick={() => {
            demanderReprise();
            mettreAJour();
          }}
        >
          {tr('horsLigne.mettreAJour')}
        </button>
      )}

      {aRestaurer ? (
        <div className="banniere" role="region" aria-label={tr('fichier.retrouve.region')}>
          <span>
            {tr('fichier.retrouve.texte', {
              depuis: depuis(aRestaurer.at),
              n: aRestaurer.edits,
              nom: aRestaurer.project.meta.nom,
            })}
          </span>
          <button
            type="button"
            className="primaire"
            onClick={() => {
              charger(aRestaurer.project, null);
              setHorsFichier(true);
              signaler(t('fichier.restauree'));
            }}
          >
            {tr('fichier.restaurer')}
          </button>
          <button
            type="button"
            className="plat"
            title={tr('fichier.abandonner.titre')}
            onClick={() => {
              oublierAuto();
              setARestaurer(null);
              setPret(true);
            }}
          >
            {tr('fichier.abandonner')}
          </button>
        </div>
      ) : null}
    </>
  );
}

/** « il y a 12 min », sans dépendance de formatage de dates. */
function depuis(at: number): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return t('fichier.depuis.moinsUneMinute');
  const min = Math.round(s / 60);
  if (min < 60) return t('fichier.depuis.minutes', { n: min });
  const h = Math.round(min / 60);
  return h < 24 ? t('fichier.depuis.heures', { n: h }) : t('fichier.depuis.jours', { n: Math.round(h / 24) });
}

const CLE_ACCUEIL = 'steelplan.accueil';

/** Première visite sur ce navigateur ? Elle n'est vraie qu'une fois. */
function premiereVisite(): boolean {
  try {
    if (localStorage.getItem(CLE_ACCUEIL)) return false;
    localStorage.setItem(CLE_ACCUEIL, '1');
    return true;
  } catch {
    // Stockage refusé : on ne saurait pas s'en souvenir, on n'impose rien.
    return false;
  }
}
