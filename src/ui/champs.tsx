import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  FAMILY_LABELS,
  FAMILY_ORDER,
  GRADE_IDS,
  PROFILES,
  type ProfileFamily,
} from '../core/catalog/index';
import type { SteelGradeId } from '../core/catalog/types';
import { aideDuChamp } from './aide';

/**
 * CHAMPS DE SAISIE PARTAGÉS.
 *
 * ⚠ Une seule définition par type de champ. Un sélecteur de profil recopié dans
 * six fiches, c'est six comportements qui divergent : l'un groupe par famille et
 * l'autre pas, l'un accepte la molette et modifie la portée du bâtiment pendant
 * qu'on fait défiler la page. Ces composants sont volontairement nus — pas de
 * style, pas de libellé — pour que chaque fiche décide de sa présentation.
 */

/**
 * Étiquette accessible, tirée du libellé que la fiche affiche à côté du champ.
 *
 * ⚠ Nus, les champs n'avaient pas de nom : un lecteur d'écran annonçait « 5 »
 * là où l'écran lit « Travées ». Chaque champ prend le texte du <dt> qui le
 * précède et, pour une sous-ligne (« — profil »), celui de sa rubrique :
 * « Poutre au vent — profil ». Un champ déjà dans un <label> garde le sien.
 */
export function libeller(el: HTMLElement | null): void {
  if (!el || el.closest('label')) return;
  const dt = el.closest('dd')?.previousElementSibling;
  if (!dt || dt.tagName !== 'DT') return;
  const { libelle, ligne } = libelleDeLaLigne(dt);
  if (libelle) el.setAttribute('aria-label', libelle);
  // L'aide du paramètre, lue par les lecteurs d'écran avec son nom.
  const aide = aideDuChamp(libelle, ligne, el.closest('.fiche')?.querySelector('h3')?.textContent ?? '');
  if (aide) el.setAttribute('aria-description', aide);
}

/** Libellé d'une ligne de fiche : « Pannes — liernes » pour la sous-ligne « — liernes ». */
export function libelleDeLaLigne(dt: Element): { libelle: string; ligne: string } {
  const texte = (dt.textContent ?? '').trim();
  const ligne = texte.replace(/^—\s*/, '');
  if (!texte.startsWith('—')) return { libelle: ligne, ligne };
  let r = dt.previousElementSibling;
  // Le repli des réglages fins n'est le libellé de personne.
  const titre = (e: Element): boolean => e.tagName === 'DT' && !e.classList.contains('reglages-fins') && !(e.textContent ?? '').trim().startsWith('—');
  while (r && !titre(r)) r = r.previousElementSibling;
  return { libelle: r ? `${(r.textContent ?? '').trim()} — ${ligne}` : ligne, ligne };
}

/**
 * Marque d'un ⓘ les lignes qui ont une aide, et y range l'explication que la
 * feuille de style affiche au survol ou au focus du champ.
 */
export function marquerLesAides(racine: ParentNode): void {
  for (const dt of racine.querySelectorAll('dl.paires > dt')) {
    if (dt.hasAttribute('data-aide') || dt.classList.contains('reglages-fins')) continue;
    const { libelle, ligne } = libelleDeLaLigne(dt);
    const aide = aideDuChamp(libelle, ligne, dt.closest('.fiche')?.querySelector('h3')?.textContent ?? '');
    if (!aide) continue;
    dt.setAttribute('data-aide', aide);
    dt.classList.add('avec-aide');
  }
}

/** Même étiquette, précisée : deux champs dans une même ligne (« M 20 × 10.9 »). */
export const libellerAvec =
  (precision: string) =>
  (el: HTMLElement | null): void => {
    libeller(el);
    if (el) el.setAttribute('aria-label', `${el.getAttribute('aria-label') ?? ''} — ${precision}`.replace(/^ — /, ''));
  };

/**
 * Champ numérique, validé à la SORTIE du champ ou sur Entrée — comme ChampTexte.
 *
 * ⚠ Valider à chaque frappe faisait passer « 6000 » par 6, 60 et 600 : trois
 * bâtiments faux, chacun reconstruit (aperçu 3D, calculs), le bandeau « Saisie
 * invalide » qui clignote, et quatre étapes d'annulation pour une seule valeur.
 * Un champ vidé valait 0. Désormais la frappe reste un brouillon ; Échap rend la
 * valeur d'origine, un champ vide la garde.
 *
 * Les flèches du clavier et du champ, elles, appliquent tout de suite : on les
 * emploie justement pour voir l'effet pas à pas.
 */
export function ChampNombre({
  valeur,
  onChange,
  pas = 1,
  min,
  max,
  unite,
  largeur = 82,
  precision,
}: {
  /** `null` : les pièces choisies n'ont pas toutes la même. */
  valeur: number | null;
  onChange: (v: number) => void;
  pas?: number;
  min?: number;
  max?: number;
  unite?: string;
  largeur?: number;
  /** Précise l'étiquette accessible : plusieurs champs sur une ligne, ou une case de tableau. */
  precision?: string;
}): JSX.Element {
  const ecrite = valeur === null ? '' : String(valeur);
  const [brouillon, setBrouillon] = useState(ecrite);
  const annule = useRef(false);
  const ref = useMemo(() => (precision ? libellerAvec(precision) : libeller), [precision]);
  const [essais, setEssais] = useState(0);
  /*
   * Le champ réaffiche la valeur du PROJET : quand elle change ailleurs (annulation,
   * ouverture de fichier), et après chaque saisie. ⚠ « 5,4 » travées, arrondies à 5
   * par la fiche, restaient écrites au-dessus d'un bâtiment de 5.
   *
   * Effet de MISE EN PAGE : un effet ordinaire passe après la touche suivante, et une
   * flèche gardée enfoncée y perdait un pas sur deux.
   */
  useLayoutEffect(() => setBrouillon(ecrite), [ecrite, essais]);
  const appliquer = (texte: string): void => {
    const v = texte.trim() === '' ? NaN : Number(texte);
    if (Number.isFinite(v) && v !== valeur) onChange(v);
    setEssais((n) => n + 1);
  };
  return (
    <>
      <input
        ref={ref}
        type="number"
        value={brouillon}
        step={pas}
        {...(valeur === null ? { placeholder: 'varie' } : {})}
        {...(min === undefined ? {} : { min })}
        {...(max === undefined ? {} : { max })}
        style={{ width: largeur, textAlign: 'right' }}
        // ⚠ Un champ numérique focalisé consomme la molette et incrémente sa
        // valeur : on modifierait la portée du bâtiment en faisant simplement
        // défiler le panneau, sans rien voir. On rend la main au défilement.
        onWheel={(e) => e.currentTarget.blur()}
        onChange={(e) => {
          setBrouillon(e.target.value);
          // Frappe au clavier : brouillon. Flèches ou boutons du champ : aucun
          // type de saisie n'est donné — on applique aussitôt.
          const type = (e.nativeEvent as InputEvent).inputType;
          if (!type) appliquer(e.target.value);
        }}
        onBlur={(e) => {
          if (annule.current) annule.current = false;
          else appliquer(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            annule.current = true;
            setBrouillon(ecrite);
            e.currentTarget.blur();
          }
        }}
      />
      {unite ? ` ${unite}` : ''}
    </>
  );
}

/**
 * Longueur, en MILLIMÈTRES comme tout le reste du logiciel.
 *
 * ⚠ La trame se saisissait en mètres et tout le reste en millimètres : on
 * tapait « 6 » pour un entraxe et « 6000 » pour une barre libre, et une
 * habitude prise d'un côté donnait une valeur mille fois fausse de l'autre. Une
 * seule unité, celle des plans et des nomenclatures ; au-delà d'un mètre, la
 * valeur se relit aussi en mètres à côté du champ.
 */
export function ChampLongueur({
  valeur,
  onChange,
  pas = 10,
  min,
  largeur = 82,
}: {
  valeur: number;
  onChange: (mm: number) => void;
  pas?: number;
  min?: number;
  largeur?: number;
}): JSX.Element {
  return (
    <>
      <ChampNombre valeur={valeur} pas={pas} {...(min === undefined ? {} : { min })} unite="mm" largeur={largeur} onChange={onChange} />
      {Math.abs(valeur) >= 1000 && <span className="equivalent"> = {(valeur / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} m</span>}
    </>
  );
}

/**
 * Champ texte, validé à la SORTIE du champ ou sur Entrée.
 *
 * ⚠ Pas à chaque frappe. L'historique enregistre une étape par modification :
 * valider à chaque caractère faisait de « Hangar de stockage » dix-huit étapes,
 * et Ctrl+Z effaçait le nom lettre par lettre. Échap rend la valeur d'origine.
 */
export function ChampTexte({
  valeur,
  onChange,
  largeur = 220,
  placeholder,
  precision,
  exige = false,
  longueur,
}: {
  valeur: string;
  onChange: (v: string) => void;
  largeur?: number | string;
  placeholder?: string;
  /** Caractères au plus. */
  longueur?: number;
  /** Il faut un texte : vidé, le champ rend celui qu'il avait. */
  exige?: boolean;
  /** Précise l'étiquette accessible quand plusieurs champs partagent une ligne. */
  precision?: string;
}): JSX.Element {
  const [brouillon, setBrouillon] = useState(valeur);
  // ⚠ Échap pose ce drapeau AVANT de quitter le champ : sans lui, la sortie
  // validait le texte tapé — exactement ce qu'Échap devait abandonner.
  const annule = useRef(false);
  const ref = useMemo(() => (precision ? libellerAvec(precision) : libeller), [precision]);
  // Une valeur changée ailleurs (annulation, ouverture de fichier) l'emporte.
  useEffect(() => setBrouillon(valeur), [valeur]);
  const valider = (): void => {
    if (annule.current) {
      annule.current = false;
      return;
    }
    const v = brouillon.trim();
    if (v === '' && exige) setBrouillon(valeur);
    else if (v !== valeur) onChange(v);
  };
  return (
    <input
      ref={ref}
      type="text"
      value={brouillon}
      {...(placeholder ? { placeholder } : {})}
      {...(longueur ? { maxLength: longueur } : {})}
      style={{ width: largeur }}
      onChange={(e) => setBrouillon(e.target.value)}
      onBlur={valider}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          annule.current = true;
          setBrouillon(valeur);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/**
 * Texte de plusieurs lignes, validé à la SORTIE du champ — comme ChampTexte, et
 * pour la même raison. Entrée va à la ligne ; Échap rend le texte d'origine.
 */
export function ChampTexteLong({
  valeur,
  onChange,
  lignes = 3,
  placeholder,
}: {
  valeur: string;
  onChange: (v: string) => void;
  lignes?: number;
  placeholder?: string;
}): JSX.Element {
  const [brouillon, setBrouillon] = useState(valeur);
  const annule = useRef(false);
  useEffect(() => setBrouillon(valeur), [valeur]);
  return (
    <textarea
      ref={libeller}
      rows={lignes}
      value={brouillon}
      {...(placeholder ? { placeholder } : {})}
      onChange={(e) => setBrouillon(e.target.value)}
      onBlur={() => {
        if (annule.current) {
          annule.current = false;
          return;
        }
        const v = brouillon.trim();
        if (v !== valeur) onChange(v);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        annule.current = true;
        setBrouillon(valeur);
        e.currentTarget.blur();
      }}
    />
  );
}

/**
 * Sélecteur de profil, groupé par famille comme dans le catalogue.
 *
 * `familles` restreint la liste : on ne propose pas un tube rond en poteau de
 * portique ni un IPE 600 en lierne. Sans restriction, la liste des 232 profils
 * rend le choix pénible là où trois familles suffisent.
 */
export function ChampProfil({
  valeur,
  onChange,
  familles,
}: {
  /** `null` : les pièces choisies n'ont pas toutes le même. */
  valeur: string | null;
  onChange: (v: string) => void;
  familles?: readonly ProfileFamily[];
}): JSX.Element {
  const ordre = familles ?? FAMILY_ORDER;
  // Un profil hors des familles proposées reste affichable : un projet ancien ou
  // un fichier édité à la main ne doit pas voir sa valeur remplacée en silence.
  const horsListe = valeur !== null && !PROFILES.some((p) => p.id === valeur && ordre.includes(p.family));

  return (
    <select ref={libeller} value={valeur ?? ''} onChange={(e) => onChange(e.target.value)}>
      {valeur === null && (
        <option value="" disabled>
          varie
        </option>
      )}
      {horsListe && <option value={valeur}>{valeur}</option>}
      {ordre.map((f) => {
        const liste = PROFILES.filter((p) => p.family === f);
        if (liste.length === 0) return null;
        return (
          <optgroup key={f} label={FAMILY_LABELS[f]}>
            {liste.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
}

export function ChampNuance({
  valeur,
  onChange,
}: {
  /** `null` : les pièces choisies n'ont pas toutes la même. */
  valeur: SteelGradeId | null;
  onChange: (v: SteelGradeId) => void;
}): JSX.Element {
  return (
    <select ref={libeller} value={valeur ?? ''} onChange={(e) => onChange(e.target.value as SteelGradeId)}>
      {valeur === null && (
        <option value="" disabled>
          varie
        </option>
      )}
      {GRADE_IDS.map((g) => (
        <option key={g} value={g}>
          {g}
        </option>
      ))}
    </select>
  );
}

/** Liste déroulante sur un type fermé : le libellé est distinct de la valeur. */
export function ChampChoix<T extends string>({
  valeur,
  onChange,
  options,
}: {
  valeur: T;
  onChange: (v: T) => void;
  options: readonly (readonly [T, string])[];
}): JSX.Element {
  // Le libellé complet en infobulle : dans une fiche étroite, le choix est tronqué.
  const choisi = options.find(([v]) => v === valeur)?.[1];
  return (
    <select ref={libeller} value={valeur} title={choisi} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, libelle]) => (
        <option key={v} value={v}>
          {libelle}
        </option>
      ))}
    </select>
  );
}

export function Bascule({
  valeur,
  onChange,
}: {
  valeur: boolean;
  onChange: (v: boolean) => void;
}): JSX.Element {
  return <input ref={libeller} type="checkbox" checked={valeur} onChange={(e) => onChange(e.target.checked)} />;
}

/** Familles usuelles par emploi : ce qui se pose réellement en atelier. */
export const FAMILLES_POTEAU: readonly ProfileFamily[] = ['HEA', 'HEB', 'HEM', 'IPE'];
export const FAMILLES_TRAVERSE: readonly ProfileFamily[] = ['IPE', 'HEA', 'HEB'];
export const FAMILLES_JARRET: readonly ProfileFamily[] = ['IPE', 'HEA', 'HEB', 'HEM'];
/*
 * ⚠ Le FORMÉ À FROID vient en tête pour les pannes et les lisses, parce que
 * c'est ce qui se pose. Un Z 200×2,0 tient le même moment qu'un IPE 120 pour
 * 5,9 kg/m contre 10,4 : sur les trois cents pannes d'un hangar, l'écart se
 * compte en tonnes. Les laminés restent proposés — ils servent encore sur les
 * grandes portées et sous charges lourdes — mais après.
 */
export const FAMILLES_PANNE: readonly ProfileFamily[] = ['Z', 'C', 'IPE', 'UPE', 'UPN'];
export const FAMILLES_LISSE: readonly ProfileFamily[] = ['C', 'Z', 'UPE', 'UPN', 'IPE'];
export const FAMILLES_TREILLIS: readonly ProfileFamily[] = ['L', 'LI', 'CHS', 'SHS', 'RHS', 'UPE'];
export const FAMILLES_CONTREVENTEMENT: readonly ProfileFamily[] = ['CHS', 'L', 'ROND', 'SHS'];
