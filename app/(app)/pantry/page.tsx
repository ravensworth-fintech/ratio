"use client";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/components/AuthGate";
import { G_PER_OZ, round } from "@/lib/units";
import { loadMacros, Macro } from "@/lib/macros";
import { isStaple } from "@/lib/kitchen";
import PantryImport from "@/components/PantryImport";
import { downloadText, toCsv } from "@/lib/csv";

type Food = { id: string; name: string; serving_g: number; nutrients: Record<string, number>; in_stock: boolean; always_have?: boolean };
type Draft = { name: string; serving_g: number; nutrients: Record<string, number>; always_have: boolean };
type WUnit = "g" | "oz";

const isWeight = (m: Macro) => m.unit === "g";
const toDisplay = (m: Macro, n: number, u: WUnit) => (isWeight(m) && u === "oz" ? round(n / G_PER_OZ, 3) : n);
const fromDisplay = (m: Macro, n: number, u: WUnit) => (isWeight(m) && u === "oz" ? round(n * G_PER_OZ, 2) : n);
const unitText = (m: Macro, u: WUnit) => (isWeight(m) ? u : m.unit);

export default function PantryPage() {
  const uid = useSession().user.id;
  const [foods, setFoods] = useState<Food[]>([]);
  const [macros, setMacros] = useState<Macro[]>([]);
  const [unit, setUnit] = useState<WUnit>("g");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Food | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [status, setStatus] = useState("Loading…");

  const load = useCallback(async () => {
    const sb = getSupabase();
    const m = await loadMacros(sb, uid);
    if (m.error) { setStatus(`Could not load: ${m.error}`); return; }
    setMacros(m.macros);
    const { data, error } = await sb.from("pantry_foods").select("*").order("name");
    if (error) { setStatus(`Could not load pantry: ${error.message}. Did you run the Pantry SQL update?`); return; }
    setFoods((data ?? []) as Food[]);
    const { data: s } = await sb.from("user_settings").select("weight_unit").maybeSingle();
    if (s?.weight_unit) setUnit(s.weight_unit);
    setStatus("");
  }, [uid]);
  useEffect(() => { load(); }, [load]);

  async function save(d: Draft) {
    const sb = getSupabase();
    const { error } = editing && editing !== "new"
      ? await sb.from("pantry_foods").update(d).eq("id", editing.id)
      : await sb.from("pantry_foods").insert({ ...d, user_id: uid });
    if (error) { setStatus(`Save failed: ${error.message}`); return; }
    setEditing(null);
    load();
  }
  async function toggleStock(f: Food) {
    setFoods((l) => l.map((x) => (x.id === f.id ? { ...x, in_stock: !x.in_stock } : x)));
    const { error } = await getSupabase().from("pantry_foods").update({ in_stock: !f.in_stock }).eq("id", f.id);
    if (error) { setStatus(`Update failed: ${error.message}`); load(); }
  }
  async function setStockFor(list: Food[], value: boolean) {
    const ids = list.map((f) => f.id);
    setFoods((l) => l.map((x) => (ids.includes(x.id) ? { ...x, in_stock: value } : x)));
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await getSupabase().from("pantry_foods").update({ in_stock: value }).in("id", ids.slice(i, i + 100));
      if (error) { setStatus(`Update failed: ${error.message}`); load(); return; }
    }
  }
  async function setAlwaysFor(list: Food[], value: boolean) {
    const ids = list.map((f) => f.id);
    setFoods((l) => l.map((x) => (ids.includes(x.id) ? { ...x, always_have: value } : x)));
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await getSupabase().from("pantry_foods").update({ always_have: value }).in("id", ids.slice(i, i + 100));
      if (error) { setStatus(`Update failed: ${error.message}`); load(); return; }
    }
  }
  async function remove(f: Food) {
    if (!confirm(`Remove ${f.name} from your pantry?`)) return;
    const { error } = await getSupabase().from("pantry_foods").delete().eq("id", f.id);
    if (error) setStatus(`Delete failed: ${error.message}`); else load();
  }

  const csvHeader = () => ["Name", "Serving (g)", ...macros.map((m) => `${m.label} (${m.unit})`)];
  function exportCsv() {
    const rows = foods.map((f) => [f.name, f.serving_g, ...macros.map((m) => f.nutrients?.[m.key] ?? ""), f.in_stock ? "yes" : "no"]);
    downloadText("ratio-pantry.csv", toCsv([[...csvHeader(), "In stock"], ...rows]));
  }
  function downloadTemplate() {
    downloadText("ratio-pantry-template.csv", toCsv([csvHeader(), ["Example food (delete this row)", 100, ...macros.map(() => "")]]));
  }

  const shown = useMemo(() => foods.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())), [foods, q]);
  const stocked = foods.filter((f) => f.in_stock).length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight">Pantry</h1>
          <p className="mt-1 text-muted">{foods.length} foods, {stocked} in stock. Macros are per serving.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button onClick={() => setImporting(!importing)} className="underline">Import CSV</button>
          <button onClick={exportCsv} className="underline">Export CSV</button>
          <button onClick={downloadTemplate} className="underline">Blank template</button>
          <button onClick={() => setEditing("new")} className="rounded-md bg-beet px-4 py-2 text-base font-semibold text-white">Add food</button>
        </div>
      </div>

      {status && <p role="status" className="mt-3 text-sm text-beet">{status}</p>}

      {importing && (
        <PantryImport macros={macros} foods={foods} uid={uid} onDone={load} onClose={() => setImporting(false)} />
      )}

      {editing && (
        <Editor key={editing === "new" ? "new" : editing.id} macros={macros} initial={editing === "new" ? null : editing}
          defaultUnit={unit} onSave={save} onCancel={() => setEditing(null)} />
      )}

      <div className="mt-5 flex items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your pantry"
          className="w-full max-w-xs rounded-md border border-line bg-card px-3 py-2" />
        <div className="flex overflow-hidden rounded-md border border-line bg-card text-sm" aria-label="Weight unit">
          {(["g", "oz"] as const).map((u) => (
            <button key={u} onClick={() => setUnit(u)} className={`px-3 py-2 ${unit === u ? "bg-ink text-white" : "text-muted"}`}>{u}</button>
          ))}
        </div>
      </div>

      {foods.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
          <span className="text-muted">{shown.length} shown{q ? " (matching your search)" : ""}</span>
          <button onClick={() => setStockFor(shown, true)} className="underline">Select all in stock</button>
          <button onClick={() => setStockFor(shown, false)} className="underline">Deselect all</button>
          <span className="text-muted">|</span>
          <button onClick={() => setAlwaysFor(shown, true)} className="underline">Mark all always on hand</button>
          <button onClick={() => setAlwaysFor(shown, false)} className="underline">Clear always on hand</button>
        </div>
      )}

      {foods.length === 0 && !status ? (
        <p className="mt-8 max-w-md text-muted">
          Your pantry is empty. Add what you keep on hand, like white rice, flank steak or broccoli, with the
          macros from the label. Need to change which macros you track? <Link href="/settings" className="underline">Edit your targets</Link>.
        </p>
      ) : (
        <div className="mt-3 max-h-[calc(100vh-17rem)] overflow-auto rounded-lg border border-line bg-card">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="sticky top-0 z-20 border-b border-line bg-card text-muted">
              <tr>
                <th className="sticky left-0 z-30 bg-card px-4 py-3 font-medium">Food</th>
                <th className="px-3 py-3 font-medium">Serving</th>
                {macros.map((m) => <th key={m.key} className="px-3 py-3 text-right font-medium">{m.label} ({unitText(m, unit)})</th>)}
                <th className="px-3 py-3 font-medium">In stock</th>
                <th className="px-3 py-3 font-medium">Always on hand</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((f) => (
                <tr key={f.id} className={f.in_stock ? "" : "text-muted"}>
                  <td className="sticky left-0 z-10 bg-card px-4 py-3 font-medium">{f.name}</td>
                  <td className="px-3 py-3 whitespace-nowrap">{round(f.serving_g, 1)} g · {round(f.serving_g / G_PER_OZ, 2)} oz</td>
                  {macros.map((m) => (
                    <td key={m.key} className="px-3 py-3 text-right">
                      {f.nutrients?.[m.key] == null ? "–" : toDisplay(m, f.nutrients[m.key], unit)}
                    </td>
                  ))}
                  <td className="px-3 py-3">
                    <input type="checkbox" checked={f.in_stock} onChange={() => toggleStock(f)} aria-label={`${f.name} in stock`} />
                  </td>
                  <td className="px-3 py-3">
                    <input type="checkbox" checked={!!f.always_have || isStaple(f.name)} disabled={isStaple(f.name)}
                      title={isStaple(f.name) ? "Spices and seasonings are always on hand automatically" : ""}
                      onChange={() => setAlwaysFor([f], !f.always_have)} aria-label={`${f.name} always on hand`} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <button onClick={() => setEditing(f)} className="mr-3 underline">Edit</button>
                    <button onClick={() => remove(f)} className="text-muted hover:text-beet">Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Editor({ macros, initial, defaultUnit, onSave, onCancel }: {
  macros: Macro[]; initial: Food | null; defaultUnit: WUnit; onSave: (d: Draft) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [g, setG] = useState(initial ? String(round(initial.serving_g, 2)) : "");
  const [oz, setOz] = useState(initial ? String(round(initial.serving_g / G_PER_OZ, 2)) : "");
  const [unit, setUnit] = useState<WUnit>(defaultUnit);
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    for (const m of macros) {
      const n = initial?.nutrients?.[m.key];
      v[m.key] = n == null ? "" : String(toDisplay(m, n, defaultUnit));
    }
    return v;
  });
  const [err, setErr] = useState("");
  const [always, setAlways] = useState(initial?.always_have ?? false);

  function editGrams(t: string) {
    setG(t);
    const n = parseFloat(t);
    setOz(isNaN(n) ? "" : String(round(n / G_PER_OZ, 2)));
  }
  function editOunces(t: string) {
    setOz(t);
    const n = parseFloat(t);
    setG(isNaN(n) ? "" : String(round(n * G_PER_OZ, 1)));
  }
  function changeUnit(u: WUnit) {
    if (u === unit) return;
    const next = { ...vals };
    for (const m of macros) {
      const n = parseFloat(vals[m.key]);
      if (isWeight(m) && !isNaN(n)) next[m.key] = String(toDisplay(m, fromDisplay(m, n, unit), u));
    }
    setVals(next);
    setUnit(u);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const sg = parseFloat(g);
    if (!name.trim()) return setErr("Give the food a name.");
    if (!(sg > 0)) return setErr("Enter a serving size above zero.");
    const nutrients: Record<string, number> = {};
    for (const m of macros) {
      const t = (vals[m.key] ?? "").trim();
      if (!t) continue;
      const n = parseFloat(t);
      if (isNaN(n) || n < 0) return setErr(`${m.label} needs a number.`);
      nutrients[m.key] = fromDisplay(m, n, unit);
    }
    onSave({ name: name.trim(), serving_g: round(sg, 2), nutrients, always_have: always });
  }

  const input = "w-full rounded-md border border-line px-3 py-2";
  return (
    <form onSubmit={submit} className="mt-5 rounded-lg border border-line bg-card p-5">
      <h2 className="font-semibold">{initial ? `Edit ${initial.name}` : "Add a food"}</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-[2fr_1fr_1fr]">
        <label className="block text-sm">Name
          <input className={`${input} mt-1`} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Flank steak, raw" />
        </label>
        <label className="block text-sm">Serving size (grams)
          <input className={`${input} mt-1`} inputMode="decimal" value={g} onChange={(e) => editGrams(e.target.value)} />
        </label>
        <label className="block text-sm">Serving size (ounces)
          <input className={`${input} mt-1`} inputMode="decimal" value={oz} onChange={(e) => editOunces(e.target.value)} />
        </label>
      </div>

      <div className="mt-5 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Macros in one serving</h3>
        <div className="flex overflow-hidden rounded-md border border-line text-sm" aria-label="Macro unit">
          {(["g", "oz"] as const).map((u) => (
            <button type="button" key={u} onClick={() => changeUnit(u)}
              className={`px-3 py-1 ${unit === u ? "bg-ink text-white" : "text-muted"}`}>{u}</button>
          ))}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
        {macros.map((m) => (
          <label key={m.key} className="block text-sm">{m.label} ({unitText(m, unit)})
            <input className={`${input} mt-1`} inputMode="decimal" value={vals[m.key] ?? ""}
              onChange={(e) => setVals({ ...vals, [m.key]: e.target.value })} />
          </label>
        ))}
      </div>

      <label className="mt-4 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={always} onChange={(e) => setAlways(e.target.checked)} />
        <span>Always on hand<span className="block text-muted">Never counts as missing in a recipe. Spices and seasonings are treated this way automatically.</span></span>
      </label>

      {err && <p className="mt-3 text-sm text-beet">{err}</p>}
      <div className="mt-5 flex gap-3">
        <button className="rounded-md bg-ink px-5 py-2 font-semibold text-white">{initial ? "Save changes" : "Add to pantry"}</button>
        <button type="button" onClick={onCancel} className="rounded-md border border-line px-4 py-2">Cancel</button>
      </div>
    </form>
  );
}
