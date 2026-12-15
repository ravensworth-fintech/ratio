// Rough kitchen conversions used ONLY to suggest gram amounts when a recipe line has no weight.
// Every value built from this is shown as an estimate and can be edited before importing.
export const CUP_G: [RegExp, number][] = [
  [/\bhalf and half\b/, 242], [/\b(heavy|whipping) cream\b/, 238], [/\bcream cheese\b/, 232], [/\bsour cream\b/, 240],
  [/\b(water|broth|stock)\b/, 240], [/\bmilk\b/, 244], [/\byogurt\b/, 245], [/\bmayo/, 220],
  [/\bbutter\b/, 227], [/\boil\b/, 216], [/\bhoney\b/, 340], [/\bmaple syrup\b/, 315],
  [/\b(powdered|confectioners)\b.*\bsugar\b/, 120], [/\bbrown sugar\b/, 213], [/\bsugar\b/, 200],
  [/\bmasa\b/, 115], [/\bflour\b/, 125], [/\boats?\b/, 85], [/\blentils?\b/, 192], [/\brice\b/, 185],
  [/\bchocolate chips?\b/, 170], [/\bparmes[a-z]*n\b/, 100], [/\bcheese\b/, 113], [/\bbread ?crumbs\b/, 108],
  [/\bcocoa\b/, 85], [/\bcorn ?starch\b/, 128], [/\bsoy sauce\b/, 255], [/\bvinegar\b/, 239],
  [/\bketchup\b/, 240], [/\btomato paste\b/, 262], [/\bmustard\b/, 250], [/\bjuice\b/, 244],
  [/\balmonds?\b/, 130], [/\b(sunflower|pumpkin) seeds?\b/, 135], [/\bcranberries\b/, 120],
];

// Grams per teaspoon for common dry flavourings (tablespoon = 3 teaspoons).
export const TSP_G: [RegExp, number][] = [
  [/\bsalt\b/, 6], [/\bbaking (soda|powder)\b/, 4.6], [/\bvanilla\b/, 4.2],
  [/\b(powder|paprika|cumin|oregano|thyme|basil|parsley|rosemary|pepper|cinnamon|coriander|cardamom|nutmeg|cloves|cayenne|masala|turmeric|tumeric|allspice|seasoning|flakes|ginger)\b/, 2.5],
];

// Grams for one whole item when a line is just "2 large eggs", "1 medium onion".
export const COUNT_G: [RegExp, number][] = [
  [/\beggs?\b/, 50], [/\bonions?\b/, 110], [/\bcarrots?\b/, 61], [/\bjalape/, 14], [/\bserrano|\bserano/, 6],
  [/\bpoblanos?\b/, 120], [/\blimes?\b/, 67], [/\bturnips?\b/, 122], [/\bbell pepper/, 119], [/\btomatillos?\b/, 34],
];

// Spices, seasonings and baking basics are assumed to be on hand, so they never count as "missing".
const STAPLE_RE = /\b(salt|pepper|paprika|cumin|oregano|thyme|basil|rosemary|sage|dill|cinnamon|coriander|cardamom|nutmeg|allspice|cayenne|masala|turmeric|tumeric|seasoning|spice|spices|flakes|bay leaf|baking soda|baking powder|vanilla|ginger|garlic powder|onion powder|chili powder|mustard powder|ground cloves?)\b/;
export function isStaple(name: string): boolean {
  const n = name.toLowerCase();
  if (/\bpepper jack\b/.test(n)) return false;
  if (/\b(bell|poblano|jalape\w*|serrano|serano|chili|chile|green|red|yellow|orange|hot|banana)\s+peppers?\b/.test(n) && !/flakes/.test(n)) return false;
  return STAPLE_RE.test(n);
}
