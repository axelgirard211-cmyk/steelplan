import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  buildingLength,
  footprintArea,
  leftSlopeRad,
  rafterLength,
  ridgeHeight,
  ridgeY,
  roofArea,
} from '../../core/model/grid';
import { deserializeProject, serializeProject } from '../../core/io/serialize';
import { rubriqueDe } from '../../core/model/validate';
import { AssemblagesFiche } from './AssemblagesFiche';
import { BarresLibresFiche } from './BarresLibresFiche';
import { CartoucheFiche } from './CartoucheFiche';
import { ChargesFiche } from './ChargesFiche';
import { ContreventementFiche } from './ContreventementFiche';
import { FinitionFiche } from './FinitionFiche';
import { ChiffrageFiche } from './ChiffrageFiche';
import { AtelierFiche } from './AtelierFiche';
import { PortiqueFiche } from './PortiqueFiche';
import { OuverturesFiche } from './OuverturesFiche';
import { EnveloppeFiche } from './EnveloppeFiche';
import { SecondaireFiche } from './SecondaireFiche';
import { SiteFiche } from './SiteFiche';
import { StructureFiche } from './StructureFiche';
import { useProjectStore } from '../../state/store';
import { useNavigation } from '../../state/navigation';
import { useAffichage } from '../../state/affichage';
import { eclairer, Sommaire, type CompteRubrique } from '../projet/Sommaire';
import { rubriqueParTitre } from '../projet/rubriques';
import '../theme/projet.css';
import { ChampLongueur, ChampNombre, marquerLesAides } from '../champs';
import { mm, num } from '../format';
import { usePremiereImagePassee } from '../premiereImage';
import { rad2deg } from '../../core/math/tolerance';

/** Ce que montre la page à l'ouverture, et qui se passe du modèle. */
const AU_PREMIER_ECRAN: ReadonlySet<string> = new Set([
  'Trame — paramètres',
  'Trame — grandeurs déduites',
  'Toiture',
  'Portique',
]);

/**
 * Écran de contrôle du modèle : montre côte à côte les PARAMÈTRES saisis et les
 * GRANDEURS DÉDUITES. Toute valeur en bleu est recalculée à chaque frappe — elle
 * n'est stockée nulle part. C'est le principe qui tient pour la 3D et les
 * plans : une seule source, des projections.
 *
 * ⚠ Ce panneau n'assemble que des fiches. Chacune vit dans son propre fichier
 * parce qu'elles n'ont rien à partager : mêlées ici, elles formaient un écran de
 * cinq cents lignes où l'on n'osait plus rien ajouter — et c'est exactement pour
 * ça que les profils sont restés en lecture seule si longtemps.
 */
export function ProjetPanel(): JSX.Element {
  const issues = useProjectStore((s) => s.issues);
  const erreurs = issues.filter((i) => i.level === 'erreur');
  const avertissements = issues.filter((i) => i.level === 'avertissement');
  const [apercu, setApercu] = useState(apercuMemorise);
  const assezLarge = useAssezLarge();

  const comptes = useMemo(() => {
    const m = new Map<string, CompteRubrique>();
    for (const i of issues) {
      const t = rubriqueDe(i.path);
      const c = m.get(t) ?? { erreurs: 0, avertissements: 0 };
      m.set(t, i.level === 'erreur' ? { ...c, erreurs: c.erreurs + 1 } : { ...c, avertissements: c.avertissements + 1 });
    }
    return m;
  }, [issues]);

  const complet = useAffichage((s) => s.complet);
  const basculer = useAffichage((s) => s.basculer);
  /** La rubrique s'affiche-t-elle ? L'essentiel, tout, et toujours celle qui porte une anomalie. */
  const visible = (titre: string): boolean => {
    const c = comptes.get(titre);
    return complet || !rubriqueParTitre(titre).avancee || (c !== undefined && c.erreurs + c.avertissements > 0);
  };

  const aller = (id: string): void => {
    const el = document.getElementById(id);
    if (el) {
      eclairer(el, 'start');
      return;
    }
    // Une rubrique avancée masquée : on ouvre tout, puis on s'y rend.
    basculer(true);
    window.setTimeout(() => {
      const apres = document.getElementById(id);
      if (apres) eclairer(apres, 'start');
    }, 60);
  };

  // Une erreur cliquée ailleurs (bandeau, autre onglet) mène ici, à sa rubrique.
  const demande = useNavigation((s) => s.rubrique);
  useEffect(() => {
    if (!demande) return;
    const id = rubriqueParTitre(demande.titre).id;
    // Après le rendu de l'onglet : la fiche doit exister pour qu'on s'y rende.
    const t = window.setTimeout(() => aller(id), 60);
    return () => window.clearTimeout(t);
  }, [demande]);

  // Les aides se posent sur les lignes affichées — une option cochée en fait apparaître.
  useEffect(() => {
    const racine = document.querySelector('.projet-fiches');
    if (racine) marquerLesAides(racine);
  });

  const basculerApercu = (v: boolean): void => {
    setApercu(v);
    memoriserApercu(v);
  };

  // À l'ouverture, les fiches du bas de page, tirées du modèle, laissent passer celles du haut.
  const imagePassee = usePremiereImagePassee();
  // Une fiche qui porte une erreur se voit de loin, même en faisant défiler.
  const ancre = (titre: string, contenu: JSX.Element): JSX.Element | null =>
    visible(titre) && (imagePassee || AU_PREMIER_ECRAN.has(titre)) ? (
      <div id={rubriqueParTitre(titre).id} className={(comptes.get(titre)?.erreurs ?? 0) > 0 ? 'ancre-rubrique en-erreur' : 'ancre-rubrique'}>
        {contenu}
      </div>
    ) : null;

  return (
    <>
      <Sommaire comptes={comptes} apercu={apercu} setApercu={basculerApercu} onAller={aller} visible={visible} />
      <section className="principal projet-fiches">
        <div className="grille-fiches">
          {ancre('Trame — paramètres', <TrameFiche />)}
          {ancre('Trame — grandeurs déduites', <TrameDeduite />)}
          {ancre('Toiture', <StructureFiche />)}
          {ancre('Portique', <PortiqueFiche />)}
          {ancre('Ossature secondaire', <SecondaireFiche />)}
          {ancre('Ouvertures', <OuverturesFiche />)}
          {ancre('Couverture et bardage', <EnveloppeFiche />)}
          {ancre('Contreventements', <ContreventementFiche />)}
          {ancre('Assemblages', <AssemblagesFiche />)}
          {ancre('Site et charges climatiques', <SiteFiche />)}
          {ancre('Charges et critères', <ChargesFiche />)}
          {ancre('Traitement de surface', <FinitionFiche />)}
          {ancre('Atelier', <AtelierFiche />)}
          {ancre('Chiffrage', <ChiffrageFiche />)}

          {ancre(
            'Contrôle du modèle',
            <div className="fiche">
              <h3>
                Contrôle du modèle{' '}
                {erreurs.length === 0 && avertissements.length === 0 ? '— conforme' : ''}
              </h3>
              {issues.length === 0 ? (
                <p className="aucune-anomalie">Aucune anomalie détectée.</p>
              ) : (
                <ul className="anomalies">
                  {[...erreurs, ...avertissements].map((i, k) => (
                    <li key={`${i.path}-${k}`} className={i.level}>
                      {/* La rubrique mène à la fiche où se corrige le paramètre. */}
                      <button type="button" className="rubrique lien" onClick={() => aller(rubriqueParTitre(rubriqueDe(i.path)).id)}>
                        {rubriqueDe(i.path)} →
                      </button>
                      {i.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>,
          )}
        </div>

        {ancre('Barres libres', <BarresLibresFiche />)}
        {ancre('Cartouche et indices', <CartoucheFiche />)}
        {ancre('Fichier projet', <FicheFichier />)}
        {!complet && (
          <button type="button" className="plat tout-afficher" onClick={() => basculer(true)}>
            Afficher les réglages avancés — contreventements, assemblages, charges et flèches, traitement, atelier,
            chiffrage, barres libres
          </button>
        )}
      </section>
      {apercu && assezLarge && (
        <Suspense fallback={<aside className="apercu3d"><p className="chargement">Chargement de l’aperçu 3D…</p></aside>}>
          <Apercu3d />
        </Suspense>
      )}
    </>
  );
}

/*
 * L'aperçu 3D est chargé À LA DEMANDE, comme la vue 3D : l'onglet Projet
 * s'ouvre en premier et ne doit pas attendre le moteur de rendu.
 */
const Apercu3d = lazy(() => import('../projet/Apercu3d').then((m) => ({ default: m.Apercu3d })));

/**
 * La fenêtre a-t-elle la place d'un aperçu ? En dessous, il n'est pas monté du
 * tout : masqué seulement, son moteur 3D tournerait pour rien.
 */
function useAssezLarge(): boolean {
  const requete = '(min-width: 961px)';
  const [ok, setOk] = useState(() => typeof window !== 'undefined' && window.matchMedia(requete).matches);
  useEffect(() => {
    const mq = window.matchMedia(requete);
    const suivre = (): void => setOk(mq.matches);
    mq.addEventListener('change', suivre);
    return () => mq.removeEventListener('change', suivre);
  }, []);
  return ok;
}

const CLE_APERCU = 'steelplan.apercu3d';

/** Préférence d'affichage, propre à ce navigateur ; le stockage peut être refusé. */
function apercuMemorise(): boolean {
  try {
    return localStorage.getItem(CLE_APERCU) !== 'non';
  } catch {
    return true;
  }
}

function memoriserApercu(v: boolean): void {
  try {
    localStorage.setItem(CLE_APERCU, v ? 'oui' : 'non');
  } catch {
    /* stockage indisponible : le choix vaut pour la session */
  }
}

/* ------------------------------------------------------------------ */

function TrameFiche(): JSX.Element {
  const project = useProjectStore((s) => s.project);
  const edit = useProjectStore((s) => s.edit);
  const g = project.grid;

  return (
    <div className="fiche">
      <h3>Trame — paramètres</h3>
      <dl className="paires">
        <dt>Travées</dt>
        <dd>
          <ChampNombre
            valeur={g.nBays}
            pas={1}
            min={1}
            onChange={(v) => edit('Nombre de travées', (d) => void (d.grid.nBays = Math.round(v)))}
          />
        </dd>
        <dt>Entraxe des portiques</dt>
        <dd>
          <ChampLongueur valeur={g.baySpacing} pas={500} onChange={(v) => edit('Entraxe', (d) => void (d.grid.baySpacing = v))} />
        </dd>
        <dt>Portée</dt>
        <dd>
          <ChampLongueur valeur={g.span} pas={500} onChange={(v) => edit('Portée', (d) => void (d.grid.span = v))} />
        </dd>
        <dt>Hauteur à l’égout</dt>
        <dd>
          <ChampLongueur valeur={g.eaveHeight} pas={250} onChange={(v) => edit('Hauteur égout', (d) => void (d.grid.eaveHeight = v))} />
        </dd>
        <dt>Pente</dt>
        <dd>
          <ChampNombre
            valeur={g.slope}
            pas={1}
            unite={g.slopeUnit === 'degres' ? '°' : '%'}
            onChange={(v) => edit('Pente', (d) => void (d.grid.slope = v))}
          />
        </dd>
      </dl>
    </div>
  );
}

function TrameDeduite(): JSX.Element {
  const g = useProjectStore((s) => s.project.grid);
  /*
   * ⚠ Pendant une saisie invalide, ces grandeurs se calculaient sur la valeur
   * fautive : une portée négative donnait une emprise de −600 m², affichée
   * comme un résultat. Tant que la trame est fausse, rien n'en est déduit.
   */
  const trameFausse = useProjectStore((s) => s.issues.some((i) => i.level === 'erreur' && i.path.startsWith('grid.')));
  const v = (texte: () => string): string => (trameFausse ? '—' : texte());
  return (
    <div className="fiche">
      <h3>Trame — grandeurs déduites</h3>
      <dl className="paires">
        <dt>Hauteur au faîtage</dt>
        <dd className="derive">{v(() => `${mm(ridgeHeight(g))} mm`)}</dd>
        <dt>Position du faîtage</dt>
        <dd className="derive">{v(() => `${mm(ridgeY(g))} mm`)}</dd>
        <dt>Pente</dt>
        <dd className="derive">{v(() => `${num(rad2deg(leftSlopeRad(g)), 2)} °`)}</dd>
        <dt>Rampant gauche</dt>
        <dd className="derive">{v(() => `${mm(rafterLength(g, 'gauche'))} mm`)}</dd>
        <dt>Rampant droit</dt>
        <dd className="derive">{v(() => `${mm(rafterLength(g, 'droite'))} mm`)}</dd>
        <dt>Longueur du bâtiment</dt>
        <dd className="derive">{v(() => `${mm(buildingLength(g))} mm`)}</dd>
        <dt>Emprise au sol</dt>
        <dd className="derive">{v(() => `${num(footprintArea(g), 1)} m²`)}</dd>
        <dt>Toiture développée</dt>
        <dd className="derive">{v(() => `${num(roofArea(g), 1)} m²`)}</dd>
      </dl>
      {trameFausse && (
        <p className="note" style={{ margin: '8px 0 0' }}>
          Trame invalide : corrigez les paramètres signalés pour retrouver ces grandeurs.
        </p>
      )}
    </div>
  );
}

/** Vérification du format de fichier : aller-retour complet, en direct. */
function FicheFichier(): JSX.Element {
  const project = useProjectStore((s) => s.project);
  const [visible, setVisible] = useState(false);

  const texte = useMemo(() => serializeProject(project), [project]);
  const controle = useMemo(() => {
    try {
      const relu = serializeProject(deserializeProject(texte).project);
      return relu === texte
        ? { ok: true, message: `Aller-retour sans perte (${num(texte.length / 1024, 1)} ko).` }
        : { ok: false, message: 'Le projet relu diffère du projet enregistré.' };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }, [texte]);

  return (
    <div className="fiche">
      <h3>Fichier projet (.steelplan)</h3>
      <ul className="anomalies" style={{ marginBottom: 10 }}>
        <li
          className={controle.ok ? '' : 'erreur'}
          style={controle.ok ? { color: 'var(--ok)' } : undefined}
        >
          {controle.message}
        </li>
      </ul>
      <button type="button" className="plat" onClick={() => setVisible((v) => !v)}>
        {visible ? 'Masquer' : 'Afficher'} le contenu du fichier
      </button>
      {visible && (
        <pre className="json" style={{ marginTop: 10 }}>
          {texte}
        </pre>
      )}
    </div>
  );
}
