/**
 * MÉTRIQUES DE TEXTE — la largeur réelle d'une ligne en Helvetica.
 *
 * ⚠ Les planches estiment la largeur d'un texte à 0,62 hauteur par caractère :
 * cela suffit pour réserver une case, pas pour composer un paragraphe. « illicite »
 * et « WAGON » ont le même nombre de lettres et vont du simple au triple. Un
 * document rédigé (le devis) coupe ses lignes sur la largeur vraie, celle des
 * tables Adobe (AFM) que suivent l'écran, l'imprimante et le PDF — Arial et
 * Liberation Sans ont les mêmes chasses.
 */

/** Corps de police pour une hauteur nominale de dessin : le même à l'écran et au PDF. */
export const CORPS_PAR_HAUTEUR = 1.35;

/** Chasses AFM, en millièmes de corps, chacune suivie des caractères qui l'ont. */
type Table = readonly (readonly [number, string])[];

const MAIGRE: Table = [
  [191, "'"],
  [222, 'ijl‚‘’'],
  [260, '|¦'],
  [278, ' !,./:;I[\\]ft·ÌÍÎÏìíîï'],
  [333, '()-`r¡¨¯´¸ˆ‹›˜²³¹„“”'],
  [334, '{}'],
  [350, '•'],
  [355, '"'],
  [365, 'º'],
  [370, 'ª'],
  [389, '*'],
  [400, '°'],
  [469, '^'],
  [500, 'Jcksvxyzçýÿšž'],
  [537, '¶'],
  [556, '#$0123456789?L_abdeghnopqu¢£¤¥§«µ»àáâãäåèéêëðñòóôõöùúûüþ€ƒ†‡–'],
  // « − » et « → » sortent « - » et « -> » au PDF : la plus large des deux écritures.
  [584, '+<=>~¬±×÷−'],
  [611, 'FTZ¿ßøŽ'],
  [667, 'ABEKPSVXY&ÀÁÂÃÄÅÈÉÊËÝÞŠŸ'],
  [722, 'CDHNRUwÇÐÑÙÚÛÜ'],
  [737, '©®'],
  [778, 'GOQÒÓÔÕÖØ'],
  [833, 'Mm'],
  [834, '¼½¾'],
  [889, '%æ'],
  [944, 'Wœ'],
  [1000, 'Æ…‰—™Œ→'],
  [1015, '@'],
];

const GRAS: Table = [
  [238, "'"],
  [278, ' ,./I\\ijl·ÌÍÎÏìíîï‚‘’'],
  [280, '|¦'],
  [333, '!()-:;[]`ft¡¨¯´¸ˆ‹›˜²³¹'],
  [350, '•'],
  [365, 'º'],
  [370, 'ª'],
  [389, '*r{}'],
  [400, '°'],
  [474, '"'],
  [500, 'zž„“”'],
  [556, '#$0123456789J_aceksvxy¢£¤¥§«¶»àáâãäåçèéêëýÿš€ƒ†‡–'],
  [584, '+<=>^~¬±×÷−'],
  [611, '?FLTZbdghnopquµ¿ßðñòóôõöøùúûüþŽ'],
  [667, 'EPSVXYÈÉÊËÝÞŠŸ'],
  [722, '&ABCDHKNRUÀÁÂÃÄÅÇÐÑÙÚÛÜ'],
  [737, '©®'],
  [778, 'GOQwÒÓÔÕÖØ'],
  [833, 'M'],
  [834, '¼½¾'],
  [889, '%mæ'],
  [944, 'Wœ'],
  [975, '@'],
  [1000, 'Æ…‰—™Œ→'],
];

const index = (t: Table): ReadonlyMap<string, number> => new Map(t.flatMap(([w, cs]) => [...cs].map((c) => [c, w] as const)));
const CHASSES = { maigre: index(MAIGRE), gras: index(GRAS) };

/** Chasse d'un caractère, en millièmes de corps. */
export function chasse(c: string, gras = false): number {
  const t = gras ? CHASSES.gras : CHASSES.maigre;
  // Espaces insécables, fines ou non : l'imprimeur les écrit comme une espace.
  if (/\s/.test(c)) return 278;
  // Un caractère hors table prend une chasse large : mieux vaut couper trop tôt que déborder.
  return t.get(c) ?? 722;
}

/** Largeur d'un texte (mm papier) pour une hauteur de caractère donnée. */
export function largeurTexte(texte: string, hauteur: number, gras = false): number {
  let w = 0;
  for (const c of texte) w += chasse(c, gras);
  return (w / 1000) * hauteur * CORPS_PAR_HAUTEUR;
}

/**
 * Ce qu'une fin de ligne ne sépare pas : un mot et la ponctuation qui le suit (» : ; ? ! %),
 * un guillemet ouvrant et ce qu'il ouvre, les facteurs d'une dimension.
 */
function motsDe(paragraphe: string): string[] {
  const mots: string[] = [];
  for (const mot of paragraphe.split(/ +/)) {
    const precedent = mots.at(-1);
    if (precedent !== undefined && (/^[»:;?!%×]/.test(mot) || /[«×]$/.test(precedent))) mots[mots.length - 1] = `${precedent} ${mot}`;
    else mots.push(mot);
  }
  return mots;
}

/**
 * Découpe un texte en lignes qui tiennent dans `largeur` (mm).
 *
 * Les retours à la ligne saisis sont gardés. Seule l'espace ordinaire coupe :
 * « 20 000 » ou « 30 m » ne se séparent pas de leur unité quand l'espace est
 * insécable. Un mot plus long que la ligne est coupé au caractère.
 */
export function couperEnLignes(texte: string, largeur: number, hauteur: number, gras = false): string[] {
  const out: string[] = [];
  for (const paragraphe of texte.split('\n')) {
    let ligne = '';
    for (const mot of motsDe(paragraphe)) {
      const essai = ligne === '' ? mot : `${ligne} ${mot}`;
      if (largeurTexte(essai, hauteur, gras) <= largeur) {
        ligne = essai;
        continue;
      }
      if (ligne !== '') out.push(ligne);
      ligne = '';
      for (const c of mot) {
        if (ligne !== '' && largeurTexte(ligne + c, hauteur, gras) > largeur) {
          out.push(ligne);
          ligne = '';
        }
        ligne += c;
      }
    }
    out.push(ligne);
  }
  return out;
}
