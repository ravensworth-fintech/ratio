"use client";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/components/AuthGate";
import { G_PER_OZ, round } from "@/lib/units";
import { loadMacros, Macro } from "@/lib/macros";
import { FoodLite, Recipe, isOnHand, recipeTotals } from "@/lib/recipes";
import RecipeImport from "@/components/RecipeImport";

type WUnit = "g" | "oz";
type Draft = Pick<Recipe, "title" | "servings" | "ingredients" | "steps" | "source_url">;

const isWeight = (m: Macro) => m.unit === "g";
const unitText = (m: Macro, u: WUnit) => (isWeight(m) ? u : m.unit);
const fmt = (m: Macro, n: number, u: WUnit) => {
  if (m.unit === "kcal") return String(Math.round(n));
  return String(round(isWeight(m) && u === "oz" ? n / G_PER_OZ : n, isWeight(m) && u === "oz" ? 2 : 1));
};

export default function RecipesPage() {
  const uid = useSession().user.id;
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [foods, setFoods] = useState<FoodLite[]>([]);
  const [macros, setMacros] = useState<Macro[]>([]);
  const [unit, setUnit] = useState<WUnit>("g");
  const [editing, setEditing] = useState<Recipe | "new" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [status, setStatus] = useState("Loading…");

  const load = useCallback(async () => {
    const sb = getSupabase();
    const m = await loadMacros(sb, uid);
    if (m.error) { setStatus(`Could not load: ${m.error}`); return; }
    setMacros(m.macros);
    const f = await sb.from("pantry_foods").select("id,name,serving_g,nutrients,in_stock,always_have").order("name");
    if (f.error) { setStatus(`Could not load pantry: ${f.error.message}`); return; }
    setFoods((f.data ?? []) as FoodLite[]);
    const r = await sb.from("recipes").select("*").order("created_at", { ascending: false });
    if (r.error) { setStatus(`Could not load recipes: ${r.error.message}. Did you run the Recipes SQL update?`); return; }
    setRecipes((r.data ?? []) as Recipe[]);
    const { data: s } = await sb.from("user_settings").select("weight_unit").maybeSingle();
    if (s?.weight_unit) setUnit(s.weight_unit);
    setStatus("");
  }, [uid]);
  useEffect(() => { load(); }, [load]);

  const foodMap = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods]);
  const categories = useMemo(() => [...new Set(recipes.map((r) => r.category).filter(Boolean))] as string[], [recipes]);
  const shownRecipes = useMemo(
    () => recipes.filter((r) => (!cat || r.category === cat) && r.title.toLowerCase().includes(q.toLowerCase())),
    [recipes, cat, q]
  );

  async function save(d: Draft) {
    const sb = getSupabase();
    const { error } = editing && editing !== "new"
      ? await sb.from("recipes").update(d).eq("id", editing.id)
      : await sb.from("recipes").insert({ ...d, user_id: uid, source: "manual" });
    if (error) { setStatus(`Save failed: ${error.message}`); return; }
    setEditing(null);
    load();
  }
  async function duplicate(r: Recipe) {
    const { error } = await getSupabase().from("recipes").insert({
      user_id: uid, title: `${r.title} (copy)`, servings: r.servings, ingredients: r.ingredients,
      steps: r.steps, source_url: r.source_url, source: "manual", category: r.category ?? null, original_text: r.original_text ?? null,
    });
    if (error) setStatus(`Copy failed: ${error.message}`); else load();
  }
  async function remove(r: Recipe) {
    if (!confirm(`Delete ${r.title}?`)) return;
    const { error } = await getSupabase().from("recipes").delete().eq("id", r.id);
    if (error) setStatus(`Delete failed: ${error.message}`); else load();
  }

  return (
    <div className="max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight">Recipes</h1>
          <p className="mt-1 text-muted">Built from your pantry foods, so the macros work themselves out.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex overflow-hidden rounded-md border border-line bg-card text-sm" aria-label="Weight unit">
            {(["g", "oz"] as const).map((u) => (
              <button key={u} onClick={() => setUnit(u)} className={`px-3 py-2 ${unit === u ? "bg-ink text-white" : "text-muted"}`}>{u}</button>
            ))}
          </div>
          <button onClick={() => setImporting(!importing)} className="rounded-md border border-ink px-4 py-2 font-semibold">Import recipes</button>
          <button onClick={() => setEditing("new")} className="rounded-md bg-beet px-4 py-2 font-semibold text-white">New recipe</button>
        </div>
      </div>

      {status && <p role="status" className="mt-3 text-sm text-beet">{status}</p>}

      {importing && (
        <RecipeImport foods={foods} existingTitles={recipes.map((r) => r.title)} uid={uid} onDone={load} onClose={() => setImporting(false)} />
      )}

      {editing === "new" && (
        <Editor key="new" macros={macros} foods={foods} foodMap={foodMap} unit={unit}
          initial={null} onSave={save} onCancel={() => setEditing(null)} />
      )}

      {recipes.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search recipes" className="w-full max-w-xs rounded-md border border-line bg-card px-3 py-2" />
          {categories.length > 0 && (
            <select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)} className="rounded-md border border-line bg-card px-3 py-2 text-sm">
              <option value="">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          <span className="text-sm text-muted">{shownRecipes.length} of {recipes.length}</span>
        </div>
      )}

      {recipes.length === 0 && !status ? (
        <p className="mt-8 max-w-md text-muted">
          No recipes yet. Add the foods you cook with to your <Link href="/pantry" className="underline">Pantry</Link> first,
          then build your first recipe from them.
        </p>
      ) : (
        <ul className="mt-5 space-y-3">
          {shownRecipes.map((r) => {
            const per = Object.fromEntries(Object.entries(recipeTotals(r.ingredients, foodMap)).map(([k, v]) => [k, v / r.servings]));
            const missing = r.ingredients.filter((i) => !isOnHand(foodMap.get(i.food_id))).map((i) => foodMap.get(i.food_id)?.name ?? "removed food");
            const open = openId === r.id;
            if (editing && editing !== "new" && editing.id === r.id) {
              return (
                <li key={r.id}>
                  <Editor macros={macros} foods={foods} foodMap={foodMap} unit={unit}
                    initial={r} onSave={save} onCancel={() => setEditing(null)} />
                </li>
              );
            }
            return (
              <li key={r.id} className="rounded-lg border border-line bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <button onClick={() => setOpenId(open ? null : r.id)} className="text-left">
                    <span className="text-lg font-semibold">{r.title}</span>
                    <span className="ml-3 text-sm text-muted">{r.servings} serving{r.servings === 1 ? "" : "s"}</span>
                    {r.category && <span className="ml-3 rounded-full bg-paper px-2 py-0.5 text-xs text-muted">{r.category}</span>}
                  </button>
                  <div className="flex items-center gap-3">
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${missing.length ? "bg-paper text-muted" : "bg-fir text-white"}`}>
                      {missing.length ? `Missing ${new Set(missing).size}` : "Ready to cook"}
                    </span>
                    <button onClick={() => setEditing(r)} className="rounded-md border border-ink px-3 py-1 text-sm font-semibold">Edit</button>
                  </div>
                </div>
                <p className="mt-2 text-sm">
                  {macros.map((m) => (
                    <span key={m.key} className="mr-4 inline-block"><b>{fmt(m, per[m.key] ?? 0, unit)}</b> <span className="text-muted">{m.label.toLowerCase()} {unitText(m, unit)}</span></span>
                  ))}
                  <span className="text-muted">per serving</span>
                </p>
                {missing.length > 0 && (
                  <p className="mt-2 text-sm">
                    <span className="font-semibold text-beet">Missing:</span>{" "}
                    <span className="text-muted">{[...new Set(missing)].join(", ")}</span>
                  </p>
                )}

                {open && (
                  <div className="mt-4 grid gap-6 border-t border-line pt-4 md:grid-cols-2">
                    <div>
                      <h3 className="mb-2 text-sm font-semibold">Ingredients</h3>
                      <ul className="space-y-1 text-sm">
                        {r.ingredients.map((i, n) => {
                          const f = foodMap.get(i.food_id);
                          return (
                            <li key={n} className={isOnHand(f) ? "" : "text-muted"}>
                              {f ? f.name : "Removed food"} <span className="text-muted">· {round(i.grams, 1)} g · {round(i.grams / G_PER_OZ, 2)} oz{f && !isOnHand(f) ? " · not in stock" : ""}</span>
                            </li>
                          );
                        })}
                      </ul>
                      {r.original_text && (
                        <details className="mt-3 text-sm">
                          <summary className="cursor-pointer text-muted">Original wording</summary>
                          <ul className="mt-1 space-y-0.5 text-muted">{r.original_text.split("\n").map((l, n) => <li key={n}>{l}</li>)}</ul>
                        </details>
                      )}
                    </div>
                    <div>
                      <h3 className="mb-2 text-sm font-semibold">Steps</h3>
                      {r.steps.trim() ? (
                        <ol className="list-decimal space-y-1 pl-5 text-sm">
                          {r.steps.split("\n").filter((s) => s.trim()).map((s, n) => <li key={n}>{s}</li>)}
                        </ol>
                      ) : <p className="text-sm text-muted">No steps added.</p>}
                      {r.source_url && <a href={r.source_url} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm underline">Original recipe</a>}
                    </div>
                    <div className="flex gap-4 text-sm md:col-span-2">
                      <button onClick={() => setEditing(r)} className="underline">Edit</button>
                      <button onClick={() => duplicate(r)} className="underline">Make an editable copy</button>
                      <button onClick={() => remove(r)} className="text-muted hover:text-beet">Delete</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

type Row = { food_id: string; amount: string; unit: "g" | "oz" | "serving" };

function Editor({ macros, foods, foodMap, unit, initial, onSave, onCancel }: {
  macros: Macro[]; foods: FoodLite[]; foodMap: Map<string, FoodLite>; unit: WUnit;
  initial: Recipe | null; onSave: (d: Draft) => void; onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [servings, setServings] = useState(String(initial?.servings ?? 1));
  const [source, setSource] = useState(initial?.source_url ?? "");
  const [steps, setSteps] = useState(initial?.steps ?? "");
  const [rows, setRows] = useState<Row[]>(
    initial?.ingredients.length ? initial.ingredients.map((i) => ({ food_id: i.food_id, amount: String(round(i.grams, 1)), unit: "g" as const })) : [{ food_id: "", amount: "", unit: "g" }]
  );
  const [err, setErr] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => { formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, []);

  const gramsOf = (r: Row) => {
    const n = parseFloat(r.amount);
    const f = foodMap.get(r.food_id);
    if (isNaN(n) || !f) return 0;
    return r.unit === "g" ? n : r.unit === "oz" ? n * G_PER_OZ : n * f.serving_g;
  };
  const ingredients = rows.filter((r) => r.food_id && gramsOf(r) > 0).map((r) => ({ food_id: r.food_id, grams: round(gramsOf(r), 2) }));
  const nServ = parseFloat(servings) > 0 ? parseFloat(servings) : 1;
  const totals = useMemo(() => recipeTotals(ingredients, foodMap), [rows, foodMap]); // eslint-disable-line react-hooks/exhaustive-deps

  // Picking a food starts the amount at that food's pantry serving weight; change it to your actual portion.
  function pickFood(i: number, id: string) {
    const f = foodMap.get(id);
    setRow(i, { food_id: id, unit: "g", amount: f ? String(round(f.serving_g, 1)) : "" });
  }
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setErr("Give the recipe a name.");
    if (!(parseFloat(servings) > 0)) return setErr("Servings must be above zero.");
    if (ingredients.length === 0) return setErr("Add at least one ingredient with an amount.");
    onSave({ title: title.trim(), servings: parseFloat(servings), ingredients, steps, source_url: source.trim() || null });
  }

  const input = "w-full rounded-md border border-line px-3 py-2";
  return (
    <form ref={formRef} onSubmit={submit} className="mt-5 scroll-mt-4 rounded-lg border border-line bg-card p-5">
      <h2 className="font-semibold">{initial ? `Edit ${initial.title}` : "New recipe"}</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-[3fr_1fr]">
        <label className="block text-sm">Name
          <input className={`${input} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Steak and rice bowl" />
        </label>
        <label className="block text-sm">Servings it makes
          <input className={`${input} mt-1`} inputMode="decimal" value={servings} onChange={(e) => setServings(e.target.value)} />
        </label>
      </div>

      <h3 className="mt-5 text-sm font-semibold">Ingredients</h3>
      {foods.length === 0 && (
        <p className="mt-2 text-sm text-muted">Your pantry is empty. <Link href="/pantry" className="underline">Add foods to the Pantry</Link> first.</p>
      )}
      <div className="mt-2 space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select aria-label="Food" className="min-w-0 flex-1 rounded-md border border-line px-3 py-2" value={r.food_id} onChange={(e) => pickFood(i, e.target.value)}>
              <option value="">Choose a food…</option>
              {foods.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            <input aria-label="Amount" inputMode="decimal" placeholder="Amount" className="w-24 rounded-md border border-line px-3 py-2 text-right"
              value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} />
            <select aria-label="Unit" className="rounded-md border border-line px-2 py-2" value={r.unit} onChange={(e) => setRow(i, { unit: e.target.value as Row["unit"] })}>
              <option value="g">g</option><option value="oz">oz</option><option value="serving">servings</option>
            </select>
            <span className="w-28 text-xs text-muted">{gramsOf(r) > 0 ? `${round(gramsOf(r), 1)} g · ${round(gramsOf(r) / G_PER_OZ, 2)} oz` : ""}</span>
            <button type="button" aria-label="Remove ingredient" onClick={() => setRows(rows.length > 1 ? rows.filter((_, n) => n !== i) : [{ food_id: "", amount: "", unit: "g" }])} className="text-muted hover:text-beet">✕</button>
            {gramsOf(r) > 0 && (() => {
              const t = recipeTotals([{ food_id: r.food_id, grams: gramsOf(r) }], foodMap);
              return (
                <p className="basis-full pl-1 text-xs text-muted">
                  {macros.map((m) => `${fmt(m, t[m.key] ?? 0, unit)} ${m.unit === "kcal" ? "kcal" : `${unitText(m, unit)} ${m.label.toLowerCase()}`}`).join(" · ")}
                </p>
              );
            })()}
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setRows([...rows, { food_id: "", amount: "", unit: "g" }])} className="mt-3 text-sm underline">Add ingredient</button>

      <div className="mt-5 overflow-x-auto rounded-md border border-line">
        <table className="w-full min-w-[420px] text-sm">
          <thead className="bg-paper text-left text-muted">
            <tr><th className="px-3 py-2 font-medium">Macros</th><th className="px-3 py-2 text-right font-medium">Whole recipe</th><th className="px-3 py-2 text-right font-medium">Per serving</th><th className="px-3 py-2 text-right font-medium">Of daily target</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {macros.map((m) => {
              const t = totals[m.key] ?? 0;
              return (
                <tr key={m.key}>
                  <td className="px-3 py-2">{m.label} ({unitText(m, unit)})</td>
                  <td className="px-3 py-2 text-right">{fmt(m, t, unit)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{fmt(m, t / nServ, unit)}</td>
                  <td className="px-3 py-2 text-right text-muted">{m.target ? `${Math.round((t / nServ / m.target) * 100)}%` : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <label className="mt-5 block text-sm">Steps (one per line)
        <textarea className={`${input} mt-1 min-h-28`} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </label>
      <label className="mt-4 block text-sm">Original recipe link (optional)
        <input className={`${input} mt-1`} type="url" placeholder="https://" value={source} onChange={(e) => setSource(e.target.value)} />
      </label>

      {err && <p className="mt-3 text-sm text-beet">{err}</p>}
      <div className="mt-5 flex gap-3">
        <button className="rounded-md bg-ink px-5 py-2 font-semibold text-white">{initial ? "Save changes" : "Save recipe"}</button>
        <button type="button" onClick={onCancel} className="rounded-md border border-line px-4 py-2">Cancel</button>
      </div>
    </form>
  );
}
