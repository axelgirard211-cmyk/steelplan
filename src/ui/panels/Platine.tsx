import { getProfile } from '../../core/catalog/index';
import {
  BOLT_DIAMETERS,
  entraxeSurSemelle,
  holeDiameter,
  minEdgeDistance,
  minGauge,
  minPitch,
  type BoltClass,
  type BoltDiameter,
  type BoltSpec,
} from '../../core/model/connections';
import type { SoudureSemelles } from '../../core/geometry/weld';
import { useProjectStore } from '../../state/store';
import { ChampChoix, ChampNombre, libellerAvec } from '../champs';
import { dim } from '../format';
import { useMontre } from '../useMontre';

const DIAMETRE = libellerAvec('diamètre');
const CLASSE = libellerAvec('classe');

/** Une platine d'about. Au genou, au faîtage ou au joint, elles se règlent pareil : une seule définition. */
export function Platine({ titre, cle }: { titre: string; cle: 'rafterToColumn' | 'ridge' | 'splice' }): JSX.Element | null {
  const project = useProjectStore((s) => s.project);
  const edit = useProjectStore((s) => s.edit);
  const montre = useMontre();
  const e = project.connections[cle];
  // Au genou, les boulons serrent aussi la semelle du poteau : leur rondelle doit
  // y trouver le plat, hors du congé de l'âme.
  const poteau = getProfile(project.frame.columnProfile);
  const surSemelle = cle === 'rafterToColumn' && poteau.shape === 'I' ? entraxeSurSemelle(poteau, e.bolt) : 0;
  const entraxeMini = Math.max(Math.ceil(minGauge(e.bolt)), surSemelle);
  if (!montre(`connections.${cle}.thickness`)) return null;

  return (
    <>
      <dt>
        <strong>{titre}</strong>
      </dt>
      <dd />
      <dt>— épaisseur</dt>
      <dd>
        <ChampNombre
          valeur={e.thickness}
          pas={5}
          min={8}
          unite="mm"
          onChange={(v) => edit(`Épaisseur ${titre}`, (d) => void (d.connections[cle].thickness = v))}
        />
      </dd>
      <dt>— soudure des semelles</dt>
      <dd>
        <ChampChoix<SoudureSemelles>
          valeur={e.soudureSemelles}
          options={[
            ['angle', 'cordons d’angle'],
            ['pleine-penetration', 'pleine pénétration'],
          ]}
          onChange={(v) => edit(`Soudure ${titre}`, (d) => void (d.connections[cle].soudureSemelles = v))}
        />
      </dd>
      <ChoixBoulon
        libelle="— boulons"
        valeur={e.bolt}
        onChange={(b) => edit(`Boulon ${titre}`, (d) => void (d.connections[cle].bolt = b))}
      />
      <dt>— perçage</dt>
      <dd className="derive">Ø{dim(holeDiameter(e.bolt))} mm</dd>
      <dt>— rangées × files</dt>
      <dd>
        <ChampNombre
          valeur={e.rows}
          pas={1}
          min={2}
          largeur={56}
          onChange={(v) =>
            edit(`Rangées ${titre}`, (d) => void (d.connections[cle].rows = Math.round(v)))
          }
        />
        {' × '}
        <ChampNombre
          valeur={e.cols}
          pas={2}
          min={2}
          largeur={56}
          onChange={(v) =>
            edit(`Files ${titre}`, (d) => void (d.connections[cle].cols = Math.round(v)))
          }
        />
      </dd>
      <dt>— pince</dt>
      <dd>
        <ChampNombre
          valeur={e.edgeDistance}
          pas={5}
          min={10}
          unite="mm"
          onChange={(v) => edit(`Pince ${titre}`, (d) => void (d.connections[cle].edgeDistance = v))}
        />
        <span className="derive"> (mini {dim(Math.ceil(minEdgeDistance(e.bolt)))})</span>
      </dd>
      <dt>— entraxe de files</dt>
      <dd>
        <ChampNombre
          valeur={e.gauge}
          pas={5}
          min={20}
          unite="mm"
          onChange={(v) => edit(`Entraxe ${titre}`, (d) => void (d.connections[cle].gauge = v))}
        />
        <span className="derive"> (mini {dim(entraxeMini)})</span>
      </dd>
      <dt>— débord</dt>
      <dd>
        <ChampNombre
          valeur={e.overhang}
          pas={5}
          min={0}
          unite="mm"
          onChange={(v) => edit(`Débord ${titre}`, (d) => void (d.connections[cle].overhang = v))}
        />
      </dd>
      <dt>— entraxe mini p1</dt>
      <dd className="derive">{dim(Math.ceil(minPitch(e.bolt)))} mm</dd>
    </>
  );
}

/** Diamètre et classe : les deux vont ensemble, jamais l'un sans l'autre. */
export function ChoixBoulon({
  libelle,
  valeur,
  onChange,
}: {
  libelle: string;
  valeur: BoltSpec;
  onChange: (b: BoltSpec) => void;
}): JSX.Element {
  return (
    <>
      <dt>{libelle}</dt>
      <dd>
        M
        <select
          ref={DIAMETRE}
          value={valeur.d}
          onChange={(e) => onChange({ ...valeur, d: Number(e.target.value) as BoltDiameter })}
        >
          {BOLT_DIAMETERS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>{' '}
        <select
          ref={CLASSE}
          value={valeur.cls}
          onChange={(e) => onChange({ ...valeur, cls: e.target.value as BoltClass })}
        >
          <option value="8.8">8.8</option>
          <option value="10.9">10.9</option>
        </select>
      </dd>
    </>
  );
}
