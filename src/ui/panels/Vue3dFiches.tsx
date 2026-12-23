import { hauteurDuPan, type PanneauEnveloppe } from '../../core/build/enveloppe';
import { getProfile } from '../../core/catalog/index';
import { designationDeTrou, type DrilledPart } from '../../core/geometry/holes';
import { LIBELLE_TOLE, type Haunch, type Plate } from '../../core/build/types';
import { haunchMassKg, plateMassKg } from '../../core/build/buildProject';
import { auMetre, implantation, originesDe } from '../../core/edition3d/implantation';
import { phraseDeCoupe, phraseDesRives } from '../../core/geometry/coupe';
import {
  cutLengths,
  memberMassKg,
  memberPaintM2,
  type Member,
} from '../../core/geometry/member';
import { RATIO_LABELS, resultatDe } from '../../core/checks/types';
import { systemeEnveloppe, type EnveloppeParams } from '../../core/model/enveloppe';
import { ratioColor, ROLE_LABELS } from '../../render3d/colorMaps';
import { useChecksReport } from '../../state/derived';
import { cm4, kg, mm, num } from '../format';
import { VoirEn2d } from '../edition/VoirEn2d';

/**
 * FICHES DE LA PIÈCE SÉLECTIONNÉE en vue 3D : barre, tôle ou jarret.
 *
 * Ce qu'on lit en cliquant une pièce, c'est sa FICHE DE DÉBIT — profil,
 * longueurs, coupes, masse — tirée des mêmes fonctions que les plans de débit.
 * Elle ne recalcule rien : une valeur différente ici et sur le plan serait une
 * valeur fausse à l'un des deux endroits.
 */

const PARTIE: Readonly<Record<DrilledPart, string>> = { 'semelle-sup': 'semelle sup.', 'semelle-inf': 'semelle inf.', ame: 'âme', aile: 'aile', plat: 'plat' };

export function FicheBarre({ m }: { m: Member }): JSX.Element {
  const p = getProfile(m.profileId);
  const l = cutLengths(m);
  const rives = phraseDesRives(l);
  return (
    <div className="fiche">
      <h3>
        Repère {m.assemblage || m.mark} — {ROLE_LABELS[m.role]}
      </h3>
      <dl className="paires">
        <dt>Position</dt>
        <dd>{m.position}</dd>
        {/* Le repère peint (assemblage) et celui de la barre à débiter ne
            coïncident pas toujours : une pièce soudée porte celui de son porteur. */}
        {(m.assemblage !== m.mark || m.porteur !== null) && (
          <>
            <dt>Pièce de débit</dt>
            <dd>
              {m.mark}
              {m.porteur !== null ? ' — soudée en atelier sur son porteur' : ''}
            </dd>
          </>
        )}
        <dt>Profil</dt>
        <dd>{p.id}</dd>
        <dt>Nuance</dt>
        <dd>{m.grade}</dd>
        <dt>Longueur hors tout</dt>
        <dd className="derive">
          {mm(l.horsTout)} mm{rives && ` — ${rives}`}
        </dd>
        <dt>Coupe d’origine</dt>
        <dd className="derive">{phraseDeCoupe(m, 'start')}</dd>
        <dt>Coupe d’extrémité</dt>
        <dd className="derive">{phraseDeCoupe(m, 'end')}</dd>
        <dt>Masse</dt>
        <dd className="derive">{kg(memberMassKg(m))} kg</dd>
        <dt>Surface à peindre</dt>
        <dd className="derive">{num(memberPaintM2(m), 2)} m²</dd>
        <dt>Inertie Iy</dt>
        <dd>{cm4(p.Iy)} cm⁴</dd>
      </dl>
      <TauxDeLaPiece m={m} />
      {m.holes.length > 0 && (
        <>
          <h3 style={{ marginTop: 14 }}>Perçages ({m.holes.length})</h3>
          <table className="legende">
            <thead>
              <tr>
                <td className="nom">Depuis l’about</td>
                <td>Dans</td>
                <td className="nombre">Depuis {originesDe(m)[1]}</td>
                <td className="nombre">Ø</td>
              </tr>
            </thead>
            <tbody>
              {m.holes.map((t, k) => {
                const { a, b } = implantation(m, k);
                return (
                  <tr key={k}>
                    <td className="nom derive">{mm(a)} mm</td>
                    <td>{PARTIE[t.part]}</td>
                    <td className="nombre">{num(b, 1)}</td>
                    <td className="nombre">{num(t.d, 1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}

      {m.notches.length > 0 && (
        <>
          <h3 style={{ marginTop: 14 }}>Grugeages ({m.notches.length})</h3>
          <table className="legende">
            <tbody>
              {m.notches.map((n, k) => (
                <tr key={k}>
                  <td className="nom">{n.side === 'sup' ? 'semelle sup.' : n.side === 'inf' ? 'semelle inf.' : n.side}</td>
                  <td className="nombre derive">
                    {mm(auMetre(m, n.s0))} → {mm(auMetre(m, n.s1))}
                  </td>
                  <td className="nombre">−{num(n.depth, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note" style={{ margin: '4px 0 0' }}>{m.notches[0]?.reason}</p>
        </>
      )}

      <h3 style={{ marginTop: 14 }}>Points de travail</h3>
      <dl className="paires">
        <dt>Origine</dt>
        <dd className="derive">
          {mm(m.start.x)} / {mm(m.start.y)} / {mm(m.start.z)}
        </dd>
        <dt>Extrémité</dt>
        <dd className="derive">
          {mm(m.end.x)} / {mm(m.end.y)} / {mm(m.end.z)}
        </dd>
      </dl>
      <VoirEn2d debit={m.mark} assemblage={m.assemblage} />
    </div>
  );
}

/**
 * Taux de travail de la pièce, tel que le colore la vue 3D.
 *
 * ⚠ La couleur seule ne suffit pas : entre 0,94 et 0,96 elle change de bande,
 * et c'est le chiffre, avec le critère qui gouverne, qui décide si l'on garde
 * le profil. Une pièce sans ligne est dite non vérifiée — jamais laissée muette.
 */
function TauxDeLaPiece({ m }: { m: Member }): JSX.Element {
  const { ligne, raison } = resultatDe(useChecksReport(), m);
  return (
    <>
      <h3 style={{ marginTop: 14 }}>Vérification</h3>
      <dl className="paires">
        <dt>Taux de travail</dt>
        <dd>
          <span
            className="pastille"
            style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 6, background: `#${ratioColor(ligne?.ratio).toString(16).padStart(6, '0')}` }}
          />
          {ligne ? <strong>{num(ligne.ratio, 2)}</strong> : 'non vérifié'}
        </dd>
        {ligne && (
          <>
            <dt>Critère qui gouverne</dt>
            <dd>{RATIO_LABELS[ligne.gouverne]}</dd>
            <dt>Combinaison</dt>
            <dd>{ligne.combinaison}</dd>
          </>
        )}
      </dl>
      {!ligne && (
        <p className="note" style={{ margin: '4px 0 0' }}>
          {raison ?? 'SteelPlan ne vérifie pas cette pièce.'}
        </p>
      )}
    </>
  );
}

export function FicheTole({ pl }: { pl: Plate }): JSX.Element {
  const ys = pl.outline.map((q) => q.y);
  const zs = pl.outline.map((q) => q.z);
  return (
    <div className="fiche">
      <h3>
        Repère {pl.mark} — {LIBELLE_TOLE[pl.kind]}
      </h3>
      <dl className="paires">
        <dt>Position</dt>
        <dd>{pl.position}</dd>
        <dt>Dimensions</dt>
        <dd className="derive">
          {mm(Math.max(...ys) - Math.min(...ys))} × {mm(Math.max(...zs) - Math.min(...zs))} mm
        </dd>
        <dt>Épaisseur</dt>
        <dd>{num(pl.thickness, 0)} mm</dd>
        <dt>Nuance</dt>
        <dd>{pl.grade}</dd>
        <dt>Perçages</dt>
        <dd className="derive">
          {pl.holes.length}
          {pl.holes.length > 0 ? ` × ${[...new Set(pl.holes.map((h) => designationDeTrou(h)))].join(' / ')}` : ''}
        </dd>
        <dt>Masse</dt>
        <dd className="derive">{kg(plateMassKg(pl))} kg</dd>
      </dl>
      {pl.holes.length > 0 && (
        <>
          <h3 style={{ marginTop: 14 }}>Implantation des trous</h3>
          <table className="legende">
            <thead>
              <tr>
                <td className="nombre">Depuis la gauche</td>
                <td className="nombre">Depuis le bas</td>
                <td className="nombre">Ø</td>
              </tr>
            </thead>
            <tbody>
              {pl.holes.map((h, k) => {
                const { a, b } = implantation(pl, k);
                return (
                  <tr key={k}>
                    <td className="nombre derive">{num(a, 1)}</td>
                    <td className="nombre derive">{num(b, 1)}</td>
                    <td className="nombre">{designationDeTrou(h)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      <VoirEn2d debit={pl.mark} assemblage="" />
    </div>
  );
}

export function FicheJarret({ h }: { h: Haunch }): JSX.Element {
  const longueur = Math.hypot(h.tip.x - h.root.x, h.tip.y - h.root.y, h.tip.z - h.root.z);
  const profil = getProfile(h.profileId);
  return (
    <div className="fiche">
      <h3>Repère {h.mark} — Jarret</h3>
      <dl className="paires">
        <dt>Position</dt>
        <dd>{h.position}</dd>
        <dt>Découpé dans</dt>
        <dd>{profil.id}</dd>
        <dt>Nuance</dt>
        <dd>{h.grade}</dd>
        <dt>Longueur</dt>
        <dd className="derive">{mm(longueur)} mm</dd>
        <dt>Hauteur du renfort</dt>
        <dd className="derive">{mm(h.rootDepth)} mm</dd>
        <dt>Hauteur totale au genou</dt>
        <dd className="derive">{mm(h.rootDepth + profil.h)} mm</dd>
        <dt>Longueur de la semelle</dt>
        <dd className="derive">{mm(Math.hypot(longueur, h.rootDepth))} mm</dd>
        <dt>Masse</dt>
        <dd className="derive">{kg(haunchMassKg(h))} kg</dd>
      </dl>
      <VoirEn2d debit={h.mark} assemblage="" />
    </div>
  );
}

/** Pan de couverture ou de bardage : ce qu'on y pose, et ce qu'il mesure. */
export function FichePan({ pan, reglages }: { pan: PanneauEnveloppe; reglages: EnveloppeParams }): JSX.Element {
  const { systeme, teinte } = reglages[pan.nature];
  const s = systemeEnveloppe(systeme);
  const haut = Math.max(...pan.haut.map(([x]) => hauteurDuPan(pan, x)));
  const percee = pan.surfaceBrute - pan.surfaceNette;
  // Une lisse coupée par une ouverture, ou qui ne court que sous le faîtage, compte pour un rang.
  const rangs = new Set(pan.appuis.map((a) => Math.round(a.v))).size;
  return (
    <div className="fiche">
      <h3>{pan.libelle}</h3>
      <dl className="paires">
        <dt>Système</dt>
        <dd>{s.nom}</dd>
        <dt>Teinte</dt>
        <dd>{teinte}</dd>
        <dt>Longueur</dt>
        <dd className="derive">{mm(pan.largeur)} mm</dd>
        <dt>{pan.nature === 'couverture' ? 'Rampant' : 'Hauteur'}</dt>
        <dd className="derive">{mm(haut)} mm</dd>
        <dt>Surface</dt>
        <dd className="derive">{num(pan.surfaceNette, 1)} m²</dd>
        {percee > 0.01 && (
          <>
            <dt>Ouvertures déduites</dt>
            <dd className="derive">{num(percee, 1)} m²</dd>
          </>
        )}
        <dt>Masse</dt>
        <dd className="derive">{kg(pan.surfaceNette * s.masse)} kg</dd>
        <dt>{pan.nature === 'couverture' ? 'Rangs de pannes' : 'Rangs de lisses'}</dt>
        <dd className="derive">{rangs}</dd>
      </dl>
      <p className="note" style={{ margin: '4px 0 0' }}>
        Les éléments à commander et leur calepinage sont dans Fabriquer → Nomenclatures et sur les plans.
      </p>
    </div>
  );
}
