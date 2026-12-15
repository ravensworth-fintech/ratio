export type Ingredient = { food_id: string; grams: number };
import { isStaple } from "./kitchen";

export type FoodLite = {
  id: string; name: string; serving_g: number; nutrients: Record<string, number>; in_stock: boolean; always_have?: boolean;
};
// True when you can count on having it: in stock, marked "always on hand", or a spice/seasoning.
export const isOnHand = (f: FoodLite | undefined): boolean => !!f && (f.in_stock || !!f.always_have || isStaple(f.name));
export type Recipe = {
  id: string; title: string; servings: number; ingredients: Ingredient[];
  steps: string; source_url: string | null; source: string;
  category?: string | null; original_text?: string | null;
};

// Adds up each macro across the ingredients, scaled from the pantry food's serving size.
export function recipeTotals(ings: Ingredient[], foods: Map<string, FoodLite>): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const ing of ings) {
    const f = foods.get(ing.food_id);
    if (!f || !(f.serving_g > 0)) continue;
    const scale = ing.grams / f.serving_g;
    for (const [k, v] of Object.entries(f.nutrients ?? {})) totals[k] = (totals[k] ?? 0) + v * scale;
  }
  return totals;
}
