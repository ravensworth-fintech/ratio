import type { SupabaseClient } from "@supabase/supabase-js";

export type Unit = "g" | "mg" | "kcal";
export type Macro = { key: string; label: string; unit: Unit; target: number | null; is_core: boolean; sort_order: number };

// Starting values only. Replace them with your own targets.
export const DEFAULTS: Macro[] = [
  { key: "calories", label: "Calories", unit: "kcal", target: 2000, is_core: true, sort_order: 0 },
  { key: "protein", label: "Protein", unit: "g", target: 150, is_core: true, sort_order: 1 },
  { key: "fat", label: "Fat", unit: "g", target: 65, is_core: true, sort_order: 2 },
  { key: "carbs", label: "Carbs", unit: "g", target: 200, is_core: true, sort_order: 3 },
  { key: "fiber", label: "Fiber", unit: "g", target: 30, is_core: true, sort_order: 4 },
];

// Loads the user's macro list, creating the defaults the first time.
export async function loadMacros(sb: SupabaseClient, uid: string): Promise<{ macros: Macro[]; error?: string }> {
  let { data, error } = await sb.from("macro_defs").select("*").order("sort_order");
  if (error) return { macros: [], error: error.message };
  if (!data || data.length === 0) {
    await sb.from("macro_defs").insert(DEFAULTS.map((m) => ({ ...m, user_id: uid })));
    ({ data } = await sb.from("macro_defs").select("*").order("sort_order"));
  }
  return { macros: (data ?? []) as Macro[] };
}
