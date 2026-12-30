import { getProfile } from '../../core/catalog/index';
import { longueurDEchantignolle } from '../../core/model/attacheDePanne';
import { CLASSES_TIGE, DIAMETRES_DE_TIGE, FCK, type ClasseBeton, type ClasseTige } from '../../core/model/connections';
import { useProjetEffectif } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import { Bascule, ChampChoix, ChampNombre, ChampProfil } from '../champs';
import { dim, mm } from '../format';
import { useMontre } from '../useMontre';
import { JointDeTraverse } from './JointDeTraverse';
import { ChoixBoulon, Platine } from './Platine';

const BETONS = Object.keys(FCK) as ClasseBeton[];

/**
 * ASSEMBLAGES.
 *
 * ⚠ Ces valeurs commandent directement les plans d'atelier : le nombre de
 * rangées fixe la hauteur de la platine, la pince fixe la position du premier
 * trou, le diamètre fixe le perçage. Elles étaient en lecture seule alors que
 * SteelPlan édite des plans de fabrication complets — on fabriquait sur des
 * assemblages qu'on ne pouvait pas régler.
 *
 * Les minima EN 1993-1-8 sont affichés à côté de chaque valeur saisie. La
 * validation les fait respecter, mais les voir pendant la saisie évite d'avoir à
 * corriger après coup.
 */

export function AssemblagesFiche(): JSX.Element {
  const project = useProjectStore((s) => s.project);
  const edit = useProjectStore((s) => s.edit);
  const montre = useMontre();
  const c = project.connections;
  const cb = c.columnBase;
  const traverse = getProfile(project.frame.rafterProfile);
  const tfTraverse = 'tf' in traverse ? traverse.tf : 0;
  const echantignolle = longueurDEchantignolle(useProjetEffectif());

  return (
    <div className="fiche">
      <h3>Assemblages</h3>
      <dl className="paires">
        <Platine titre="Platine traverse–poteau" cle="rafterToColumn" />

        {/* ---------------- Raidisseurs du poteau ---------------- */}
        {montre('connections.raidisseurs.bas') && (
          <>
            <dt>
              <strong>Raidisseurs du poteau</strong>
            </dt>
            <dd />
            <dt>— plat de fermeture en tête</dt>
            <dd>
              {montre('connections.raidisseurs.haut') ? (
                <Bascule
                  valeur={c.raidisseurs.haut}
                  onChange={(v) => edit('Plat de fermeture en tête', (d) => void (d.connections.raidisseurs.haut = v))}
                />
              ) : (
                <span className="derive">soudé : la première panne s’y pose</span>
              )}
            </dd>
            <dt>— au pied du jarret</dt>
            <dd>
              <Bascule
                valeur={c.raidisseurs.bas}
                onChange={(v) => edit('Raidisseurs au pied du jarret', (d) => void (d.connections.raidisseurs.bas = v))}
              />
            </dd>
          </>
        )}
        {montre('connections.raidisseurs.epaisseur') && (
          <>
            <dt>— épaisseur</dt>
            <dd>
              <ChampNombre
                valeur={c.raidisseurs.epaisseur}
                pas={1}
                min={5}
                unite="mm"
                onChange={(v) => edit('Épaisseur des raidisseurs', (d) => void (d.connections.raidisseurs.epaisseur = v))}
              />
              <span className="derive"> (semelle de la traverse : {dim(tfTraverse)})</span>
            </dd>
          </>
        )}
        <Platine titre="Platine de faîtage" cle="ridge" />
        <JointDeTraverse />

        {/* ---------------- Pied de poteau ---------------- */}
        <dt>
          <strong>Pied de poteau</strong>
        </dt>
        <dd />
        <dt>— platine</dt>
        <dd>
          <ChampNombre
            valeur={cb.length}
            pas={10}
            min={100}
            largeur={70}
            onChange={(v) => edit('Longueur platine de pied', (d) => void (d.connections.columnBase.length = v))}
          />
          {' × '}
          <ChampNombre
            valeur={cb.width}
            pas={10}
            min={100}
            largeur={70}
            onChange={(v) => edit('Largeur platine de pied', (d) => void (d.connections.columnBase.width = v))}
          />
          {' × '}
          <ChampNombre
            valeur={cb.thickness}
            pas={5}
            min={8}
            largeur={56}
            unite="mm"
            onChange={(v) =>
              edit('Épaisseur platine de pied', (d) => void (d.connections.columnBase.thickness = v))
            }
          />
        </dd>
        <dt>— tiges d’ancrage</dt>
        <dd>
          <ChampNombre
            valeur={cb.anchorCount}
            pas={2}
            min={2}
            largeur={56}
            onChange={(v) =>
              edit('Nombre de tiges', (d) => {
                d.connections.columnBase.anchorCount = Math.round(v);
              })
            }
          />
          {' × '}
          <ChampChoix<string>
            valeur={String(cb.anchorDiameter)}
            // Un diamètre lu dans un ancien fichier et qui ne se vend pas se montre quand même : la validation dit par quoi le remplacer.
            options={[...new Set([...DIAMETRES_DE_TIGE, cb.anchorDiameter])].sort((a, b) => a - b).map((d) => [String(d), `M${d}`] as const)}
            onChange={(v) => edit('Diamètre des tiges', (d) => void (d.connections.columnBase.anchorDiameter = Number(v)))}
          />
        </dd>
        <dt>— classe des tiges</dt>
        <dd>
          <ChampChoix<ClasseTige>
            valeur={cb.anchorClass}
            options={CLASSES_TIGE.map((c) => [c, c] as const)}
            onChange={(v) => edit('Classe des tiges', (d) => void (d.connections.columnBase.anchorClass = v))}
          />
        </dd>
        <dt>— scellement</dt>
        <dd>
          <ChampNombre
            valeur={cb.anchorEmbedment}
            pas={25}
            min={50}
            unite="mm"
            onChange={(v) =>
              edit('Longueur de scellement', (d) => void (d.connections.columnBase.anchorEmbedment = v))
            }
          />
        </dd>
        <dt>— béton de la fondation</dt>
        <dd>
          <ChampChoix<ClasseBeton>
            valeur={cb.concrete}
            options={BETONS.map((b) => [b, b] as const)}
            onChange={(v) => edit('Béton de la fondation', (d) => void (d.connections.columnBase.concrete = v))}
          />
        </dd>
        <dt>— mortier de calage</dt>
        <dd>
          <ChampNombre
            valeur={cb.groutThickness}
            pas={5}
            min={0}
            unite="mm"
            onChange={(v) =>
              edit('Mortier de calage', (d) => void (d.connections.columnBase.groutThickness = v))
            }
          />
        </dd>
        <dt>— bêche de cisaillement</dt>
        <dd>
          <Bascule
            valeur={cb.shearKey}
            onChange={(v) => edit('Bêche', (d) => void (d.connections.columnBase.shearKey = v))}
          />
        </dd>

        {/* ---------------- Goussets : contreventements, et ferme ---------------- */}
        <dt>
          <strong>Goussets</strong>
        </dt>
        <dd />
        <dt>— épaisseur</dt>
        <dd>
          <ChampNombre
            valeur={c.gusset.thickness}
            pas={2}
            min={4}
            unite="mm"
            onChange={(v) => edit('Épaisseur de gousset', (d) => void (d.connections.gusset.thickness = v))}
          />
        </dd>
        <ChoixBoulon
          libelle="— boulons"
          valeur={c.gusset.bolt}
          onChange={(b) => edit('Boulon de gousset', (d) => void (d.connections.gusset.bolt = b))}
        />
        {montre('connections.gusset.edgeMargin') && (
          <>
            <dt>— marge de tôle</dt>
            <dd>
              <ChampNombre
                valeur={c.gusset.edgeMargin}
                pas={5}
                min={10}
                unite="mm"
                onChange={(v) => edit('Marge de gousset', (d) => void (d.connections.gusset.edgeMargin = v))}
              />
            </dd>
          </>
        )}

        {/* ---------------- Attaches secondaires ---------------- */}
        <dt>
          <strong>Attaches secondaires</strong>
        </dt>
        <dd />
        <ChoixBoulon
          libelle="— boulonnerie"
          valeur={c.secondaryBolt}
          onChange={(b) => edit('Boulon secondaire', (d) => void (d.connections.secondaryBolt = b))}
        />
        {montre('connections.purlinCleat.enabled') && (
          <>
            <dt>— échantignolles</dt>
            <dd>
              <Bascule
                valeur={c.purlinCleat.enabled}
                onChange={(v) => edit('Échantignolles', (d) => void (d.connections.purlinCleat.enabled = v))}
              />
            </dd>
          </>
        )}
        {montre('connections.purlinCleat.profile') && (
          <>
            <dt>— cornière</dt>
            <dd>
              <ChampProfil
                valeur={c.purlinCleat.profile}
                familles={['L', 'LI']}
                onChange={(v) =>
                  edit('Cornière d’attache', (d) => void (d.connections.purlinCleat.profile = v))
                }
              />
            </dd>
            <dt>— longueur</dt>
            <dd>
              <ChampNombre
                valeur={c.purlinCleat.length}
                pas={10}
                min={40}
                unite="mm"
                onChange={(v) =>
                  edit('Longueur d’échantignolle', (d) => void (d.connections.purlinCleat.length = v))
                }
              />
              {/* ⚠ Une panne en U se boulonne en ligne : la cornière s'allonge d'elle-même pour ses quatre boulons. */}
              {echantignolle > c.purlinCleat.length && (
                <span className="derive"> posée à {mm(echantignolle)} mm, pour tenir ses boulons</span>
              )}
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}
