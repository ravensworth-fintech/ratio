import type { Ingredient } from "./recipes";

export type SlotType = "meal" | "snack";
export type SlotRef = { date: string; type: SlotType; index: number };
// An entry keeps its own copy of the amounts, so adjusting it never changes the saved recipe.
export type Entry = {
  id: string; plan_date: string; slot_type: SlotType; slot_index: number;
  title: string; recipe_id: string | null; ingredients: Ingredient[];
};
export type RecipeLite = { id: string; title: string; servings: number; ingredients: Ingredient[] };

export const slotKey = (s: SlotRef) => `${s.date}|${s.type}|${s.index}`;
export const parseSlotKey = (k: string): SlotRef => { const [date, type, index] = k.split("|"); return { date, type: type as SlotType, index: +index }; };
export const slotLabel = (type: SlotType, index: number) => `${type === "meal" ? "Meal" : "Snack"} ${index}`;
