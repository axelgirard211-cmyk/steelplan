import type { BoltPlacement } from '../../../core/build/bolts';
import { diametreNominal } from '../../../core/build/bolts';
import { haunchMassKg, plateMassKg } from '../../../core/build/buildProject';
import type { Haunch, Plate, StructuralModel } from '../../../core/build/types';
import { changerTout } from '../../../core/edition3d/ensemble';
import type { Proprietes } from '../../../core/edition3d/proprietes';
import { dimensionsDe, redimensionner } from '../../../core/edition3d/regler';
import { seDecoupeDansSonProfil } from '../../../core/geometry/jarret';
import type { Weld, WeldType } from '../../../core/geometry/weld';
import { distance } from '../../../core/math/vec3';
import { estAjoutee } from '../../../core/model/retouches3d';
import { useProjectStore } from '../../../state/store';
import { ChampChoix, ChampNombre, ChampNuance, ChampProfil, ChampTexte, FAMILLES_JARRET } from '../../champs';
import { kg, num } from '../../format';
import { ou } from '../commandes/faconner';
import { combien } from '../commandes/mouvoir';
import { nommer } from '../nommer';
import type { Session } from '../session';
import { VoirEn2d } from '../VoirEn2d';
import { Ligne, Rubrique } from '../../dao/Champs';
import { commun, coteCommune } from '../../dao/valeurs';
import { Trous } from './Trous';

/**
 * PROPRIÉTÉS DE CE QUI ASSEMBLE : tôles, jarrets, boulons, soudures.
 *
 * Le logiciel dimensionne ces pièces lui-même. Changées à la main, elles sortent de sa
 * vérification : la fiche le dit.
 */
interface Props<T> {
  readonly session: Session;
  readonly m: StructuralModel;
  readonly l: readonly T[];
}

const executeur =
  (session: Session, ids: readonly string[]) =>
  (quoi: string, x: Proprietes & { readonly percage?: number }): void =>
    void session.executer(`Changer ${quoi} de ${combien(ids)}`, (p, n) => changerTout(p, n, ids, x));

export function FicheDesToles({ session, m, l }: Props<Plate>): JSX.Element {
  const libelles = useProjectStore((s) => s.project.retouches3d.tolesLibres);
  const ids = l.map((x) => x.id);
  const changer = executeur(session, ids);
  const seule = l.length === 1 ? (l[0] as Plate) : null;
  const d = l.map(dimensionsDe);
  const redessiner = (x: { largeur?: number; hauteur?: number }): void =>
    void session.executer(`Redimensionner ${combien(ids)}`, (p, n) =>
      ids.reduce<typeof p | null>((q, id) => {
        const r = q && ou(session, 'Dimensions', redimensionner(q, n, id, x));
        return q && r && { ...q, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
      }, p),
    );
  const nom = commun(ids.map((id) => libelles.find((x) => id.endsWith(`-${x.id}`))?.libelle ?? ''));
  return (
    <>
      <dl className="paires">
        <Ligne nom="Épaisseur">
          <ChampNombre valeur={commun(l.map((x) => x.thickness))} min={1} max={300} unite="mm" onChange={(epaisseur) => changer('l’épaisseur', { epaisseur })} />
        </Ligne>
        <Ligne nom="Nuance">
          <ChampNuance valeur={commun(l.map((x) => x.grade))} onChange={(nuance) => changer('la nuance', { nuance })} />
        </Ligne>
        <Ligne nom="Largeur">
          <ChampNombre valeur={coteCommune(d.map((x) => x.largeur))} min={1} unite="mm" onChange={(largeur) => redessiner({ largeur })} />
        </Ligne>
        <Ligne nom="Hauteur">
          <ChampNombre valeur={coteCommune(d.map((x) => x.hauteur))} min={1} unite="mm" onChange={(hauteur) => redessiner({ hauteur })} />
        </Ligne>
        {ids.every(estAjoutee) && (
          <Ligne nom="Désignation">
            <ChampTexte valeur={nom ?? ''} placeholder={nom === null ? 'varie' : 'oreille de levage…'} largeur={150} onChange={(libelle) => changer('la désignation', { libelle })} />
          </Ligne>
        )}
        {seule?.porteur && <Ligne nom="Soudée sur">{nommer(m, seule.porteur)}</Ligne>}
        <Ligne nom="Masse">{kg(l.reduce((s, x) => s + plateMassKg(x), 0))} kg</Ligne>
      </dl>
      {seule && <Trous key={seule.id} session={session} m={m} x={seule} />}
      {seule && <VoirEn2d debit={seule.mark} assemblage="" />}
    </>
  );
}

export function FicheDesJarrets({ session, l }: Props<Haunch>): JSX.Element {
  const ids = l.map((x) => x.id);
  const changer = executeur(session, ids);
  const seul = l.length === 1 ? (l[0] as Haunch) : null;
  return (
    <>
      <dl className="paires">
        <Ligne nom="Taillé dans">
          <ChampProfil valeur={commun(l.map((h) => h.profileId))} familles={FAMILLES_JARRET} onChange={(profil) => changer('le profil', { profil })} />
        </Ligne>
        <Ligne nom="Nuance">
          <ChampNuance valeur={commun(l.map((h) => h.grade))} onChange={(nuance) => changer('la nuance', { nuance })} />
        </Ligne>
        <Ligne nom="Longueur">
          <ChampNombre valeur={coteCommune(l.map((h) => distance(h.root, h.tip)))} min={50} pas={10} unite="mm" onChange={(longueur) => changer('la longueur', { longueur })} />
        </Ligne>
        <Ligne nom="Hauteur sous la traverse">
          <ChampNombre valeur={coteCommune(l.map((h) => h.rootDepth))} min={20} pas={10} unite="mm" onChange={(hauteur) => changer('la hauteur', { hauteur })} />
        </Ligne>
        <Ligne nom="Masse">{kg(l.reduce((s, h) => s + haunchMassKg(h), 0))} kg</Ligne>
      </dl>
      {!l.every(seDecoupeDansSonProfil) && <p className="note">Trop haut pour sortir de ce profil : à reconstituer en tôle. SteelPlan ne le calepine pas et ne le commande pas.</p>}
      {seul && <VoirEn2d debit={seul.mark} assemblage="" />}
    </>
  );
}

export function FicheDesBoulons({ session, m, l }: Props<{ readonly id: string; readonly b: BoltPlacement }>): JSX.Element {
  const changer = executeur(
    session,
    l.map((x) => x.id),
  );
  const seul = l.length === 1 ? l[0]?.b : undefined;
  const diametre = commun(l.map((x) => diametreNominal(x.b)));
  return (
    <>
      <dl className="paires">
        <Ligne nom="Diamètre">{diametre === null ? 'varie' : `M${diametre}`}</Ligne>
        <Ligne nom="Diamètre des trous">
          <ChampNombre valeur={commun(l.map((x) => x.b.d))} min={4} max={200} unite="mm" onChange={(percage) => changer('le perçage', { percage })} />
        </Ligne>
        <Ligne nom="Épaisseur serrée">{((e) => (e === null ? 'varie' : `${num(e, 1)} mm`))(coteCommune(l.map((x) => x.b.grip)))}</Ligne>
      </dl>
      {seul && (
        <Rubrique titre="Pièces serrées">
          <ul className="pieces3d">
            {[...new Set(seul.pieces)].map((id) => (
              <li key={id}>
                <button type="button" className="dao-mot" onClick={() => session.choisir([id])}>
                  {nommer(m, id)}
                </button>
              </li>
            ))}
          </ul>
        </Rubrique>
      )}
      <p className="note">Le boulon vient de lui-même là où deux trous se font face. Son diamètre suit celui des trous.</p>
    </>
  );
}

const SORTES_DE_CORDON: readonly (readonly [WeldType, string])[] = [
  ['angle', 'd’angle, d’un côté'],
  ['angle-double', 'd’angle, des deux côtés'],
  ['bout-a-bout', 'bout à bout'],
  ['bouchon', 'en bouchon'],
];

export function FicheDesSoudures({ session, m, l }: Props<Weld>): JSX.Element {
  const ids = l.map((x) => x.id);
  const changer = executeur(session, ids);
  const seul = l.length === 1 ? l[0] : undefined;
  const type = commun(l.map((w) => w.type));
  const continu = commun(l.map((w) => w.continuous));
  return (
    <>
      <dl className="paires">
        <Ligne nom="Type">
          <ChampChoix<WeldType | ''>
            valeur={type ?? ''}
            options={[...(type === null ? [['', 'varie'] as const] : []), ...SORTES_DE_CORDON]}
            onChange={(v) => {
              if (v !== '') changer('le type', { type: v });
            }}
          />
        </Ligne>
        <Ligne nom="Gorge">
          <ChampNombre valeur={coteCommune(l.map((w) => w.throat))} min={2} max={40} unite="mm" onChange={(gorge) => changer('la gorge', { gorge })} />
        </Ligne>
        <Ligne nom="Longueur">
          <ChampNombre valeur={coteCommune(l.map((w) => w.length))} min={5} pas={5} unite="mm" onChange={(longueur) => changer('la longueur', { longueur })} />
        </Ligne>
        <Ligne nom="Cordon">
          <ChampChoix<'continu' | 'interrompu' | ''>
            valeur={continu === null ? '' : continu ? 'continu' : 'interrompu'}
            options={[...(continu === null ? [['', 'varie'] as const] : []), ['continu', 'continu'], ['interrompu', 'interrompu']]}
            onChange={(v) => {
              if (v !== '') changer('le cordon', { continu: v === 'continu' });
            }}
          />
        </Ligne>
      </dl>
      {seul && (
        <Rubrique titre="Pièces soudées">
          <ul className="pieces3d">
            {seul.between.map((id) => (
              <li key={id}>
                <button type="button" className="dao-mot" onClick={() => session.choisir([id])}>
                  {nommer(m, id)}
                </button>
              </li>
            ))}
          </ul>
        </Rubrique>
      )}
    </>
  );
}
