"use client";
import { ChangeEvent, useMemo, useState } from "react";
import readExcelFile from "read-excel-file/browser";
import { getSupabase } from "@/lib/supabase";
import { round } from "@/lib/units";
import { parseCsv } from "@/lib/csv";
import { FoodLite } from "@/lib/recipes";
import { RawRecipe, foodKey, isIgnorable, matchFood, parseIngredient, parseSheet } from "@/lib/recipeParse";

type Line = { raw: string; choice: string; newName: string; grams: string; how: "exact" | "estimate" | "guess" };
type Item = {
  id: number; include: boolean; title: string; category: string; servings: string; hint: string;
  steps: string; original: string; dupe: boolean; lines: Line[];
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export default function RecipeImport({ foods, existingTitles, uid, onDone, onClose }: {
  foods: FoodLite[]; existingTitles: string[]; uid: string; onDone: () => void; onClose: () => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [addMissing, setAddMissing] = useState(true);
  const [msg, setMsg] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const foodById = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods]);

  function build(recipes: RawRecipe[]): Item[] {
    const have = new Set(existingTitles.map((t) => t.trim().toLowerCase()));
    return recipes.map((r, id) => {
      const lines: Line[] = r.ingredientLines.map((raw) => {
        const p = parseIngredient(raw);
        const food = matchFood(p.name, foods);
        const choice = isIgnorable(p.name) ? "skip" : food ? food.id : "new";
        const grams = p.grams ?? food?.serving_g ?? 100;
        return { raw, choice, newName: cap(p.name), grams: String(round(grams, 1)), how: p.grams == null ? "guess" : (p.how ?? "guess") };
      });
      const dupe = have.has(r.title.trim().toLowerCase());
      return {
        id, include: !dupe, title: r.title, category: r.category, servings: String(r.servings), hint: r.servingsHint,
        steps: r.steps, original: r.ingredientLines.join("\n"), dupe, lines,
      };
    });
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true); setMsg(""); setResult(""); setItems([]);
    try {
      const sheets: { name: string; cells: string[] }[] = [];
      if (/\.xlsx$/i.test(file.name)) {
        const book = await readExcelFile(file);
        for (const s of book) sheets.push({ name: s.sheet, cells: s.data.map((r: unknown[]) => (r[0] == null ? "" : String(r[0]))) });
      } else {
        const rows = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
        sheets.push({ name: file.name.replace(/\.[^.]+$/, ""), cells: rows.map((r) => r[0] ?? "") });
      }
      const recipes = sheets.flatMap((s) => parseSheet(s.name, s.cells));
      if (!recipes.length) setMsg("I couldn't find any recipes in that file.");
      setItems(build(recipes));
    } catch (err) {
      setMsg(`Could not read that file: ${err instanceof Error ? err.message : "unknown error"}. Excel .xlsx and .csv files work.`);
    }
    setBusy(false);
  }

  const patchItem = (id: number, p: Partial<Item>) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const patchLine = (id: number, i: number, p: Partial<Line>) =>
    setItems((l) => l.map((x) => (x.id === id ? { ...x, lines: x.lines.map((ln, n) => (n === i ? { ...ln, ...p } : ln)) } : x)));

  async function run() {
    const chosen = items.filter((x) => x.include);
    if (!chosen.length) { setMsg("Tick at least one recipe to import."); return; }
    setBusy(true); setMsg("");
    const sb = getSupabase();

    // 1. Pantry foods for ingredients that weren't matched (macros left blank for now)
    const want = new Map<string, string>();
    if (addMissing) {
      for (const x of chosen) for (const ln of x.lines) if (ln.choice === "new" && ln.newName.trim()) {
        const k = foodKey(ln.newName);
        if (!want.has(k)) want.set(k, ln.newName.trim());
      }
    }
    const newIds = new Map<string, string>();
    const entries = [...want.entries()];
    for (let i = 0; i < entries.length; i += 200) {
      const chunk = entries.slice(i, i + 200);
      const { data, error } = await sb.from("pantry_foods")
        .insert(chunk.map(([, name]) => ({ user_id: uid, name, serving_g: 100, nutrients: {}, in_stock: false })))
        .select("id,name");
      if (error) { setBusy(false); setMsg(`Could not add pantry foods: ${error.message}`); return; }
      (data ?? []).forEach((f, n) => newIds.set(chunk[n][0], f.id));
    }

    // 2. Recipes
    const rows = chosen.map((x) => ({
      user_id: uid, title: x.title.trim(), servings: parseFloat(x.servings) > 0 ? parseFloat(x.servings) : 1,
      steps: x.steps, source: "import", category: x.category, original_text: x.original,
      ingredients: x.lines.flatMap((ln) => {
        const grams = parseFloat(ln.grams);
        if (ln.choice === "skip" || !(grams > 0)) return [];
        const id = ln.choice === "new" ? newIds.get(foodKey(ln.newName)) : ln.choice;
        return id ? [{ food_id: id, grams: round(grams, 2) }] : [];
      }),
    }));
    for (let i = 0; i < rows.length; i += 25) {
      const { error } = await sb.from("recipes").insert(rows.slice(i, i + 25));
      if (error) { setBusy(false); setMsg(`Import stopped: ${error.message}. Did you run the latest SQL update?`); onDone(); return; }
    }
    const guessed = chosen.reduce((n, x) => n + x.lines.filter((l) => l.choice !== "skip" && l.how === "guess").length, 0);
    setResult(
      `Imported ${rows.length} recipe${rows.length === 1 ? "" : "s"} and added ${newIds.size} new pantry food${newIds.size === 1 ? "" : "s"} ` +
      `(macros blank, marked out of stock). ${guessed} ingredient amount${guessed === 1 ? " was" : "s were"} guessed; check them when you add macros.`
    );
    setBusy(false);
    onDone();
  }

  const inp = "rounded-md border border-line px-2 py-1 text-sm";
  return (
    <section className="mt-5 rounded-lg border border-line bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Import recipes from a file</h2>
          <p className="mt-1 text-sm text-muted">
            An Excel (.xlsx) recipe book works as is: each sheet becomes a category, and each recipe needs a title, then its ingredients, then its steps.
            Ingredient lines are matched to your Pantry. Anything new is added to the Pantry with blank macros, so you can fill them in later.
          </p>
        </div>
        <button onClick={onClose} className="text-sm underline">Close</button>
      </div>

      <input type="file" accept=".xlsx,.csv,text/csv" onChange={onFile} disabled={busy} className="mt-4 text-sm" aria-label="Recipe file" />

      {items.length > 0 && !result && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
            <span>{items.filter((x) => x.include).length} of {items.length} recipes selected</span>
            <button onClick={() => setItems(items.map((x) => ({ ...x, include: !x.dupe })))} className="underline">Select all</button>
            <button onClick={() => setItems(items.map((x) => ({ ...x, include: false })))} className="underline">Select none</button>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={addMissing} onChange={(e) => setAddMissing(e.target.checked)} />
              Add new ingredients to my Pantry
            </label>
          </div>

          <ul className="mt-3 divide-y divide-line rounded-md border border-line">
            {items.map((x) => {
              const used = x.lines.filter((l) => l.choice !== "skip");
              const matched = used.filter((l) => l.choice !== "new").length;
              const guessed = used.filter((l) => l.how === "guess").length;
              return (
                <li key={x.id} className="p-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <input type="checkbox" checked={x.include} onChange={(e) => patchItem(x.id, { include: e.target.checked })} aria-label={`Import ${x.title}`} />
                    <button onClick={() => setOpen(open === x.id ? null : x.id)} className="min-w-0 flex-1 text-left">
                      <span className="font-medium">{x.title}</span>
                      <span className="ml-2 text-xs text-muted">{x.category}</span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {x.lines.length} ingredients · {matched} matched to pantry · {used.length - matched} new{guessed ? ` · ${guessed} amount${guessed === 1 ? "" : "s"} to check` : ""}
                        {x.dupe ? " · already in your Recipes" : ""}
                      </span>
                    </button>
                    <label className="flex items-center gap-1 text-xs text-muted">Servings
                      <input inputMode="decimal" value={x.servings} onChange={(e) => patchItem(x.id, { servings: e.target.value })} className={`${inp} w-14 text-right`} />
                    </label>
                  </div>
                  {x.hint && <p className="ml-7 mt-1 text-xs text-muted">Servings set from “{x.hint}”. Change it if that's not right.</p>}

                  {open === x.id && (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full min-w-[620px] text-left text-sm">
                        <thead className="text-muted">
                          <tr><th className="py-1 pr-3 font-medium">In your book</th><th className="py-1 pr-3 font-medium">Use as</th><th className="py-1 pr-3 font-medium">Grams</th><th className="py-1 font-medium" /></tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {x.lines.map((ln, i) => (
                            <tr key={i} className={ln.choice === "skip" ? "text-muted" : ""}>
                              <td className="py-2 pr-3 align-top">{ln.raw}</td>
                              <td className="py-2 pr-3">
                                <select aria-label="Use as" className={`${inp} w-full`} value={ln.choice} onChange={(e) => patchLine(x.id, i, { choice: e.target.value })}>
                                  <option value="new">New pantry food</option>
                                  <option value="skip">Leave out (no macros)</option>
                                  {foods.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                                </select>
                                {ln.choice === "new" && (
                                  <input aria-label="New food name" className={`${inp} mt-1 w-full`} value={ln.newName} onChange={(e) => patchLine(x.id, i, { newName: e.target.value })} />
                                )}
                              </td>
                              <td className="py-2 pr-3 align-top">
                                <input aria-label="Grams" inputMode="decimal" className={`${inp} w-20 text-right`} value={ln.grams}
                                  onChange={(e) => patchLine(x.id, i, { grams: e.target.value, how: "exact" })} disabled={ln.choice === "skip"} />
                              </td>
                              <td className="py-2 align-top text-xs">
                                {ln.choice === "skip" ? "" : ln.how === "exact" ? "from the weight" : ln.how === "estimate" ? <span className="text-mustard">≈ estimated</span> : <span className="text-beet">check amount</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          <button onClick={run} disabled={busy} className="mt-4 rounded-md bg-ink px-5 py-2 font-semibold text-white disabled:opacity-60">
            {busy ? "Importing…" : `Import ${items.filter((x) => x.include).length} recipes`}
          </button>
        </>
      )}

      {msg && <p role="status" className="mt-3 text-sm text-beet">{msg}</p>}
      {result && <p role="status" className="mt-4 text-sm font-medium">{result}</p>}
    </section>
  );
}
