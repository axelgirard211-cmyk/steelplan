import { useMemo, useState } from 'react';
import { consignes, resumer, type Consigne } from '../../core/comparaison/consignes';
import { changementsToCsv, STATUTS_PLANCHE } from '../../core/comparaison/csv';
import { parametresModifies } from '../../core/comparaison/parametres';
import type { Changements } from '../../core/comparaison/changements';
import { formatDate } from '../../core/drawing/layout';
import { sheetsModification } from '../../core/drawing/sheets/modification';
import { indicesDe, type ProjetFige } from '../../core/model/etats';
import type { ProjectParams } from '../../core/model/project';
import { SAISIE_INVALIDE, useEtatModele, useProjetEffectif } from '../../state/derived';
import { useNavigation } from '../../state/navigation';
import { useProjectStore } from '../../state/store';
import { lireAutreProjet } from '../fichier';
import { kg } from '../format';
import { Tableau } from '../panels/Tableau';
import { dossierImprimable } from '../useDossier';
import { useChangements } from './useChangements';
import { useDiffusion } from './useDiffusion';
import '../theme/comparaison.css';

/**
 * CE QUI CHANGE — de ce que l'atelier a en main à l'état en cours.
 *
 * ⚠ La question n'est pas « qu'a-t-on modifié », mais « que fait-on des pièces
 * déjà débitées ». La page range donc par geste : lancer, reprendre, changer
 * l'étiquette, mettre de côté. Le PDF ne sort que les planches à remplacer, avec
 * une fiche de modification en tête.
 */
export function ChangementsOnglet({ enregistrer, prefixe }: { enregistrer: (blob: Blob, nom: string) => void; prefixe: string }): JSX.Element {
  const project = useProjectStore((s) => s.project);
  const effectif = useProjetEffectif();
  const { aJour } = useEtatModele();
  const indices = indicesDe(project);
  const [choisi, setChoisi] = useState('');
  const [fichier, setFichier] = useState<{ readonly nom: string; readonly project: ProjectParams } | null>(null);
  const [echec, setEchec] = useState('');
  const [enCours, setEnCours] = useState(false);
  const { prochain, empechement, inscrire } = useDiffusion();

  /*
   * Par défaut, la dernière diffusion : c'est elle que l'atelier a en main. Sauf
   * quand rien n'a bougé depuis — on vient de l'inscrire, et la question porte
   * alors sur la précédente.
   */
  const dernier = indices.at(-1);
  const vientDePartir = dernier !== undefined && memeTirage(dernier.projet, project);
  const parDefaut = vientDePartir && indices.length > 1 ? indices.at(-2) : dernier;
  const indice = choisi === FICHIER ? undefined : (indices.find((e) => e.id === choisi) ?? parDefaut);
  const avant = useMemo<ProjectParams | null>(
    () => (choisi === FICHIER && fichier ? fichier.project : indice ? { ...indice.projet, etats: [] } : null),
    [choisi, fichier, indice],
  );
  const { retouches } = project;
  const apres = useMemo<ProjectParams>(() => ({ ...effectif, retouches, etats: [] }), [effectif, retouches]);
  const { changements: c, avancement, erreur } = useChangements(avant, apres, [avant, effectif, retouches]);
  const k = useMemo(() => (c ? consignes(c.pieces) : null), [c]);

  const ouvrir = (): void => {
    setEchec('');
    lireAutreProjet().then(
      (f) => {
        if (!f) return;
        setFichier(f);
        setChoisi(FICHIER);
      },
      (e: unknown) => setEchec(e instanceof Error ? e.message : String(e)),
    );
  };

  if (!avant) return <RienAComparer onFichier={ouvrir} echec={echec} />;

  const depuis = indice ? `l’indice ${indice.nom}` : `le fichier « ${fichier?.nom ?? ''} »`;
  const jusqua = vientDePartir ? `l’indice ${dernier.nom}` : 'l’état en cours';
  const nom = `${prefixe}-modifications-depuis-${(indice?.nom ?? fichier?.nom ?? '').replace(/[^\w-]+/g, '-')}`;
  const aRemplacer = c?.planches.planches.filter((x) => x.rang !== null) ?? [];
  const aRevoir = aRemplacer.filter((x) => c?.aRevoir.includes(x.id));

  const sortirPdf = async (): Promise<void> => {
    if (!c || !k) return;
    setEnCours(true);
    setEchec('');
    try {
      const { sheetsToPdf } = await import('../../export/pdf');
      const ids = new Set(aRemplacer.map((x) => x.id));
      const planches = [...sheetsModification(c, k, depuis, jusqua, project.meta), ...dossierImprimable(project).filter((s) => ids.has(s.id))];
      enregistrer(sheetsToPdf(planches, { titre: `${project.meta.nom}, modifications`, auteur: project.meta.dessinateur }), `${nom}.pdf`);
    } catch (e) {
      setEchec(`Le PDF n’a pas pu être produit : ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setEnCours(false);
    }
  };

  return (
    <>
      <div className="barre-outils">
        <label className="depuis">
          Depuis{' '}
          <select value={choisi === FICHIER ? FICHIER : (indice?.id ?? '')} onChange={(e) => setChoisi(e.target.value)}>
            {[...indices].reverse().map((e) => (
              <option key={e.id} value={e.id}>
                l’indice {e.nom}, envoyé le {formatDate(e.date)}
              </option>
            ))}
            {fichier && <option value={FICHIER}>le fichier « {fichier.nom} »</option>}
          </select>{' '}
          jusqu’à {jusqua}
        </label>
        <button type="button" className="plat" onClick={ouvrir}>
          Comparer à un fichier…
        </button>
        <span className="separateur" />
        <button type="button" className="plat" disabled={!c || !k || !aJour} title={aJour ? undefined : SAISIE_INVALIDE} onClick={() => c && k && enregistrer(new Blob([changementsToCsv(c, k)], { type: 'text/csv;charset=utf-8' }), `${nom}.csv`)}>
          Exporter en CSV
        </button>
        <button
          type="button"
          className="primaire"
          disabled={!c || !aJour || enCours}
          title={aJour ? 'La fiche de modification, puis les seules planches à remplacer' : SAISIE_INVALIDE}
          onClick={() => void sortirPdf()}
        >
          {enCours ? 'Préparation…' : `PDF des planches à remplacer (${aRemplacer.length})`}
        </button>
      </div>
      {(echec || erreur) && <p className="avertissement">{echec || erreur}</p>}
      {dernier && !vientDePartir && aRemplacer.length > 0 && (
        <p className="avertissement a-inscrire">
          <span>
            Les planches modifiées portent encore l’indice {dernier.nom}. Avant de les envoyer, inscrire l’indice {prochain} :
            deux tirages différents ne doivent pas porter le même.
          </span>
          <button type="button" className="plat" disabled={empechement !== ''} title={empechement || undefined} onClick={inscrire}>
            Inscrire l’indice {prochain}
          </button>
        </p>
      )}
      {aRevoir.length > 0 && <ARevoir planches={aRevoir} />}
      {c && k ? (
        <Resultat c={c} resume={resumer(c, k)} aFabriquer={k.aFabriquer} aReprendre={k.aReprendre} enTrop={k.enTrop} etiquettes={k.aRenumeroter.map((x) => [x.de, x.vers, x.designation, String(x.nombre)])} />
      ) : (
        !erreur && (
          <p className="avancement" role="status">
            <progress max={avancement?.total ?? 3} value={avancement?.fait ?? 0} aria-label="Comparaison des deux états" /> Les deux
            dossiers se construisent{avancement ? ` : ${avancement.libelle}` : ''}…
          </p>
        )
      )}
    </>
  );
}

/** Des planches à renvoyer, retouchées à la main, que le modèle a changées dessous : une cote peut n'y plus dire vrai. */
function ARevoir({ planches }: { planches: readonly { readonly id: string; readonly titre: string }[] }): JSX.Element {
  const { revoirEn2d, choisirPoste, setOnglet } = useNavigation.getState();
  const seule = planches.length === 1 ? planches[0] : undefined;
  return (
    <p className="avertissement a-inscrire">
      <span>
        {seule ? `La planche « ${seule.titre} » a été retouchée` : `${planches.length} de ces planches ont été retouchées`} à la main, et le
        modèle a changé dessous. À vérifier avant de {seule ? 'l’envoyer' : 'les envoyer'} : une cote peut ne plus dire vrai.
      </span>
      <button
        type="button"
        className="plat"
        onClick={() => {
          if (seule) return revoirEn2d(seule.id);
          // La page « Quel dossier sortir ? » les donne une à une.
          choisirPoste(null);
          setOnglet('plans');
        }}
      >
        {seule ? 'La revoir' : 'Les revoir'}
      </button>
    </p>
  );
}

const FICHIER = 'fichier';

/** Ces deux états donnent-ils les mêmes plans, retouches du dessinateur comprises ? */
function memeTirage(a: ProjetFige, b: ProjectParams): boolean {
  return parametresModifies({ ...a, etats: [] }, b).length === 0 && JSON.stringify(a.retouches) === JSON.stringify(b.retouches);
}

const ENTETES = ['Repère', 'Désignation', 'Pièce', 'Nb', 'kg', 'Ce qui change'] as const;
const ligne = (x: Consigne): string[] => [x.repere, x.designation, x.piece, String(x.nombre), kg(x.masse), x.quoi];

function Resultat({
  c,
  resume,
  aFabriquer,
  aReprendre,
  enTrop,
  etiquettes,
}: {
  c: Changements;
  resume: string;
  aFabriquer: readonly Consigne[];
  aReprendre: readonly Consigne[];
  enTrop: readonly Consigne[];
  etiquettes: readonly (readonly string[])[];
}): JSX.Element {
  return (
    <div className="changements">
      <p className="resume" role="status">
        {resume}
      </p>
      <Bloc titre="À fabriquer" entetes={ENTETES} lignes={aFabriquer.map(ligne)} />
      <Bloc titre="À reprendre sur les pièces déjà faites" entetes={ENTETES} lignes={aReprendre.map(ligne)} />
      <Bloc titre="Étiquettes à changer : même pièce, autre repère" entetes={['Portait', 'Devient', 'Désignation', 'Nb']} lignes={etiquettes} />
      <Bloc titre="En trop, si elles sont déjà faites" entetes={ENTETES} lignes={enTrop.map(ligne)} />
      <Bloc
        titre="Boulonnerie"
        entetes={['Désignation', 'Avant', 'Après', 'Écart']}
        lignes={c.pieces.boulonnerie.map((x) => [x.designation, String(x.avant), String(x.apres), `${x.apres > x.avant ? '+' : '−'}${Math.abs(x.apres - x.avant)}`])}
      />
      <Bloc titre="Réglages modifiés" entetes={['Réglage', 'Fiche', 'Avant', 'Après']} lignes={c.parametres.map((x) => [x.libelle, x.rubrique, x.avant, x.apres])} enMots />
      <Bloc
        titre={`Planches à remplacer (${c.planches.inchangees} restent bonnes)`}
        entetes={['N°', 'Planche', 'Statut']}
        lignes={c.planches.planches.map((x) => [x.rang === null ? '—' : String(x.rang), x.titre, STATUTS_PLANCHE[x.statut]])}
      />
    </div>
  );
}

function Bloc({ titre, entetes, lignes, enMots = false }: { titre: string; entetes: readonly string[]; lignes: readonly (readonly string[])[]; enMots?: boolean }): JSX.Element | null {
  if (lignes.length === 0) return null;
  return (
    <section>
      <h3>{titre}</h3>
      <Tableau entetes={entetes} lignes={lignes} enToutesLettres={enMots} />
    </section>
  );
}

/** Aucune diffusion gardée : dire à quoi cela sert, et par où commencer. */
function RienAComparer({ onFichier, echec }: { onFichier: () => void; echec: string }): JSX.Element {
  const allerA = useNavigation((s) => s.allerA);
  return (
    <div className="fiche rien-a-comparer">
      <h3>Que refaire quand le projet change ?</h3>
      <p>
        Au moment d’envoyer les plans, inscrire la diffusion garde une copie du projet tel qu’il part. Cette page dira
        ensuite quelles pièces déjà débitées sont encore bonnes, lesquelles reprendre, lesquelles refaire, et quelles
        planches remplacer.
      </p>
      <p className="ligne-actions">
        <button type="button" className="primaire" onClick={() => allerA('Cartouche et indices')}>
          Inscrire une diffusion
        </button>
        <button type="button" className="plat" onClick={onFichier}>
          Comparer à un fichier…
        </button>
      </p>
      {echec && <p className="avertissement">{echec}</p>}
    </div>
  );
}
