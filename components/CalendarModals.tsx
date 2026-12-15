"use client";
import { ReactNode, useEffect, useMemo, useState } from "react";
import { G_PER_OZ, round } from "@/lib/units";
import type { Macro } from "@/lib/macros";
import { FoodLite, Ingredient, isOnHand, recipeTotals } from "@/lib/recipes";
import { RecipeLite, SlotRef, slotLabel } from "@/lib/plan";
import { WUnit, fmt, unitText } from "@/lib/format";

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/50 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="mt-8 w-full max-w-lg rounded-lg bg-card p-5">
        <h2 className="mb-4 text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function MacroLine({ totals, macros, unit }: { totals: Record<string, number>; macros: Macro[]; unit: WUnit }) {
  return (
    <p className="text-sm text-muted">
      {macros.map((m) => `${fmt(m, totals[m.key] ?? 0, unit)} ${m.unit === "kcal" ? "kcal" : `${unitText(m, unit)} ${m.label.toLowerCase()}`}`).join(" · ")}
    </p>
  );
}

const box = "rounded-md border border-line px-3 py-2";

export function AddEntryModal({ slot, recipes, foods, foodMap, macros, unit, onAdd, onClose }: {
  slot: SlotRef; recipes: RecipeLite[]; foods: FoodLite[]; foodMap: Map<string, FoodLite>; macros: Macro[]; unit: WUnit;
  onAdd: (d: { title: string; recipe_id: string | null; ingredients: Ingredient[] }) => void; onClose: () => void;
}) {
  const [mode, setMode] = useState<"recipe" | "food">(recipes.length ? "recipe" : "food");
  const [recipeId, setRecipeId] = useState("");
  const [portion, setPortion] = useState("1");
  const [foodId, setFoodId] = useState("");
  const [amount, setAmount] = useState("");
  const [aUnit, setAUnit] = useState<"g" | "oz" | "serving">("g");

  const recipe = recipes.find((r) => r.id === recipeId);
  const food = foodMap.get(foodId);
  const ingredients: Ingredient[] = useMemo(() => {
    if (mode === "recipe") {
      const p = parseFloat(portion);
      if (!recipe || !(p > 0)) return [];
      return recipe.ingredients.map((i) => ({ food_id: i.food_id, grams: round((i.grams / recipe.servings) * p, 2) }));
    }
    const n = parseFloat(amount);
    if (!food || !(n > 0)) return [];
    return [{ food_id: food.id, grams: round(aUnit === "g" ? n : aUnit === "oz" ? n * G_PER_OZ : n * food.serving_g, 2) }];
  }, [mode, recipe, portion, food, amount, aUnit]);
  const totals = recipeTotals(ingredients, foodMap);
  const out = [...new Set(ingredients.filter((i) => !isOnHand(foodMap.get(i.food_id))).map((i) => foodMap.get(i.food_id)?.name ?? "a removed food"))];

  return (
    <Modal title={`Add to ${slotLabel(slot.type, slot.index)}`} onClose={onClose}>
      <div className="mb-4 flex overflow-hidden rounded-md border border-line text-sm">
        {(["recipe", "food"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} className={`flex-1 py-2 ${mode === m ? "bg-ink text-white" : "text-muted"}`}>
            {m === "recipe" ? "A recipe" : "A pantry food"}
          </button>
        ))}
      </div>

      {mode === "recipe" ? (
        <div className="space-y-3">
          <select aria-label="Recipe" className={`${box} w-full`} value={recipeId} onChange={(e) => setRecipeId(e.target.value)}>
            <option value="">Choose a recipe…</option>
            {recipes.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm">Servings you will eat
            <input inputMode="decimal" value={portion} onChange={(e) => setPortion(e.target.value)} className={`${box} w-20 text-right`} />
          </label>
        </div>
      ) : (
        <div className="space-y-3">
          <select aria-label="Pantry food" className={`${box} w-full`} value={foodId}
            onChange={(e) => { setFoodId(e.target.value); const f = foodMap.get(e.target.value); setAmount(f ? String(round(f.serving_g, 1)) : ""); setAUnit("g"); }}>
            <option value="">Choose a food…</option>
            {foods.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <div className="flex items-center gap-2">
            <input aria-label="Amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${box} w-24 text-right`} />
            <select aria-label="Unit" className={box} value={aUnit} onChange={(e) => setAUnit(e.target.value as "g" | "oz" | "serving")}>
              <option value="g">g</option><option value="oz">oz</option><option value="serving">servings</option>
            </select>
          </div>
        </div>
      )}

      {ingredients.length > 0 && <div className="mt-4"><MacroLine totals={totals} macros={macros} unit={unit} /></div>}
      {out.length > 0 && <p className="mt-2 text-sm text-muted">You're out of {out.join(", ")}. You can still add it to the calendar.</p>}
      {mode === "recipe" && recipes.length === 0 && <p className="mt-3 text-sm text-muted">No recipes yet. Add one on the Recipes tab, or add a pantry food here.</p>}

      <div className="mt-5 flex gap-3">
        <button disabled={ingredients.length === 0} onClick={() => onAdd({ title: mode === "recipe" ? recipe!.title : food!.name, recipe_id: mode === "recipe" ? recipe!.id : null, ingredients })}
          className="rounded-md bg-ink px-5 py-2 font-semibold text-white disabled:opacity-40">Add to calendar</button>
        <button onClick={onClose} className="rounded-md border border-line px-4 py-2">Cancel</button>
      </div>
    </Modal>
  );
}

type Row = { food_id: string; g: string; oz: string };

export function EditEntryModal({ title: initialTitle, ingredients: initial, foods, foodMap, macros, unit, onSave, onDelete, onClose }: {
  title: string; ingredients: Ingredient[]; foods: FoodLite[]; foodMap: Map<string, FoodLite>; macros: Macro[]; unit: WUnit;
  onSave: (d: { title: string; ingredients: Ingredient[] }) => void; onDelete: () => void; onClose: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [rows, setRows] = useState<Row[]>(initial.map((i) => ({ food_id: i.food_id, g: String(round(i.grams, 1)), oz: String(round(i.grams / G_PER_OZ, 2)) })));
  const [addId, setAddId] = useState("");

  const patch = (i: number, p: Partial<Row>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...p } : r)));
  const editG = (i: number, t: string) => { const n = parseFloat(t); patch(i, { g: t, oz: isNaN(n) ? "" : String(round(n / G_PER_OZ, 2)) }); };
  const editOz = (i: number, t: string) => { const n = parseFloat(t); patch(i, { oz: t, g: isNaN(n) ? "" : String(round(n * G_PER_OZ, 1)) }); };
  const scale = (f: number) => setRows(rows.map((r) => { const n = parseFloat(r.g); return isNaN(n) ? r : { ...r, g: String(round(n * f, 1)), oz: String(round((n * f) / G_PER_OZ, 2)) }; }));
  const add = (id: string) => { const f = foodMap.get(id); if (!f) return; setRows([...rows, { food_id: id, g: String(round(f.serving_g, 1)), oz: String(round(f.serving_g / G_PER_OZ, 2)) }]); setAddId(""); };

  const ingredients: Ingredient[] = rows.map((r) => ({ food_id: r.food_id, grams: parseFloat(r.g) })).filter((i) => i.grams > 0);
  const totals = recipeTotals(ingredients, foodMap);
  const inp = "w-20 rounded-md border border-line px-2 py-1 text-right";

  return (
    <Modal title="Adjust this meal" onClose={onClose}>
      <p className="mb-3 text-sm text-muted">Changes here apply to this meal only. Your saved recipe stays as it is.</p>
      <label className="block text-sm">Name
        <input className={`${box} mt-1 w-full`} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Scale everything</span>
        {[0.5, 0.75, 1.25, 1.5, 2].map((f) => <button key={f} onClick={() => scale(f)} className="rounded-md border border-line px-2 py-1">×{f}</button>)}
      </div>

      <ul className="mt-3 space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">{foodMap.get(r.food_id)?.name ?? "Removed food"}</span>
            <input aria-label="Grams" inputMode="decimal" className={inp} value={r.g} onChange={(e) => editG(i, e.target.value)} /> <span className="text-muted">g</span>
            <input aria-label="Ounces" inputMode="decimal" className={inp} value={r.oz} onChange={(e) => editOz(i, e.target.value)} /> <span className="text-muted">oz</span>
            <button aria-label="Remove ingredient" onClick={() => setRows(rows.filter((_, n) => n !== i))} className="text-muted hover:text-beet">✕</button>
          </li>
        ))}
      </ul>
      <select aria-label="Add an ingredient" className={`${box} mt-3 w-full text-sm`} value={addId} onChange={(e) => add(e.target.value)}>
        <option value="">Add an ingredient…</option>
        {foods.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>

      <div className="mt-4"><MacroLine totals={totals} macros={macros} unit={unit} /></div>

      <div className="mt-5 flex flex-wrap gap-3">
        <button disabled={!title.trim() || ingredients.length === 0} onClick={() => onSave({ title: title.trim(), ingredients })}
          className="rounded-md bg-ink px-5 py-2 font-semibold text-white disabled:opacity-40">Save changes</button>
        <button onClick={onClose} className="rounded-md border border-line px-4 py-2">Cancel</button>
        <button onClick={onDelete} className="ml-auto text-sm text-muted hover:text-beet">Remove from calendar</button>
      </div>
    </Modal>
  );
}
