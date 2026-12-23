import { inscription, valeurDe, type Annotation, type CoteDessin } from '../../../core/drawing/annotations';
import { dInclinaison, dOuverture, inclinaisonDe, longueurDe, mesuree, ouvertureDe, rayonDe, sensDe, surfaceDe, type Mesuree } from '../../../core/drawing/mesures2d';
import { deRayon } from '../../../core/drawing/operations2d';
import type { Regle } from '../../../core/drawing/regle';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import type { TextAnchor } from '../../../core/drawing/scene';
import { decimal, enMm, enSurface } from '../../../core/math/nombre';
import { Bascule, ChampChoix, ChampNombre, ChampTexte } from '../../champs';
import { Ligne } from '../../dao/Champs';
import { commun } from '../../dao/valeurs';

/**
 * LES PROPRIÉTÉS D'OBJETS DE MÊME NATURE. Une valeur écrite va à tous ; celle qu'ils
 * n'ont pas en commun se lit « varie ».
 *
 * ⚠ Ce qui se dessine est en millimètres réels, à l'échelle de la vue où il est ; ce qui
 * s'écrit — hauteurs, hachures, écart d'une ligne de cote — en millimètres papier.
 */
type De<K extends EntiteDessin['kind']> = Extract<EntiteDessin, { readonly kind: K }>;
/** Ce qui a une taille en vrai. */
type Trace = De<'ligne' | 'polyligne' | 'cercle' | 'arc' | 'hachure' | 'remplissage'>;

export interface Fiche<E extends EntiteDessin = EntiteDessin> {
  readonly l: readonly E[];
  readonly regle: Regle;
  /** Change tous ces objets, d'un seul geste. */
  changer(quoi: string, f: (e: E) => EntiteDessin): void;
}

/** Une valeur lue au centième : assez pour un plan, et sans la poussière des calculs. */
const net = (v: number): number => Math.round(v * 100) / 100 + 0;

interface Mesure<E extends EntiteDessin> extends Fiche<E> {
  readonly nom: string;
  /** Dans l'unité où elle se lit. */
  readonly lire: (e: E) => number;
  readonly ecrire: (e: E, v: number) => EntiteDessin;
  /** `vrai` : mm réels ; `papier` : mm sur la feuille. */
  readonly en: 'vrai' | 'papier' | '°' | '%';
  readonly min?: number;
  readonly max?: number;
  readonly pas?: number;
}

const UNITE = { vrai: 'mm', papier: 'mm papier', '°': '°', '%': '%' } as const;

/** Une mesure que l'on change. */
export function Nombre<E extends EntiteDessin>({ nom, l, changer, lire, ecrire, en, min, max, pas = 1 }: Mesure<E>): JSX.Element {
  return (
    <Ligne nom={nom}>
      <ChampNombre
        valeur={commun(l.map((e) => net(lire(e))))}
        unite={UNITE[en]}
        largeur={84}
        pas={pas}
        {...(min === undefined ? {} : { min })}
        {...(max === undefined ? {} : { max })}
        onChange={(v) => {
          const borne = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, v));
          changer(nom, (e) => ecrire(e, borne));
        }}
      />
    </Ligne>
  );
}

/** Une mesure qui se lit seulement : elle vient du dessin. */
function Lue({ nom, valeurs }: { nom: string; valeurs: readonly string[] }): JSX.Element {
  return <Ligne nom={nom}>{commun(valeurs) ?? 'varie'}</Ligne>;
}

/** Ce qui est écrit. `aide` : ce que l'objet inscrit de lui-même quand on n'écrit rien ; sans elle, il lui faut un texte. */
function Texte<E extends EntiteDessin & { readonly texte: string }>({ l, changer, aide }: Fiche<E> & { aide?: string }): JSX.Element {
  const valeur = commun(l.map((e) => e.texte));
  const vide = valeur === null ? 'varie' : aide;
  return (
    <Ligne nom="Texte">
      <ChampTexte
        valeur={valeur ?? ''}
        largeur="100%"
        // ⚠ Vidé, un texte ne se verrait plus, et resterait sur la planche.
        exige={aide === undefined}
        {...(vide === undefined ? {} : { placeholder: vide })}
        onChange={(texte) => changer('Texte', (e) => ({ ...e, texte }))}
      />
    </Ligne>
  );
}

function Case<E extends EntiteDessin>({ nom, l, changer, lire, ecrire }: Fiche<E> & { nom: string; lire(e: E): boolean; ecrire(e: E, v: boolean): EntiteDessin }): JSX.Element {
  return (
    <Ligne nom={nom}>
      <Bascule valeur={l.every(lire)} onChange={(v) => changer(nom, (e) => ecrire(e, v))} />
    </Ligne>
  );
}

const longueurs = <E extends Trace>({ l, regle }: Fiche<E>): string[] => l.map((e) => `${enMm(longueurDe(regle.enVrai(e)) ?? 0)} mm`);
const aires = <E extends Trace>({ l, regle }: Fiche<E>): string[] => l.map((e) => enSurface(surfaceDe(regle.enVrai(e)) ?? 0));

/** ⚠ Celle de la vue où il est, tant qu'on n'en dit pas une autre : un détail se trace au 1:5 dans un coin d'une planche au 1:20. */
function Echelle<E extends Trace>({ l, regle, changer }: Fiche<E>): JSX.Element {
  return (
    <Ligne nom="Échelle">
      {'1:\u00a0'}
      <ChampNombre valeur={commun(l.map((e) => net(regle.de(e))))} largeur={56} min={0.01} onChange={(v) => v > 0 && changer('Échelle', (e) => ({ ...e, echelle: v }))} />
    </Ligne>
  );
}

export function FicheDeNature(f: Fiche): JSX.Element | null {
  const [premier] = f.l;
  switch (premier?.kind) {
    case 'ligne':
      return <DesLignes {...(f as unknown as Fiche<De<'ligne'>>)} />;
    case 'polyligne':
      return <DesPolylignes {...(f as unknown as Fiche<De<'polyligne'>>)} />;
    case 'cercle':
      return <DesCercles {...(f as unknown as Fiche<De<'cercle'>>)} />;
    case 'arc':
      return <DesArcs {...(f as unknown as Fiche<De<'arc'>>)} />;
    case 'texte':
      return <DesTextes {...(f as unknown as Fiche<De<'texte'>>)} />;
    case 'cote':
      return <DesCotes {...(f as unknown as Fiche<CoteDessin>)} />;
    case 'cote-rayon':
      return <DesCotesDeRayon {...(f as unknown as Fiche<De<'cote-rayon'>>)} />;
    case 'cote-angle':
      return <DesCotesDAngle {...(f as unknown as Fiche<De<'cote-angle'>>)} />;
    case 'repere':
      return <DesReperes {...(f as unknown as Fiche<De<'repere'>>)} />;
    case 'hachure':
      return <DesHachures {...(f as unknown as Fiche<De<'hachure'>>)} />;
    case 'remplissage':
      return <DesAplats {...(f as unknown as Fiche<De<'remplissage'>>)} />;
    case undefined:
      return null;
  }
}

/* ---------------- Traits ---------------- */

function DesLignes(f: Fiche<De<'ligne'>>): JSX.Element {
  return (
    <>
      <Nombre {...f} nom="Longueur" en="vrai" min={0.01} lire={(e) => longueurDe(f.regle.enVrai(e)) as number} ecrire={(e, l) => f.regle.deLongueur(e, l)} />
      <Nombre {...f} nom="Inclinaison" en="°" lire={inclinaisonDe} ecrire={dInclinaison} />
      <Echelle {...f} />
    </>
  );
}

function DesPolylignes(f: Fiche<De<'polyligne'>>): JSX.Element {
  return (
    <>
      {f.l.every((e) => e.points.length > 2) && <Case {...f} nom="Fermée" lire={(e) => e.fermee} ecrire={(e, fermee) => ({ ...e, fermee })} />}
      <Lue nom="Longueur" valeurs={longueurs(f)} />
      {f.l.every((e) => surfaceDe(e) !== null) && <Lue nom="Aire" valeurs={aires(f)} />}
      <Echelle {...f} />
    </>
  );
}

function DesCercles(f: Fiche<De<'cercle'>>): JSX.Element {
  return (
    <>
      <Nombre {...f} nom="Diamètre" en="vrai" min={0.02} lire={(e) => 2 * rayonDe(e) * f.regle.de(e)} ecrire={(e, d) => deRayon(e, d / 2 / f.regle.de(e))} />
      <Lue nom="Aire" valeurs={aires(f)} />
      <Echelle {...f} />
    </>
  );
}

function DesArcs(f: Fiche<De<'arc'>>): JSX.Element {
  return (
    <>
      <Nombre {...f} nom="Rayon" en="vrai" min={0.01} lire={(e) => e.r * f.regle.de(e)} ecrire={(e, r) => ({ ...e, r: r / f.regle.de(e) })} />
      <Nombre {...f} nom="Ouverture" en="°" min={0.1} max={360} lire={ouvertureDe} ecrire={dOuverture} />
      <Lue nom="Développé" valeurs={longueurs(f)} />
      <Echelle {...f} />
    </>
  );
}

/* ---------------- Écritures ---------------- */

const CALAGES: readonly (readonly [TextAnchor, string])[] = [
  ['gauche', 'à gauche'],
  ['centre', 'au centre'],
  ['droite', 'à droite'],
];

/** Les bornes d'une hauteur de texte : au-delà, elle ne se lit plus, ou ne tient plus sur la feuille. */
const HAUTEURS = { min: 0.5, max: 100, pas: 0.5 } as const;

function DesTextes(f: Fiche<De<'texte'>>): JSX.Element {
  const calage = commun(f.l.map((e) => e.ancrage));
  return (
    <>
      <Texte {...f} />
      <Nombre {...f} nom="Hauteur" en="papier" {...HAUTEURS} lire={(e) => e.hauteur} ecrire={(e, hauteur) => ({ ...e, hauteur })} />
      <Nombre {...f} nom="Inclinaison" en="°" lire={(e) => e.rotation} ecrire={(e, rotation) => ({ ...e, rotation })} />
      <Case {...f} nom="Gras" lire={(e) => e.gras} ecrire={(e, gras) => ({ ...e, gras })} />
      <Ligne nom="Calage">
        <ChampChoix<TextAnchor | ''>
          valeur={calage ?? ''}
          options={[...(calage === null ? ([['', 'varie']] as const) : []), ...CALAGES]}
          onChange={(ancrage) => ancrage !== '' && f.changer('Calage', (e) => ({ ...e, ancrage }))}
        />
      </Ligne>
    </>
  );
}

function DesReperes(f: Fiche<De<'repere'>>): JSX.Element {
  return (
    <>
      <Texte {...f} />
      <Nombre {...f} nom="Hauteur" en="papier" {...HAUTEURS} lire={(e) => e.hauteur} ecrire={(e, hauteur) => ({ ...e, hauteur })} />
    </>
  );
}

/* ---------------- Cotes ---------------- */

/** Ce que la cote inscrit d'elle-même : c'est lui qui se lit dans le champ, tant que l'on n'écrit rien. */
const mesureDe = (e: Annotation): string => inscription({ ...e, texte: '' });

function Inscrit<E extends Exclude<Annotation, De<'repere'>>>(f: Fiche<E>): JSX.Element {
  const mesures = f.l.map(mesureDe);
  return (
    <>
      <Lue nom="Mesure" valeurs={f.l.map((e) => (e.kind === 'cote-angle' ? `${decimal(valeurDe(e), 1)}°` : `${enMm(valeurDe(e))} mm`))} />
      <Texte {...(f as unknown as Fiche<E & { readonly texte: string }>)} aide={commun(mesures) ?? 'la mesure'} />
    </>
  );
}

/** L'échelle de la vue qu'elle mesure : c'est elle qui la dit. */
const aLEchelle = (l: readonly { readonly echelle: number }[]): string[] => l.map((e) => `1:${enMm(e.echelle)}`);

const SENS: readonly (readonly [Exclude<Mesuree, 'autre'>, string])[] = [
  ['alignee', 'entre ses points'],
  ['horizontale', 'à l’horizontale'],
  ['verticale', 'à la verticale'],
];

function DesCotes(f: Fiche<CoteDessin>): JSX.Element {
  const sens = commun(f.l.map(sensDe));
  const autre = sens === null ? 'varie' : sens === 'autre' ? 'en biais' : null;
  return (
    <>
      <Inscrit {...f} />
      <Ligne nom="Mesurée">
        <ChampChoix<Mesuree>
          valeur={sens ?? 'autre'}
          options={[...(autre === null ? [] : ([['autre', autre]] as const)), ...SENS]}
          onChange={(s) => s !== 'autre' && f.changer('Sens', (e) => mesuree(e, s))}
        />
      </Ligne>
      {/* ⚠ De quel côté elle est se règle à la main, sur le dessin : le champ garde le sien à chacune. */}
      <Nombre {...f} nom="Écart de la ligne" en="papier" min={0} lire={(e) => Math.abs(e.decalage)} ecrire={(e, d) => ({ ...e, decalage: e.decalage < 0 ? -d : d })} />
      <Lue nom="Échelle" valeurs={aLEchelle(f.l)} />
    </>
  );
}

function DesCotesDeRayon(f: Fiche<De<'cote-rayon'>>): JSX.Element {
  const diametre = commun(f.l.map((e) => (e.diametre ? 'd' : 'r')));
  return (
    <>
      <Inscrit {...f} />
      <Ligne nom="Inscrit">
        <ChampChoix<'d' | 'r' | ''>
          valeur={diametre ?? ''}
          options={[...(diametre === null ? ([['', 'varie']] as const) : []), ['r', 'le rayon'], ['d', 'le diamètre']]}
          onChange={(v) => v !== '' && f.changer('Rayon ou diamètre', (e) => ({ ...e, diametre: v === 'd' }))}
        />
      </Ligne>
      <Lue nom="Échelle" valeurs={aLEchelle(f.l)} />
    </>
  );
}

function DesCotesDAngle(f: Fiche<De<'cote-angle'>>): JSX.Element {
  return (
    <>
      <Inscrit {...f} />
      <Nombre {...f} nom="Rayon de l’arc" en="papier" min={1} lire={(e) => e.r} ecrire={(e, r) => ({ ...e, r })} />
    </>
  );
}

/* ---------------- Surfaces ---------------- */

function DesHachures(f: Fiche<De<'hachure'>>): JSX.Element {
  return (
    <>
      <Nombre {...f} nom="Écartement" en="papier" min={0.3} max={50} pas={0.5} lire={(e) => e.pas} ecrire={(e, pas) => ({ ...e, pas })} />
      <Nombre {...f} nom="Inclinaison" en="°" lire={(e) => e.angle} ecrire={(e, angle) => ({ ...e, angle })} />
      <Lue nom="Aire" valeurs={aires(f)} />
      <Echelle {...f} />
    </>
  );
}

function DesAplats(f: Fiche<De<'remplissage'>>): JSX.Element {
  return (
    <>
      <Nombre {...f} nom="Teinte de noir" en="%" min={0} max={100} pas={5} lire={(e) => (1 - e.gris) * 100} ecrire={(e, v) => ({ ...e, gris: 1 - v / 100 })} />
      <Lue nom="Aire" valeurs={aires(f)} />
      <Echelle {...f} />
    </>
  );
}
