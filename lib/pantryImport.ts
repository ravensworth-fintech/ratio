import { G_PER_OZ, round } from "./units";
import type { Macro } from "./macros";

export type Hint = "g" | "mg" | "oz" | "kcal" | null;

// Reads a unit out of a column header: "Sodium (mg)", "protein_g", "Energy kcal"
export function unitHint(header: string): Hint {
  const m = header.toLowerCase().match(/(?:^|[\s_(])(mg|oz|kcal|g)(?:[)\s_]|$)/);
  return m ? (m[1] as Hint) : null;
}

export function parseNum(s: string): number {
  let t = (s ?? "").trim().replace(/^<\s*/, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  return parseFloat(t);
}

// Converts a value written in the header's unit into the macro's own unit.
export function convert(n: number, hint: Hint, to: Macro["unit"]): number {
  if (!hint || hint === "kcal" || to === "kcal") return n;
  const g = hint === "g" ? n : hint === "mg" ? n / 1000 : n * G_PER_OZ;
  return round(to === "g" ? g : g * 1000, 3);
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "macro";

export function cleanLabel(header: string): string {
  const t = header.replace(/\(.*?\)/g, " ").replace(/[_\s]+/g, " ").trim().replace(/ (mg|oz|kcal|g)$/i, "").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "Macro";
}

const norm = (h: string) =>
  h.toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim().replace(/ (mg|oz|kcal|g)$/, "");

const SYNONYMS: Record<string, string[]> = {
  calories: ["calories", "calorie", "energy", "kcal", "cal", "energy kcal"],
  protein: ["protein", "proteins"],
  fat: ["fat", "total fat", "total lipid fat", "fats"],
  carbs: ["carbs", "carb", "carbohydrate", "carbohydrates", "total carbohydrate", "carbohydrate by difference"],
  fiber: ["fiber", "fibre", "dietary fiber", "total dietary fiber"],
};

// Picks a starting action for each column; the person can change it before importing.
export function guess(header: string, macros: Macro[], values: string[]): string {
  const n = norm(header);
  const hint = unitHint(header);
  if (["name", "food", "item", "description", "food name", "ingredient"].includes(n)) return "name";
  if (["serving", "serving size", "portion", "portion size", "grams", "weight"].includes(n)) return hint === "oz" ? "serving_oz" : "serving_g";
  if (["in stock", "stock", "have it", "have"].includes(n)) return "stock";
  for (const m of macros) {
    const names = [m.label.toLowerCase(), m.key.replace(/_/g, " "), ...(SYNONYMS[m.key] ?? [])];
    if (names.includes(n)) return `macro:${m.key}`;
  }
  const filled = values.filter((v) => v.trim() !== "");
  const numeric = filled.filter((v) => !isNaN(parseNum(v))).length;
  if (filled.length > 0 && numeric / filled.length >= 0.6) {
    return hint === "mg" ? "new:mg" : hint === "kcal" ? "new:kcal" : "new:g";
  }
  return "ignore";
}
