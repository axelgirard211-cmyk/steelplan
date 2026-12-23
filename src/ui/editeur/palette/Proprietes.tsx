import { useMemo } from 'react';
import { placeDe, placeeEn } from '../../../core/drawing/mesures2d';
import { aSonCalque, surLeCalque } from '../../../core/drawing/proprietes2d';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import type { Layer } from '../../../core/drawing/scene';
import { ChampChoix } from '../../champs';
import { Ligne } from '../../dao/Champs';
import { Choix, usePartie } from '../../dao/Choix';
import { commun, ranger } from '../../dao/valeurs';
import { combien } from '../commandes/mouvoir';
import { changer } from '../commandes/proprietes';
import { CALQUES_DE_TRACE, NOM_DE_LA_NATURE, NOM_DU_CALQUE } from '../nommer';
import type { Planche } from '../planche';
import type { Session } from '../session';
import { FicheDeNature, Nombre, type Fiche } from './Fiches';
import { ReglagesDeTrace } from './ReglagesDeTrace';

/** LES PROPRIÉTÉS DE CE QUI EST CHOISI : d'où cela vient, son calque, sa place, et ce que sa nature a de propre. */
export function Proprietes({ session, planche }: { session: Session; planche: Planche }): JSX.Element {
  const choisis = session.selection();
  const groupes = useMemo(() => {
    const parCle = new Map(choisis.flatMap((cle) => planche.objet(cle) ?? []).map((x) => [x.cle, x]));
    return ranger([...parCle.keys()], (cle) => NOM_DE_LA_NATURE[(parCle.get(cle) as { source: EntiteDessin }).source.kind]);
  }, [planche, choisis]);
  const [partie, regarder] = usePartie(groupes);
  if (groupes.length === 0) return <ReglagesDeTrace session={session} />;

  const cles = partie?.ids ?? groupes.flatMap((g) => g.ids);
  const objets = cles.flatMap((cle) => planche.objet(cle) ?? []);
  const fiche: Fiche = {
    l: objets.map((x) => x.source),
    echelle: planche.sheet.echelle,
    changer: (quoi, f) => changer(session, `${quoi} de ${combien(cles)}`, cles, f),
  };
  const seule = partie !== null || groupes.length === 1;
  return (
    <>
      <header className="dao-choix">
        <Choix groupes={groupes} partie={partie} regarder={regarder} quoi="ces objets" garder={(l) => session.choisir(l)} />
        <Provenance session={session} planche={planche} cles={cles} />
      </header>
      <dl className="paires">
        {fiche.l.some((e) => !aSonCalque(e)) && <Calque {...fiche} l={fiche.l.filter((e) => !aSonCalque(e))} />}
        {seule && <Place {...fiche} />}
        {seule && <FicheDeNature {...fiche} />}
      </dl>
      {!seule && <p className="note">La liste ci-dessus sépare la sélection par natures : chacune a ses propriétés.</p>}
    </>
  );
}

/** Ce qui vient de la main, et comment y revenir. */
function Provenance({ session, planche, cles }: { session: Session; planche: Planche; cles: readonly string[] }): JSX.Element {
  const origines = useMemo(() => new Map((planche.retouches?.ajouts ?? []).map((a) => [`a:${a.id}`, a.origine])), [planche]);
  const n = cles.length;
  const traces = cles.filter((cle) => origines.get(cle) === '');
  const aRevoir = cles.filter((cle) => planche.objet(cle)?.aRevoir);
  const changes = cles.filter((cle) => origines.get(cle) && !aRevoir.includes(cle));
  return (
    <>
      {traces.length > 0 && <p>{n === 1 ? 'Tracé à la main.' : traces.length === n ? 'Tracés à la main.' : `Dont ${traces.length} à la main.`}</p>}
      {aRevoir.length > 0 && <p className="a-revoir">{n === 1 ? 'À revoir : la planche a changé dessous.' : `${aRevoir.length} à revoir : la planche a changé dessous.`}</p>}
      {changes.length > 0 && (
        <p>
          {n === 1 ? 'Changé à la main.' : `${changes.length} ${changes.length === 1 ? 'changé' : 'changés'} à la main.`}{' '}
          <button type="button" className="dao-mot" onClick={() => session.rendre(changes)}>
            Remettre d’origine
          </button>
        </p>
      )}
    </>
  );
}

function Calque({ l, changer: faire }: Fiche): JSX.Element {
  const valeur = commun(l.map((e) => e.layer));
  // Le cartouche et le cadre ne se proposent pas ; ce qui y est déjà le dit quand même.
  const horsListe = valeur !== null && !CALQUES_DE_TRACE.includes(valeur) ? [valeur] : [];
  return (
    <Ligne nom="Calque">
      <ChampChoix<Layer | ''>
        valeur={valeur ?? ''}
        options={[...(valeur === null ? ([['', 'varie']] as const) : []), ...[...horsListe, ...CALQUES_DE_TRACE].map((x) => [x, NOM_DU_CALQUE[x]] as const)]}
        onChange={(layer) => layer !== '' && faire('Calque', (e) => surLeCalque(e, layer))}
      />
    </Ligne>
  );
}

/** ⚠ Sur la feuille, depuis son coin bas gauche. Écrite sur plusieurs objets, une coordonnée les aligne. */
function Place(f: Fiche): JSX.Element | null {
  const [premier] = f.l;
  const nom = premier && placeDe(premier)?.nom;
  if (!nom) return null;
  return (
    <>
      <Nombre {...f} nom={`${nom} X`} en="papier" pas={0.5} lire={(e) => placeDe(e)?.p.x ?? 0} ecrire={(e, x) => placeeEn(e, { x })} />
      <Nombre {...f} nom={`${nom} Y`} en="papier" pas={0.5} lire={(e) => placeDe(e)?.p.y ?? 0} ecrire={(e, y) => placeeEn(e, { y })} />
    </>
  );
}
