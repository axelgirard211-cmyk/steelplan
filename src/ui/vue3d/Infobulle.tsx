import { useEffect, useMemo, useState, type MutableRefObject } from 'react';
import { haunchMassKg, plateMassKg } from '../../core/build/buildProject';
import type { PanneauEnveloppe } from '../../core/build/enveloppe';
import { LIBELLE_TOLE, type StructuralModel } from '../../core/build/types';
import { getProfile } from '../../core/catalog/index';
import type { ChecksReport } from '../../core/checks/types';
import { RATIO_LABELS, resultatDe } from '../../core/checks/types';
import { cutLengths, memberMassKg } from '../../core/geometry/member';
import { systemeEnveloppe, type EnveloppeParams } from '../../core/model/enveloppe';
import { ratioColor } from '../../render3d/colorMaps';
import { kg, mm, num } from '../format';

/**
 * INFOBULLE — l'essentiel de la pièce sous le pointeur, sans avoir à la choisir.
 *
 * ⚠ Elle suit chaque mouvement de la souris : son état vit ici, et non dans le
 * panneau, qui se redessinerait en entier soixante fois par seconde.
 */

export interface Survol {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export type SurSurvol = MutableRefObject<((s: Survol | null) => void) | null>;

export interface Resume {
  readonly repere: string;
  readonly nom: string;
  readonly position: string;
  readonly mesures: string;
  /** Repère vérifié : son taux et ce qui le gouverne. */
  readonly taux: { readonly valeur: number; readonly critere: string } | null;
}

/** Ce que dit l'infobulle d'une pièce, tiré des mêmes fonctions que sa fiche. */
export function resumer(model: StructuralModel, rapport: Pick<ChecksReport, 'lines' | 'nonVerifiables' | 'parPiece'>, id: string): Resume | null {
  const m = model.members.find((x) => x.id === id);
  if (m) {
    const { ligne: l } = resultatDe(rapport, m);
    return {
      repere: m.assemblage || m.mark,
      nom: getProfile(m.profileId).id,
      position: m.position,
      mesures: `${mm(cutLengths(m).max)} mm · ${kg(memberMassKg(m))} kg`,
      taux: l ? { valeur: l.ratio, critere: RATIO_LABELS[l.gouverne] } : null,
    };
  }
  const t = model.plates.find((x) => x.id === id);
  if (t) {
    const cote = (c: 'y' | 'z'): number => Math.max(...t.outline.map((q) => q[c])) - Math.min(...t.outline.map((q) => q[c]));
    return {
      repere: t.mark,
      nom: LIBELLE_TOLE[t.kind],
      position: t.position,
      mesures: `${mm(cote('y'))} × ${mm(cote('z'))} × ${num(t.thickness, 0)} mm · ${kg(plateMassKg(t))} kg`,
      taux: null,
    };
  }
  const h = model.haunches.find((x) => x.id === id);
  if (!h) return null;
  const longueur = Math.hypot(h.tip.x - h.root.x, h.tip.y - h.root.y, h.tip.z - h.root.z);
  return {
    repere: h.mark,
    nom: `Jarret ${getProfile(h.profileId).id}`,
    position: h.position,
    mesures: `${mm(longueur)} mm · ${kg(haunchMassKg(h))} kg`,
    taux: null,
  };
}

/** Ce que dit l'infobulle d'un pan de couverture ou de bardage. */
export function resumerPan(pan: PanneauEnveloppe, reglages: EnveloppeParams): Resume {
  const { systeme, teinte } = reglages[pan.nature];
  const s = systemeEnveloppe(systeme);
  return {
    repere: pan.libelle,
    nom: '',
    position: `${s.court}, ${teinte}`,
    mesures: `${num(pan.surfaceNette, 1)} m² · ${kg(pan.surfaceNette * s.masse)} kg`,
    taux: null,
  };
}

/** Place prise par la bulle : au-delà, elle passe de l'autre côté du pointeur. */
const LARGEUR = 250;
const HAUTEUR = 96;

export function Infobulle({
  surSurvol,
  resumer: decrire,
}: {
  surSurvol: SurSurvol;
  /** Ce qu'on dit de la pièce survolée. Change avec le modèle. */
  resumer(id: string): Resume | null;
}): JSX.Element | null {
  const [survol, setSurvol] = useState<Survol | null>(null);
  const [cadre, setCadre] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    surSurvol.current = setSurvol;
    return () => {
      surSurvol.current = null;
    };
  }, [surSurvol]);
  // La pièce survolée peut disparaître avec une modification du projet.
  useEffect(() => setSurvol(null), [decrire]);

  const id = survol?.id ?? null;
  const r = useMemo(() => (id === null ? null : decrire(id)), [id, decrire]);
  const place = cadre?.getBoundingClientRect();
  return (
    <div ref={setCadre} className="survol-3d">
      {survol && r && place && (
        <div
          className="infobulle-3d"
          style={{
            left: survol.x,
            top: survol.y,
            transform: `translate(${survol.x + LARGEUR > place.width ? 'calc(-100% - 14px)' : '16px'}, ${survol.y + HAUTEUR > place.height ? 'calc(-100% - 10px)' : '14px'})`,
          }}
        >
          <p>
            <strong>{r.repere}</strong> {r.nom}
          </p>
          <p className="doux">{r.position}</p>
          <p className="chiffres">{r.mesures}</p>
          {r.taux && (
            <p className="chiffres">
              <span className="pastille" style={{ background: `#${ratioColor(r.taux.valeur).toString(16).padStart(6, '0')}` }} />
              taux {num(r.taux.valeur, 2)} <span className="doux">({r.taux.critere})</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
