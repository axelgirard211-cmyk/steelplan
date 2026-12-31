import { entraxePotelets } from '../../core/build/secondaire/facades';
import { soubassementTropHaut } from '../../core/build/secondaire/niveaux';
import { riveDeToiture } from '../../core/build/secondaire/pannes';
import { getProfile, ROND_DIAMETERS } from '../../core/catalog/index';
import { maintienDeLaPeau } from '../../core/checks/semelleLibre';
import { systemeEnveloppe, type EnveloppeParams } from '../../core/model/enveloppe';
import type { ProjectParams } from '../../core/model/project';
import type { SpacingMode } from '../../core/model/secondary';
import { versantsDePannes } from '../../core/model/versants';
import { useProjetEffectif, useStructuralModel } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import {
  Bascule,
  ChampChoix,
  ChampNombre,
  ChampNuance,
  ChampProfil,
  FAMILLES_LISSE,
  FAMILLES_PANNE,
  FAMILLES_POTEAU,
} from '../champs';
import { m2parM, mm } from '../format';
import { ReglagesFins } from '../ReglagesFins';
import { useMontre } from '../useMontre';

/**
 * OSSATURE SECONDAIRE, ENTIÈREMENT MODIFIABLE.
 *
 * Pannes, lisses et potelets représentent le plus gros du NOMBRE de pièces d'un
 * hangar — et souvent le tiers du tonnage. Leur profil est donc le premier levier
 * d'économie, et il n'était pas réglable.
 */

const MODES: readonly (readonly [SpacingMode, string])[] = [
  ['entraxe', 'entraxe imposé'],
  ['nombre', 'nombre imposé'],
];

/** L'entraxe posé, versant par versant quand les deux diffèrent. */
function entraxeDesPannes(p: ProjectParams): string {
  const [g, d] = versantsDePannes(p).map((v) => mm(v.entraxe));
  return d === undefined || d === g ? `${g} mm` : `${g} mm à gauche, ${d} mm à droite`;
}

export function SecondaireFiche(): JSX.Element {
  const project = useProjectStore((s) => s.project);
  const edit = useProjectStore((s) => s.edit);
  const montre = useMontre();
  const model = useStructuralModel();
  const effectif = useProjetEffectif();
  const s = project.secondary;

  return (
    <div className="fiche">
      <h3>Ossature secondaire</h3>
      <dl className="paires">
        {/* ---------------- Pannes ---------------- */}
        <dt>Pannes</dt>
        <dd>
          <Bascule
            valeur={s.purlins.enabled}
            onChange={(v) => edit('Pannes', (d) => void (d.secondary.purlins.enabled = v))}
          />
        </dd>
        {s.purlins.enabled && (
          <>
            <dt>— profil</dt>
            <dd>
              <ChampProfil
                valeur={s.purlins.profile}
                familles={FAMILLES_PANNE}
                onChange={(v) => edit('Profil de panne', (d) => void (d.secondary.purlins.profile = v))}
              />
            </dd>
            <dt>— répartition</dt>
            <dd>
              <ChampChoix<SpacingMode>
                valeur={s.purlins.mode}
                options={MODES}
                onChange={(v) =>
                  edit('Répartition des pannes', (d) => void (d.secondary.purlins.mode = v))
                }
              />
            </dd>
            {s.purlins.mode === 'entraxe' ? (
              <>
                <dt>— entraxe demandé</dt>
                <dd>
                  <ChampNombre
                    valeur={s.purlins.spacing}
                    pas={50}
                    min={100}
                    unite="mm"
                    onChange={(v) =>
                      edit('Entraxe des pannes', (d) => void (d.secondary.purlins.spacing = v))
                    }
                  />
                </dd>
              </>
            ) : (
              <>
                <dt>— nombre par versant</dt>
                <dd>
                  <ChampNombre
                    valeur={s.purlins.count}
                    pas={1}
                    min={1}
                    onChange={(v) =>
                      edit('Nombre de pannes', (d) => void (d.secondary.purlins.count = Math.round(v)))
                    }
                  />
                </dd>
              </>
            )}
            {/*
              ⚠ L'entraxe RÉEL, jamais celui demandé : c'est lui qui est coté sur
              les plans, et c'est lui qui sert de longueur de déversement à la
              traverse. L'écart entre les deux se voit ici, pas à la pose.
            */}
            <dt>— entraxe réel obtenu</dt>
            <dd className="derive">{entraxeDesPannes(effectif)}</dd>
            <MaintienParLaPeau
              profil={s.purlins.profile}
              peau={project.enveloppe.couverture}
              saisie={s.purlins.raideurPeau}
              onChange={(v) =>
                edit('Maintien des pannes par la couverture', (d) => void (d.secondary.purlins.raideurPeau = v))
              }
            />
            <ReglagesFins quoi="nuance, débord, sablière, faîtière, liernes">
              <dt>— nuance</dt>
              <dd>
                <ChampNuance
                  valeur={s.purlins.grade}
                  onChange={(v) => edit('Nuance des pannes', (d) => void (d.secondary.purlins.grade = v))}
                />
              </dd>
              <dt>— débord à l’égout</dt>
              <dd>
                <ChampNombre
                  valeur={s.purlins.eaveOverhang}
                  pas={50}
                  min={0}
                  unite="mm"
                  onChange={(v) =>
                    edit('Débord à l’égout', (d) => void (d.secondary.purlins.eaveOverhang = v))
                  }
                />
              </dd>
              <PanneDeRive />
              <dt>— panne sablière</dt>
              <dd>
                <Bascule
                  valeur={s.purlins.eavePurlin}
                  onChange={(v) =>
                    edit('Panne sablière', (d) => void (d.secondary.purlins.eavePurlin = v))
                  }
                />
              </dd>
              <dt>— panne faîtière</dt>
              <dd>
                <Bascule
                  valeur={s.purlins.ridgePurlin}
                  onChange={(v) =>
                    edit('Panne faîtière', (d) => void (d.secondary.purlins.ridgePurlin = v))
                  }
                />
              </dd>
              <dt>— liernes</dt>
              <dd>
                <Bascule
                  valeur={s.purlins.sagBars.enabled}
                  onChange={(v) =>
                    edit('Liernes', (d) => void (d.secondary.purlins.sagBars.enabled = v))
                  }
                />
              </dd>
              {s.purlins.sagBars.enabled && (
                <>
                  <dt>— files de liernes</dt>
                  <dd>
                    <ChampNombre
                      valeur={s.purlins.sagBars.rows}
                      pas={1}
                      min={1}
                      max={3}
                      onChange={(v) =>
                        edit('Files de liernes', (d) => {
                          d.secondary.purlins.sagBars.rows = Math.round(v);
                        })
                      }
                    />
                  </dd>
                  <dt>— diamètre du rond</dt>
                  <dd>
                    <ChampChoix
                      valeur={String(s.purlins.sagBars.diameter)}
                      options={ROND_DIAMETERS.map((d) => [String(d), `${d} mm`] as const)}
                      onChange={(v) =>
                        edit('Diamètre de lierne', (d) => {
                          d.secondary.purlins.sagBars.diameter = Number(v);
                        })
                      }
                    />
                  </dd>
                </>
              )}
              <dt>— surface à peindre</dt>
              <dd className="derive">{m2parM(getProfile(s.purlins.profile).perimeter)} m²/m</dd>
            </ReglagesFins>
          </>
        )}

        {/* ---------------- Lisses ---------------- */}
        <dt>Lisses de bardage</dt>
        <dd>
          <Bascule
            valeur={s.rails.enabled}
            onChange={(v) => edit('Lisses', (d) => void (d.secondary.rails.enabled = v))}
          />
        </dd>
        {s.rails.enabled && (
          <>
            <dt>— profil</dt>
            <dd>
              <ChampProfil
                valeur={s.rails.profile}
                familles={FAMILLES_LISSE}
                onChange={(v) => edit('Profil de lisse', (d) => void (d.secondary.rails.profile = v))}
              />
            </dd>
            <dt>— répartition</dt>
            <dd>
              <ChampChoix<SpacingMode>
                valeur={s.rails.mode}
                options={MODES}
                onChange={(v) =>
                  edit('Répartition des lisses', (d) => void (d.secondary.rails.mode = v))
                }
              />
            </dd>
            {s.rails.mode === 'entraxe' ? (
              <>
                <dt>— entraxe demandé</dt>
                <dd>
                  <ChampNombre
                    valeur={s.rails.spacing}
                    pas={50}
                    min={100}
                    unite="mm"
                    onChange={(v) =>
                      edit('Entraxe des lisses', (d) => void (d.secondary.rails.spacing = v))
                    }
                  />
                </dd>
              </>
            ) : (
              <>
                <dt>— nombre en long pan</dt>
                <dd>
                  <ChampNombre
                    valeur={s.rails.count}
                    pas={1}
                    min={1}
                    onChange={(v) =>
                      edit('Nombre de lisses', (d) => void (d.secondary.rails.count = Math.round(v)))
                    }
                  />
                </dd>
              </>
            )}
            <dt>— entraxe réel obtenu</dt>
            <dd className="derive">{mm(model.spacings.rails)} mm</dd>
            <SoubassementTropHaut />
            <MaintienParLaPeau
              profil={s.rails.profile}
              peau={project.enveloppe.bardage}
              saisie={s.rails.raideurPeau}
              onChange={(v) =>
                edit('Maintien des lisses par le bardage', (d) => void (d.secondary.rails.raideurPeau = v))
              }
            />
            <ReglagesFins quoi="nuance, soubassement, pignons">
              <dt>— nuance</dt>
              <dd>
                <ChampNuance
                  valeur={s.rails.grade}
                  onChange={(v) => edit('Nuance des lisses', (d) => void (d.secondary.rails.grade = v))}
                />
              </dd>
              <dt>— arase du soubassement</dt>
              <dd>
                <ChampNombre
                  valeur={s.rails.sillHeight}
                  pas={100}
                  min={0}
                  unite="mm"
                  onChange={(v) => edit('Soubassement', (d) => void (d.secondary.rails.sillHeight = v))}
                />
              </dd>
              <dt>— lisses sur pignons</dt>
              <dd>
                <Bascule
                  valeur={s.rails.onGables}
                  onChange={(v) => edit('Lisses de pignon', (d) => void (d.secondary.rails.onGables = v))}
                />
              </dd>
            </ReglagesFins>
          </>
        )}

        {/* ---------------- Potelets ---------------- */}
        <dt>Potelets de pignon</dt>
        <dd>
          <Bascule
            valeur={s.gablePosts.enabled}
            onChange={(v) => edit('Potelets', (d) => void (d.secondary.gablePosts.enabled = v))}
          />
        </dd>
        {s.gablePosts.enabled && (
          <>
            <dt>— profil</dt>
            <dd>
              <ChampProfil
                valeur={s.gablePosts.profile}
                familles={FAMILLES_POTEAU}
                onChange={(v) =>
                  edit('Profil de potelet', (d) => void (d.secondary.gablePosts.profile = v))
                }
              />
            </dd>
            <dt>— répartition</dt>
            <dd>
              <ChampChoix<SpacingMode>
                valeur={s.gablePosts.mode}
                options={MODES}
                onChange={(v) =>
                  edit('Répartition des potelets', (d) => void (d.secondary.gablePosts.mode = v))
                }
              />
            </dd>
            {s.gablePosts.mode === 'entraxe' ? (
              <>
                <dt>— entraxe demandé</dt>
                <dd>
                  <ChampNombre
                    valeur={s.gablePosts.spacing}
                    pas={250}
                    min={500}
                    unite="mm"
                    onChange={(v) =>
                      edit('Entraxe des potelets', (d) => void (d.secondary.gablePosts.spacing = v))
                    }
                  />
                </dd>
              </>
            ) : (
              <>
                <dt>— nombre par pignon</dt>
                <dd>
                  <ChampNombre
                    valeur={s.gablePosts.count}
                    pas={1}
                    min={1}
                    onChange={(v) =>
                      edit('Nombre de potelets', (d) => void (d.secondary.gablePosts.count = Math.round(v)))
                    }
                  />
                </dd>
              </>
            )}
            <dt>— entraxe réel obtenu</dt>
            <dd className="derive">{mm(entraxePotelets(effectif))} mm</dd>
            <ReglagesFins quoi={montre('secondary.gablePosts.courseTete') ? 'nuance, course des oblongs' : 'nuance'}>
              <dt>— nuance</dt>
              <dd>
                <ChampNuance
                  valeur={s.gablePosts.grade}
                  onChange={(v) =>
                    edit('Nuance des potelets', (d) => void (d.secondary.gablePosts.grade = v))
                  }
                />
              </dd>
              {montre('secondary.gablePosts.courseTete') && (
                <>
                  <dt>— course des oblongs de tête</dt>
                  <dd>
                    <ChampNombre
                      valeur={s.gablePosts.courseTete}
                      pas={5}
                      min={5}
                      unite="mm"
                      onChange={(v) =>
                        edit('Course de tête des potelets', (d) => void (d.secondary.gablePosts.courseTete = v))
                      }
                    />
                  </dd>
                </>
              )}
            </ReglagesFins>
          </>
        )}
      </dl>
    </div>
  );
}

/**
 * Maintien d'une panne ou d'une lisse formée à froid par la peau qu'elle porte.
 *
 * ⚠ Une panne mince doit l'essentiel de sa tenue sous dépression au bac qui
 * l'empêche de tourner : la même section passe de 0,87 à 1,97 selon qu'on le
 * compte ou non. Le réglage n'apparaît donc que pour un Z ou un C, avec la valeur
 * RETENUE et sa raison : un zéro inexpliqué ferait croire à un oubli.
 */
function MaintienParLaPeau(props: {
  profil: string;
  peau: EnveloppeParams['couverture'] | EnveloppeParams['bardage'];
  saisie: number;
  onChange: (v: number) => void;
}): JSX.Element | null {
  const profil = getProfile(props.profil);
  if (profil.shape !== 'Z' && profil.shape !== 'C') return null;
  const systeme = props.peau.enabled ? systemeEnveloppe(props.peau.systeme) : null;
  const { cd, origine } = maintienDeLaPeau(props.saisie, systeme, Math.min(profil.aile, profil.aile2));
  return (
    <>
      <dt>— raideur du maintien par la peau</dt>
      <dd>
        <ChampNombre valeur={props.saisie} pas={50} min={0} unite="N·m/m/rad" onChange={props.onChange} />
      </dd>
      <dt>— maintien retenu</dt>
      <dd className="derive">
        {cd > 0 ? `${mm(cd)} N·m/m/rad` : 'aucun'} ({origine})
      </dd>
    </>
  );
}

/** La première lisse se pose sur l'arase du soubassement : trop haute, elle tombe dans la tête des poteaux. */
function SoubassementTropHaut(): JSX.Element | null {
  const limite = soubassementTropHaut(useProjetEffectif());
  if (limite === null) return null;
  return (
    <>
      <dt>— soubassement trop haut</dt>
      <dd className="alerte">{mm(limite)}&nbsp;mm au plus : la première lisse rencontre la tête des poteaux</dd>
    </>
  );
}

/** Où se pose la panne de rive : le débord demandé est un maximum, le bardage décide du reste. */
function PanneDeRive(): JSX.Element | null {
  const { panne, place, devantDes } = riveDeToiture(useProjetEffectif());
  if (place === 'aucune') return null;
  const ou = {
    demandee: `à ${mm(panne)} mm de l’axe du poteau`,
    logee: `à ${mm(panne)} mm, derrière le bardage`,
    devant: `à ${mm(panne)} mm, devant le bardage`,
    serree: 'aucune, la place manque',
  }[place];
  const suite =
    place === 'logee' && devantDes !== null
      ? ` ; devant lui dès ${mm(devantDes)} mm de débord`
      : place === 'devant'
        ? ', à découper au droit de chaque console'
        : '';
  return (
    <>
      <dt>— panne de rive</dt>
      <dd className="derive">
        {ou}
        {suite}
      </dd>
    </>
  );
}
