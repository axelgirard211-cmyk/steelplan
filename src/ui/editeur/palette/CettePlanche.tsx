import { FORMATS, type SheetFormat } from '../../../core/drawing/layout';
import type { FeuilleAjoutee } from '../../../core/drawing/planchesAjoutees';
import { POSTES } from '../../../core/drawing/postes';
import { ECHELLES, libelleEchelle } from '../../../core/drawing/scale';
import { ChampChoix, ChampTexte } from '../../champs';
import { Ligne, Rubrique } from '../../dao/Champs';
import { retirerLaPlanche } from '../depot';
import type { Session } from '../session';

const formats = (Object.keys(FORMATS) as SheetFormat[]).map((f) => [f, `${f} · ${FORMATS[f].largeur} × ${FORMATS[f].hauteur}`] as const);
const echelles = [...ECHELLES.map((k) => [String(k), libelleEchelle(k)] as const), ['0', 'Sans échelle'] as const];

/** UNE PLANCHE QUE L'ON A AJOUTÉE : son titre, sa feuille, et ceux qui la reçoivent. Rien, pour les autres : elles viennent du modèle. */
export function CettePlanche({ session }: { session: Session }): JSX.Element | null {
  const { sheet, retouches: r } = session.planche();
  if (!r?.feuille) return null;
  const { titre = sheet.titre, feuille } = r;
  const { modele, ...libre } = feuille;
  const changer = (x: Partial<FeuilleAjoutee>): void => session.changerLaFeuille(titre, { ...feuille, ...x });
  // Une planche que personne ne reçoit part au bureau d'études : autant qu'il soit coché.
  const remettre = (postes: FeuilleAjoutee['postes']): void => changer({ postes: postes.length > 0 ? postes : ['bureau'] });
  const recoivent = POSTES.filter((p) => feuille.postes.includes(p.id));
  return (
    <Rubrique titre="Cette planche">
      <p className="note">Vous l’avez ajoutée au dossier. Dessinez-y, ou collez-y ce que vous avez copié d’une autre planche : Ctrl+C là-bas, Ctrl+V ici.</p>
      <dl className="paires">
        <Ligne nom="Titre">
          <ChampTexte valeur={titre} exige longueur={120} largeur="100%" onChange={(t) => session.changerLaFeuille(t, feuille)} />
        </Ligne>
        <Ligne nom="Format">
          <ChampChoix valeur={feuille.format} options={formats} onChange={(format) => changer({ format })} />
        </Ligne>
        <Ligne nom="Échelle">
          <ChampChoix valeur={String(feuille.echelle)} options={echelles} onChange={(k) => changer({ echelle: Number(k) })} />
        </Ligne>
      </dl>
      <details className="planche-postes">
        <summary>Remise à : {recoivent.map((p) => p.libelle).join(', ')}</summary>
        {POSTES.map(({ id, libelle }) => (
          <label key={id}>
            <input type="checkbox" checked={feuille.postes.includes(id)} onChange={(e) => remettre(POSTES.map((p) => p.id).filter((p) => (p === id ? e.target.checked : feuille.postes.includes(p))))} /> {libelle}
          </label>
        ))}
      </details>
      <label className="planche-suivie">
        <input type="checkbox" checked={modele !== undefined} onChange={(e) => session.changerLaFeuille(titre, e.target.checked ? { ...libre, modele: sheet.modele ?? '' } : libre)} />
        <span>La signaler à revoir quand le modèle change : ce que vous y dessinez ne le suit pas.</span>
      </label>
      <button type="button" className="plat" onClick={() => retirerLaPlanche(r)} title="Avec ce que vous y avez dessiné. Ctrl+Z la rend.">
        Retirer la planche du dossier
      </button>
    </Rubrique>
  );
}
