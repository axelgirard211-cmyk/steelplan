import { useId, useState } from 'react';
import {
  AVERTISSEMENT,
  RATIO_LABELS,
  direSansAppui,
  enumerer,
  horsDomaineSecondOrdre,
  resumerVerifications,
  type CheckLine,
} from '../../core/checks/types';
import { AssemblagesVerif } from './AssemblagesVerif';
import { DimensionnementFiche } from './DimensionnementFiche';
import { Taux } from './Taux';
import { useChecksReport } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import { useNavigation } from '../../state/navigation';
import { chargesClimatiques } from '../../core/climat/index';
import { enPhrase, num } from '../format';
import { modifierEn3d } from '../edition/modifier';
import { titreDuVerdict } from '../verdict';

/**
 * VÉRIFICATIONS EUROCODE 3.
 *
 * ⚠ L'avertissement de pré-dimensionnement est affiché en tête, en permanence, et
 * non replié dans un panneau annexe. Les hypothèses le suivent immédiatement : un
 * taux de travail lu sans elles n'est pas une information, c'est un chiffre.
 */
export function VerificationsPanel(): JSX.Element {
  const rapport = useChecksReport();
  const project = useProjectStore((s) => s.project);
  const chargement = useProjectStore((s) => s.chargement);
  const allerA = useNavigation((s) => s.allerA);
  // Site en Eurocode : neige et vent viennent de lui, les champs saisis sont ignorés.
  const climat = project.site.mode === 'eurocode' ? chargesClimatiques(project).valeurs : null;
  const [detail, setDetail] = useState<string | null>(null);

  const conforme = rapport.nonVerifies === 0;
  const taux = rapport.lines.length > 0 ? num(rapport.maxRatio, 2) : '—';
  const tauxAssemblages = Math.max(0, ...rapport.assemblages.map((a) => a.ratio));
  const assemblagesKo = rapport.assemblages.filter((a) => a.ratio > 1).length;
  const aReprendre = rapport.nonVerifies + assemblagesKo;
  // Ossature sous αcr = 3 : aucun taux n'y vaut vérification, le verdict le dit d'abord.
  const horsDomaine = horsDomaineSecondOrdre(rapport);
  const resume = resumerVerifications(rapport);
  const { tombent, sansAppui, sansTaux } = resume;
  /** Ce que la main a laissé sans rien pour le tenir : c'est là qu'il faut aller, aucun profil n'y change rien. */
  const aTenir = [...rapport.parPiece].flatMap(([id, r]) => (!r.ligne && r.tombe ? [id] : []));
  // Pièces posées à la main que rien ne vérifie : le verdict des autres ne les couvre pas.
  const aLaMain = rapport.nonVerifiables.filter((x) => x.retouche).length;
  const l = project.loads.loads;
  const f = project.loads.deflection;

  return (
    <section className="panneau large">
      {/*
        * ⚠ Le VERDICT d'abord. La page s'ouvrait sur des champs de charges — les
        * mêmes que ceux du projet — et la réponse à la seule question qu'on vient
        * poser ici, « ça tient ? », attendait trois fiches plus bas.
        */}
      <div className={`verdict ${aReprendre + rapport.horsCalcul.length + sansAppui > 0 || horsDomaine ? 'ko' : sansTaux ? '' : 'ok'}`} role="status">
        <div>
          <div className="verdict-titre">{titreDuVerdict(resume, rapport.nonVerifiables.length > 0)}</div>
          {rapport.horsCalcul.map((x) => (
            <div key={x.raison} className="verdict-detail">
              {enPhrase(x.raison)} Ses pièces n’ont pas de taux.
            </div>
          ))}
          {sansAppui > 0 && (
            <div className="verdict-detail">
              {tombent > 0 ? direSansAppui(sansAppui) : 'Un bout, ou les deux, dans le vide'} : {enumerer(rapport.sansAppui.map((x) => x.mark))}.{' '}
              {sansAppui === 1 ? 'Rendez-lui un appui, ou effacez-la.' : 'Rendez-leur un appui, ou effacez-les.'}
            </div>
          )}
          {horsDomaine ? <div className="verdict-detail">{horsDomaine}</div> : null}
          {!sansTaux && (
            <div className="verdict-detail">
              Barres : taux maximal {taux}
              {rapport.nonVerifies > 0 ? ` — ${rapport.nonVerifies} au-delà de 1,00` : ''} · Assemblages :{' '}
              {num(tauxAssemblages, 2)}
              {assemblagesKo > 0 ? ` — ${assemblagesKo} au-delà de 1,00` : ''} · {rapport.combinations.length} combinaisons
            </div>
          )}
          {aLaMain > 0 && (
            <div className="verdict-detail">
              {aLaMain === 1 ? 'Un repère modifié à la main n’est pas vérifié' : `${aLaMain} repères modifiés à la main ne sont pas vérifiés`} : <a href="#pieces-non-verifiees">voir pourquoi</a>.
            </div>
          )}
        </div>
        {aTenir.length > 0 && (
          <button type="button" className="primaire" onClick={() => void modifierEn3d(aTenir)}>
            {aTenir.length === 1 ? 'La montrer en 3D' : 'Les montrer en 3D'}
          </button>
        )}
        {aTenir.length === 0 && aReprendre > 0 && (
          <button type="button" className="primaire" onClick={() => document.getElementById('dimensionnement')?.scrollIntoView({ behavior: 'smooth' })}>
            Dimensionner automatiquement
          </button>
        )}
      </div>
      <p className="avertissement fort">{AVERTISSEMENT}</p>

      <div className="grille-fiches">
        <div className="fiche">
          <h3>Synthèse</h3>
          <dl className="paires">
            <dt>Taux de travail maximal</dt>
            <dd className={conforme ? '' : 'alerte'}>{taux}</dd>
            <dt>Repères dépassant 1,00</dt>
            <dd className={conforme ? '' : 'alerte'}>{rapport.nonVerifies}</dd>
            <dt>Repères vérifiés</dt>
            <dd>{rapport.lines.length}</dd>
            <dt>Non vérifiés</dt>
            <dd>
              {/*
                * ⚠ Le compteur RENVOIE à la liste qui l'explique. Affiché seul en
                * tête de page, « 3 non vérifiés » inquiétait sans rien dire ; la
                * raison de chaque exclusion n'apparaissait qu'en bas, après tout
                * le tableau des repères, là où personne ne la cherchait.
                */}
              {rapport.nonVerifiables.length > 0 ? (
                <a href="#pieces-non-verifiees" title="Voir pourquoi">
                  {rapport.nonVerifiables.length}
                </a>
              ) : (
                0
              )}
            </dd>
            <dt>Combinaisons examinées</dt>
            <dd>{rapport.combinations.length}</dd>
            <dt>Durée du calcul</dt>
            <dd>{num(rapport.ms, 0)} ms</dd>
          </dl>
        </div>

        {/*
          * Les hypothèses en RÉSUMÉ : elles se règlent dans le projet, une seule
          * fois. Deux jeux de champs pour les mêmes charges, c'était deux endroits
          * où se demander lequel comptait.
          */}
        <div className="fiche">
          <h3>Hypothèses</h3>
          <dl className="paires">
            <dt>Permanent couverture</dt>
            <dd>{num(l.permanent, 2)} kN/m²</dd>
            <dt>Exploitation</dt>
            <dd>{num(l.exploitation, 2)} kN/m²</dd>
            <dt>Neige</dt>
            <dd className={climat ? 'derive' : ''}>{num(climat?.neige ?? l.neige, 2)} kN/m²{climat ? ' — du site' : ''}</dd>
            <dt>Vent</dt>
            <dd className={climat ? 'derive' : ''}>{climat ? 'par zones — du site' : `${num(l.ventPression, 2)} / ${num(l.ventDepression, 2)} kN/m²`}</dd>
            <dt>Flèches</dt>
            <dd>
              L/{f.rafter} · H/{f.columnDrift}
            </dd>
            <dt>Coefficients</dt>
            <dd>
              γG {num(project.loads.factors.gammaG, 2)} · γQ {num(project.loads.factors.gammaQ, 2)}
            </dd>
          </dl>
          <div className="barre-outils" style={{ marginTop: 10, marginBottom: 0 }}>
            <button type="button" className="plat" onClick={() => allerA('Charges et critères')}>
              Modifier les charges
            </button>
            <button type="button" className="plat" onClick={() => allerA('Site et charges climatiques')}>
              Site
            </button>
          </div>
        </div>

        <div id="dimensionnement" className="sur-deux">
          {/* Un autre projet ouvert : la proposition n'est plus la sienne, la fiche repart à neuf. */}
          <DimensionnementFiche key={chargement} />
        </div>
      </div>

      <AssemblagesVerif />

      <h3>Vérification par repère</h3>
      <div className="tableau-defilant">
        <table className="nomenclature">
          <thead>
            <tr>
              <th>Rep.</th>
              <th>Profil</th>
              <th>Nuance</th>
              <th className="nombre">Cl.</th>
              <th className="nombre grandeur">N (kN)</th>
              <th className="nombre grandeur">My (kN·m)</th>
              <th className="nombre grandeur">Mz (kN·m)</th>
              <th className="nombre grandeur">V (kN)</th>
              <th className="nombre">Section</th>
              <th className="nombre">Cis.</th>
              <th className="nombre">Flamb.</th>
              <th className="nombre">Stab. N+M</th>
              <th className="nombre">Flèche</th>
              <th className="nombre">Élanc.</th>
              <th className="nombre">Taux</th>
              <th>Gouverné par</th>
            </tr>
          </thead>
          <tbody>
            {rapport.lines.map((l) => (
              <Ligne
                key={l.mark}
                l={l}
                ouvert={detail === l.mark}
                onToggle={() => setDetail(detail === l.mark ? null : l.mark)}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="grille-fiches">
        {rapport.nonVerifiables.length > 0 && (
          <div className="fiche" id="pieces-non-verifiees">
            <h3>Pièces non vérifiées</h3>
            <ul className="liste-hypotheses">
              {rapport.nonVerifiables.map((x) => (
                <li key={x.mark}>
                  <strong>{x.mark}</strong> — {x.raison}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="fiche">
          <h3>Combinaisons examinées</h3>
          <ul className="liste-hypotheses">
            {rapport.combinations.map((c) => (
              <li key={c.id}>
                <strong>{c.id}</strong> — {c.label}
                {c.windDirection < 0 && !c.vent ? ' (vent en sens inverse)' : ''}
              </li>
            ))}
          </ul>
        </div>

        <div className="fiche sur-deux">
          <h3>Hypothèses de calcul</h3>
          <ul className="liste-hypotheses">
            {rapport.hypotheses.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function Ligne({
  l,
  ouvert,
  onToggle,
}: {
  l: CheckLine;
  ouvert: boolean;
  onToggle: () => void;
}): JSX.Element {
  const idDetail = useId();
  return (
    <>
      {/*
        * Le clic sur toute la ligne reste (cible large à la souris), mais un <tr>
        * ne reçoit ni le focus ni Entrée : le vrai déclencheur est le bouton de
        * la première cellule, seul à porter l'état ouvert/fermé.
        */}
      <tr onClick={onToggle} className={l.ratio > 1 ? 'depliable depasse' : 'depliable'}>
        <td>
          <button
            type="button"
            className="depli"
            aria-expanded={ouvert}
            aria-controls={ouvert ? idDetail : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >
            <span aria-hidden="true">{ouvert ? '▾' : '▸'}</span> {l.mark}
          </button>
          {/*
            * ⚠ Les avertissements ne se lisent qu'en ouvrant la ligne. Sans ce
            * repère, rien ne disait qu'une ligne en portait : la mention « flexion
            * latérale de la semelle libre non calculée » restait cachée derrière
            * un clic que personne n'avait de raison de faire.
            */}
          {l.avertissements.length > 0 ? (
            <span
              className="marque-avertissement"
              title={`${l.avertissements.length} avertissement(s) — cliquer la ligne pour les lire`}
            >
              {/* aria-label est ignoré sur un span sans rôle : le texte caché parle à sa place. */}
              <span aria-hidden="true"> ⚠</span>
              <span className="visually-hidden">
                {' '}
                ({l.avertissements.length} avertissement(s))
              </span>
            </span>
          ) : null}
        </td>
        <td>{l.profileId}</td>
        <td>{l.grade}</td>
        <td className="nombre">{l.cls}</td>
        <td className="nombre">{num(l.nEd, 0)}</td>
        <td className="nombre">{num(l.myEd, 1)}</td>
        <td className="nombre">{num(l.mzEd, 2)}</td>
        <td className="nombre">{num(l.vEd, 0)}</td>
        <TauxPartiel v={l.ratios.section} />
        <TauxPartiel v={l.ratios.cisaillement} />
        <TauxPartiel v={l.ratios.flambement} />
        <TauxPartiel v={l.ratios.stabilite} />
        <TauxPartiel v={l.ratios.fleche} />
        <TauxPartiel v={l.ratios.elancement} />
        <td className="nombre">
          <Taux v={l.ratio} />
        </td>
        <td>{RATIO_LABELS[l.gouverne]}</td>
      </tr>
      {ouvert ? (
        <tr className="detail" id={idDetail}>
          <td colSpan={16}>
            <div className="detail-verif">
              <span>Combinaison : {l.combinaison}</span>
              <span>
                Longueurs de flambement : dans le plan {num(l.lcrY, 0)} mm, hors plan{' '}
                {num(l.lcrZ, 0)} mm
              </span>
              {l.fleche ? (
                <span>
                  Flèche : {num(l.fleche.valeur, 1)} mm pour {num(l.fleche.limite, 1)} mm admis
                </span>
              ) : null}
              {l.avertissements.map((a) => (
                <span key={a} className="alerte">
                  ⚠ {a}
                </span>
              ))}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** Un des taux de la ligne, grisé quand la vérification ne s'applique pas. */
function TauxPartiel({ v }: { v: number }): JSX.Element {
  if (v <= 0) return <td className="nombre sansobjet">—</td>;
  return <td className={v > 1 ? 'nombre au-dela' : 'nombre'}>{num(v, 2)}</td>;
}
