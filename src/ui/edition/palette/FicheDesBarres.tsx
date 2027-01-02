import { useState } from 'react';
import type { StructuralModel } from '../../../core/build/types';
import { biaiser } from '../../../core/edition3d/ajuster';
import { angleDuProfil, boutVisible } from '../../../core/edition3d/barres';
import { blocDeplace } from '../../../core/edition3d/bloc';
import { changerTout } from '../../../core/edition3d/ensemble';
import { degruger, laisserBrute } from '../../../core/edition3d/gruger';
import type { Proprietes } from '../../../core/edition3d/proprietes';
import { longueurVisible, mettreALongueur, orienter, placerLAbout } from '../../../core/edition3d/regler';
import { anglesDeCoupe, BOUTS, lireCoupe, type Bout } from '../../../core/geometry/coupeDAbout';
import { cutLengths, memberMassKg, memberPaintM2, type Member, type MemberRole } from '../../../core/geometry/member';
import type { Vec3 } from '../../../core/math/vec3';
import { estAjoutee, tientAUneAjoutee } from '../../../core/model/retouches3d';
import { useProjectStore } from '../../../state/store';
import { ChampChoix, ChampNombre, ChampNuance, ChampProfil, ChampTexte } from '../../champs';
import { kg, mm, num } from '../../format';
import { ou, NOM_DU_COTE } from '../commandes/faconner';
import { combien } from '../commandes/mouvoir';
import { NOM_DU_ROLE, ROLES_TRACES } from '../commandes/tracer';
import { vueDuProjet } from '../seance';
import type { Session } from '../session';
import type { SuiviDesTaux } from '../useTaux';
import { VoirEn2d } from '../VoirEn2d';
import { Cote, Ligne, Rubrique } from '../../dao/Champs';
import { changerLePoste, posteDe } from './poste';
import { Taux } from './Taux';
import { auDixieme, commun, coteCommune } from '../../dao/valeurs';
import { Trous } from './Trous';

const NOM_DU_BOUT: Readonly<Record<Bout, string>> = { start: 'Départ', end: 'Fin' };
const AXES: readonly (keyof Vec3)[] = ['x', 'y', 'z'];

interface Props {
  readonly session: Session;
  readonly m: StructuralModel;
  readonly l: readonly Member[];
  readonly suivi: SuiviDesTaux;
}

/** PROPRIÉTÉS DES BARRES choisies : ce qu'elles ont en commun, et la place de celle qui est seule. */
export function FicheDesBarres({ session, m, l, suivi }: Props): JSX.Element {
  const projet = useProjectStore((s) => s.project);
  const [toutes, setToutes] = useState(false);
  const [bout, setBout] = useState<Bout>('end');
  const ids = l.map((b) => b.id);
  const seule = l.length === 1 ? (l[0] as Member) : null;
  const poste = posteDe(projet, l);
  const mene = blocDeplace(projet, m)?.mouvement ?? null;
  const duPoste = poste ? m.members.filter((b) => poste.concerne(b) && !tientAUneAjoutee(b.id)).length : 0;
  const changer = (quoi: string, x: Proprietes): void => void session.executer(`Changer ${quoi} de ${combien(ids)}`, (p, n) => changerTout(p, n, ids, x));

  return (
    <>
      <dl className="paires">
        <Ligne nom="Profil">
          <ChampProfil valeur={commun(l.map((b) => b.profileId))} {...(poste ? { familles: poste.familles } : {})} onChange={(profil) => (poste && toutes ? changerLePoste(poste, profil) : changer('le profil', { profil }))} />
        </Ligne>
        {poste && duPoste > l.length && (
          <Ligne nom="Le profil vaut pour">
            <ChampChoix<'choisies' | 'poste'>
              valeur={toutes ? 'poste' : 'choisies'}
              options={[
                ['choisies', l.length === 1 ? 'cette barre seule' : `les ${l.length} choisies`],
                ['poste', `tout le poste (${duPoste})`],
              ]}
              onChange={(v) => setToutes(v === 'poste')}
            />
          </Ligne>
        )}
        <Ligne nom="Nuance">
          <ChampNuance valeur={commun(l.map((b) => b.grade))} onChange={(nuance) => changer('la nuance', { nuance })} />
        </Ligne>
        <Ligne nom="Rotation">
          <ChampNombre valeur={coteCommune(l.map((b) => angleDuProfil(b, mene)))} pas={15} unite="°" largeur={70} onChange={(v) => void session.executer(`Tourner ${combien(ids)} sur l’axe`, (p, n) => orienter(p, n, ids, v))} />
        </Ligne>
        {ids.every(estAjoutee) && <CeQuElleEst l={l} changer={changer} />}
      </dl>

      <Rubrique titre="Place">
        {seule && <Abouts session={session} b={seule} />}
        <dl className="paires">
          <Ligne nom="Longueur à l’axe">
            <ChampNombre
              valeur={coteCommune(l.map(longueurVisible))}
              pas={10}
              min={20}
              unite="mm"
              onChange={(v) => void session.executer(`Mettre ${combien(ids)} à longueur`, (p, n) => mettreALongueur(p, n, ids, v, bout))}
            />
          </Ligne>
          <Ligne nom="En déplaçant">
            <ChampChoix<Bout>
              valeur={bout}
              options={[
                ['start', 'le départ'],
                ['end', 'la fin'],
              ]}
              onChange={setBout}
            />
          </Ligne>
        </dl>
      </Rubrique>

      {seule && <Trous key={seule.id} session={session} m={m} x={seule} />}
      {seule && <Grugeages session={session} b={seule} />}
      <Taux ids={ids} suivi={suivi} />

      <Rubrique titre="Débit">
        <dl className="paires">
          <Ligne nom={seule ? 'Longueur hors tout' : 'Longueurs hors tout, ensemble'}>{mm(l.reduce((s, b) => s + cutLengths(b).horsTout, 0))} mm</Ligne>
          <Ligne nom="Masse">{kg(l.reduce((s, b) => s + memberMassKg(b), 0))} kg</Ligne>
          <Ligne nom="Surface à peindre">{num(l.reduce((s, b) => s + memberPaintM2(b), 0), 1)} m²</Ligne>
        </dl>
      </Rubrique>
      {seule && <VoirEn2d debit={seule.mark} assemblage={seule.assemblage} />}
    </>
  );
}

/** Le nom et le rôle d'une barre ajoutée : le générateur l'assemble d'après ce qu'elle est. */
function CeQuElleEst({ l, changer }: { l: readonly Member[]; changer(quoi: string, x: Proprietes): void }): JSX.Element {
  const libelles = useProjectStore((s) => s.project.freeMembers);
  const role = commun(l.map((b) => b.role));
  const offerts = role === null || ROLES_TRACES.includes(role) ? ROLES_TRACES : [role, ...ROLES_TRACES];
  const nom = commun(l.map((b) => libelles.find((x) => b.id.endsWith(`-${x.id}`))?.label ?? ''));
  return (
    <>
      <Ligne nom="Rôle">
        <ChampChoix<MemberRole | ''>
          valeur={role ?? ''}
          options={[...(role === null ? [['', 'varie'] as const] : []), ...offerts.map((r) => [r, NOM_DU_ROLE[r]] as const)]}
          onChange={(r) => {
            if (r !== '') changer('le rôle', { role: r });
          }}
        />
      </Ligne>
      <Ligne nom="Désignation">
        <ChampTexte valeur={nom ?? ''} placeholder={nom === null ? 'varie' : 'bracon, traverse basse…'} largeur={150} onChange={(libelle) => changer('la désignation', { libelle })} />
      </Ligne>
    </>
  );
}

/** Où sont les deux bouts, et de quel biais ils sont coupés. Le bout dont on lit la ligne se montre dans la vue. */
function Abouts({ session, b }: { session: Session; b: Member }): JSX.Element {
  const montrer = (bout: Bout | null): void => vueDuProjet.signaler(bout ? [boutVisible(b, bout)] : []);
  const ligne = (bout: Bout, contenu: JSX.Element): JSX.Element => (
    <tr key={bout} onPointerEnter={() => montrer(bout)} onPointerLeave={() => montrer(null)} onFocus={() => montrer(bout)} onBlur={() => montrer(null)}>
      <th scope="row">{NOM_DU_BOUT[bout]}</th>
      {contenu}
    </tr>
  );
  const couper = (bout: Bout, hauteur: number, largeur: number): void =>
    void session.executer('Changer la coupe d’un bout', (p, m) => ou(session, 'Coupe', biaiser(p, m, { piece: b.id, bout }, hauteur, largeur)));

  return (
    <>
      <table className="cotes3d">
        <thead>
          <tr>
            <th scope="col">mm</th>
            {AXES.map((k) => (
              <th key={k} scope="col">
                {k.toUpperCase()}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {BOUTS.map((bout) => {
            const q = boutVisible(b, bout);
            return ligne(
              bout,
              <>
                {AXES.map((k) => (
                  <td key={k}>
                    <Cote nom={`${NOM_DU_BOUT[bout]} ${k.toUpperCase()}`} valeur={q[k]} pas={10} onChange={(v) => void session.executer('Déplacer un bout', (p, m) => placerLAbout(p, m, b.id, bout, k, v))} />
                  </td>
                ))}
              </>,
            );
          })}
        </tbody>
      </table>
      <table className="cotes3d coupes3d">
        <thead>
          <tr>
            <th scope="col">Coupe</th>
            <th scope="col">vue de face</th>
            <th scope="col">vue de dessus</th>
          </tr>
        </thead>
        <tbody>
          {BOUTS.map((bout) => {
            const { hauteur, largeur } = anglesDeCoupe(lireCoupe(b, bout), bout);
            return ligne(
              bout,
              <>
                <td>
                  <Cote nom={`${NOM_DU_BOUT[bout]}, biais vu de face, en degrés`} valeur={hauteur} onChange={(v) => couper(bout, v, auDixieme(largeur))} />°
                </td>
                <td>
                  <Cote nom={`${NOM_DU_BOUT[bout]}, biais vu de dessus, en degrés`} valeur={largeur} onChange={(v) => couper(bout, auDixieme(hauteur), v)} />°
                </td>
              </>,
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/**
 * Les entailles taillées à la main se referment ; celles qu'a voulues un assemblage se lisent.
 * Une barre ajoutée se gruge seule contre la poutre où elle arrive : on peut la vouloir brute.
 */
function Grugeages({ session, b }: { session: Session; b: Member }): JSX.Element | null {
  const fiche = useProjectStore((s) => s.project.retouches3d.barres[b.id]);
  const deLaMain = fiche?.entailles;
  const brute = fiche?.sansGrugeage === true;
  if (b.notches.length === 0 && !b.arretes && !brute) return null;
  const autres = b.notches.length - (deLaMain?.length ?? 0);
  return (
    <Rubrique titre="Grugeages">
      <ul className="grugeages3d">
        {deLaMain?.map((e, k) => (
          <li key={k}>
            <span>
              {NOM_DU_COTE[e.side]}, {num(e.s1 - e.s0)} × {num(e.depth)} mm {e.depuis === 'fin' ? 'à la fin' : 'au départ'}
            </span>
            <button type="button" className="dao-mot" onClick={() => void session.executer('Refermer un grugeage', (p) => degruger(p, b.id, k))}>
              Refermer
            </button>
          </li>
        ))}
        {autres > 0 && !estAjoutee(b.id) && <li>{autres === 1 ? 'Un grugeage posé' : `${autres} grugeages posés`} par l’assemblage.</li>}
        {estAjoutee(b.id) && (autres > 0 || b.arretes || brute) && (
          <li>
            <span>{brute ? 'Laissée brute contre sa poutre' : autres === 0 ? 'Arrêtée contre l’âme de sa poutre' : autres === 1 ? 'Un grugeage contre sa poutre' : `${autres} grugeages contre ses poutres`}</span>
            <button type="button" className="dao-mot" onClick={() => void session.executer(brute ? 'Gruger une barre' : 'Laisser une barre brute', (p) => laisserBrute(p, b.id, !brute))}>
              {brute ? 'Gruger' : 'Laisser brute'}
            </button>
          </li>
        )}
      </ul>
    </Rubrique>
  );
}
