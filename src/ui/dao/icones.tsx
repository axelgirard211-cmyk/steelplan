/**
 * ICÔNES DES COMMANDES 3D.
 *
 * Une seule convention, lisible sans légende : ce qui EST là est à l'encre du texte ;
 * ce que la commande FAIT est à la couleur d'accent. On reconnaît ainsi la coupe
 * dans la barre, le trou dans la tôle, la copie à côté de l'original.
 */
const TRACES: Readonly<Record<string, { readonly la?: string; readonly fait?: string; readonly plein?: string; readonly tirets?: string }>> = {
  barre: { fait: 'M4.8 13.2 13.2 4.8M6.8 15.2 15.2 6.8', la: 'M3 11.8 8.2 17M11.8 3 17 8.2' },
  tole: { fait: 'M3.5 16.5V8.5L9 3.5h7.5v13Z' },
  rectangle: { fait: 'M3.5 5.5h13v9h-13Z', plein: 'M2 4h3v3H2ZM15 13h3v3h-3Z' },
  platine: { la: 'M2.5 6.5h10.5M2.5 13.5h10.5M2.5 8.5h10.5M2.5 11.5h10.5', fait: 'M13.5 3.5h3v13h-3Z' },
  raidisseur: { la: 'M4 2.5v15M6 2.5v15M14 2.5v15M16 2.5v15', fait: 'M6 7.5h8M6 12.5h8' },
  souder: { la: 'M3 16.5h14M8.5 16.5V3.5', plein: 'M8.5 16.5v-6l6 6Z' },

  deplacer: { fait: 'M10 2.8v14.4M2.8 10h14.4M7.9 4.9 10 2.8l2.1 2.1M7.9 15.1 10 17.2l2.1-2.1M4.9 7.9 2.8 10l2.1 2.1M15.1 7.9l2.1 2.1-2.1 2.1' },
  copier: { la: 'M12 6.5V3.5H3.5V12h3', fait: 'M8 8h8.5v8.5H8Z' },
  rotation: { la: 'M10 10h.01M10 10h6.5', fait: 'M14.7 5.2A6.8 6.8 0 1 0 16.6 11.6M15 2v3.4h-3.4' },
  miroir: { la: 'M8 5v10H2.5Z', tirets: 'M10 2.5v15', fait: 'M12 5v10h5.5Z' },
  etirer: { la: 'M9 6.5H3v7h6', fait: 'M9 6.5h4.5v7H9M14.5 10h3M16 8.2l1.8 1.8-1.8 1.8' },
  reseau: { la: 'M3 3h4v4H3Z', fait: 'M8.8 3h4v4h-4ZM3 8.8h4v4H3ZM8.8 8.8h4v4h-4ZM14.8 5H17M5 14.8V17M14.8 10.8H17M10.8 14.8V17' },
  decaler: { la: 'M3 16.5V3.5h12.5', fait: 'M7 16.5v-9h8.5' },
  aligner: { la: 'M3 17h14', tirets: 'M4.5 9.5 12 3l3.2 3.7-7.6 6.5Z', fait: 'M4 11.8h11.5V17H4Z' },
  effacer: { la: 'M7.5 16.5 3.6 12.6a1.4 1.4 0 0 1 0-2l6.8-6.8a1.4 1.4 0 0 1 2 0l3.8 3.8a1.4 1.4 0 0 1 0 2l-6.9 6.9ZM6.9 7.3l5.8 5.8', fait: 'M7.5 16.5H17' },

  ajuster: { la: 'M12.5 2.5v15', fait: 'M2.5 8h10M2.5 12h10', tirets: 'M14 8h4M14 12h4' },
  raccorder: { la: 'M4 17V9.5M8 17v-7M10 8h7M9.5 4H17', fait: 'M4 9.5V4h5.5M8 10V8h2M4 4l4 4' },
  couper: { la: 'M2.5 7.5H8M2.5 12.5H8M12 7.5h5.5M12 12.5h5.5', fait: 'M10 2.5v3M10 8.5v3M10 14.5v3' },
  joindre: { la: 'M2.5 7.5H7M2.5 12.5H7M13 7.5h4.5M13 12.5h4.5', fait: 'M7 7.5h6M7 12.5h6M10 5.5v9' },
  longueur: { la: 'M3 11.5h14v4.5H3Z', fait: 'M3 3v6M17 3v6M3 6h14M5.2 4.3 3 6l2.2 1.7M14.8 4.3 17 6l-2.2 1.7' },
  percer: { la: 'M3 3h14v14H3Z', fait: 'M13.4 10a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 0 1 6.8 0ZM10 8.4v3.2M8.4 10h3.2' },
  gruger: { la: 'M2.5 4H10M10 8.5h5.5V16h-13M2.5 6h7.5', fait: 'M10 4v4.5h5.5', tirets: 'M10 4h5.5v4.5' },

  changer: { la: 'M3 5.5h5M12 5.5h5M3 10h1.5M8.5 10H17M3 14.5h8M15 14.5h2', fait: 'M12 5.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8.5 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM15 14.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z' },
  copierprop: { la: 'M11.5 10.5 17 5a1.8 1.8 0 0 0-2.5-2.5L9 8M9 8l2.5 2.5-1.7 1.7L7.3 9.7Z', fait: 'M7.3 9.7 3 16.5l6.8-4.3' },
  semblables: { la: 'M3 3h4.5M5.2 3v5M3 8h4.5', fait: 'M12 3h4.5M14.2 3v5M12 8h4.5M3 12h4.5M5.2 12v5M3 17h4.5M12 12h4.5M14.2 12v5M12 17h4.5' },
  chercher: { la: 'M13 8.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM11.8 11.8 17 17', fait: 'M7 6.7h3M8.5 6.7v3.6M7 10.3h3' },
  mesurer: { la: 'M2.8 13.2 13.2 2.8l4 4L6.8 17.2Z', fait: 'M5.6 10.4l1.8 1.8M8.4 7.6l1.8 1.8M11.2 4.8 13 6.6' },
  isoler: { tirets: 'M3 3h14v14H3Z', fait: 'M7 7h6v6H7Z' },
  masquer: { la: 'M2.5 10S5 5 10 5s7.5 5 7.5 5-2.5 5-7.5 5-7.5-5-7.5-5ZM12 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z', fait: 'M4 16.5 16 3.5' },
  afficher: { la: 'M2.5 10S5 5 10 5s7.5 5 7.5 5-2.5 5-7.5 5-7.5-5-7.5-5Z', fait: 'M12.2 10a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0Z' },
  zoom: { la: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4', fait: 'M7 7h6v6H7Z' },
  plan: { fait: 'M2.5 14 7 8.5h10.5L13 14Z', la: 'M10 11.2V3M8.2 4.8 10 3l1.8 1.8' },
  rendre: { la: 'M4 17V9.5L10 5l6 4.5V17', fait: 'M7 13.5h5a2 2 0 0 0 0-4H8M9.6 7.8 7.9 9.5l1.7 1.7' },

  annuler: { la: 'M4 8h8.5a4 4 0 0 1 0 8H8M7 4.8 3.8 8 7 11.2' },
  retablir: { la: 'M16 8H7.5a4 4 0 0 0 0 8H12M13 4.8 16.2 8 13 11.2' },
};

export function IconeCommande({ nom, taille = 20 }: { nom: string; taille?: number }): JSX.Element {
  const t = TRACES[nom] ?? {};
  return (
    <svg className="icone-commande" width={taille} height={taille} viewBox="0 0 20 20" aria-hidden="true">
      {t.la && <path d={t.la} />}
      {t.tirets && <path className="tirets" d={t.tirets} />}
      {t.fait && <path className="fait" d={t.fait} />}
      {t.plein && <path className="plein" d={t.plein} />}
    </svg>
  );
}

/** Commandes qui ont leur icône : la barre d'outils n'en montre pas sans. */
export const AVEC_ICONE: ReadonlySet<string> = new Set(Object.keys(TRACES));
