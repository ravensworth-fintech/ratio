"use client";
import { ChangeEvent, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { G_PER_OZ, round } from "@/lib/units";
import type { Macro } from "@/lib/macros";
import { parseCsv } from "@/lib/csv";
import { cleanLabel, convert, guess, parseNum, slug, unitHint } from "@/lib/pantryImport";

type ExistingFood = { id: string; name: string; nutrients: Record<string, number> };
type FoodRow = { name: string; serving_g: number; nutrients: Record<string, number>; in_stock?: boolean };

export default function PantryImport({ macros, foods, uid, onDone, onClose }: {
  macros: Macro[]; foods: ExistingFood[]; uid: string; onDone: () => void; onClose: () => void;
}) {
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [map, setMap] = useState<string[]>([]);
  const [dup, setDup] = useState<"skip" | "update">("skip");
  const [msg, setMsg] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = (await file.text()).replace(/^\uFEFF/, "");
    const first = text.split(/\r?\n/)[0] ?? "";
    const delim = [",", "\t", ";"].reduce((best, d) => (first.split(d).length > first.split(best).length ? d : best), ",");
    const all = parseCsv(text, delim).filter((r) => r.some((c) => c.trim()));
    if (all.length < 2) { setMsg("That file needs a header row and at least one food."); return; }
    const body = all.slice(1);
    setHeaders(all[0]); setRows(body);
    setMap(all[0].map((h, i) => guess(h, macros, body.map((r) => r[i] ?? ""))));
    setMsg(""); setResult("");
  }

  async function run() {
    const nameCol = map.indexOf("name");
    if (nameCol < 0) { setMsg("Choose which column holds the food name."); return; }
    const servG = map.indexOf("serving_g");
    const servOz = map.indexOf("serving_oz");
    const stockCol = map.indexOf("stock");
    setBusy(true); setMsg("");
    const sb = getSupabase();

    // 1. Create any new macros the file introduces (sodium, sugar, cholesterol...)
    const keys = new Set(macros.map((m) => m.key));
    let order = Math.max(-1, ...macros.map((m) => m.sort_order)) + 1;
    const colKey: Record<number, { key: string; unit: Macro["unit"] }> = {};
    const created: { user_id: string; key: string; label: string; unit: string; target: null; is_core: boolean; sort_order: number }[] = [];
    map.forEach((a, i) => {
      if (a.startsWith("macro:")) {
        const m = macros.find((x) => x.key === a.slice(6));
        if (m) colKey[i] = { key: m.key, unit: m.unit };
      } else if (a.startsWith("new:")) {
        const unit = a.slice(4) as Macro["unit"];
        const label = cleanLabel(headers[i]);
        let key = slug(label);
        while (keys.has(key)) key += "_2";
        keys.add(key);
        colKey[i] = { key, unit };
        created.push({ user_id: uid, key, label, unit, target: null, is_core: false, sort_order: order++ });
      }
    });
    if (created.length) {
      const { error } = await sb.from("macro_defs").insert(created);
      if (error) { setBusy(false); setMsg(`Could not create the new macros: ${error.message}`); return; }
    }

    // 2. Turn each row into a pantry food
    const existing = new Map(foods.map((f) => [f.name.trim().toLowerCase(), f]));
    const seen = new Set<string>();
    const inserts: (FoodRow & { user_id: string })[] = [];
    const updates: { id: string; data: FoodRow }[] = [];
    const noServing: string[] = [];
    let skipped = 0;
    for (const r of rows) {
      const name = (r[nameCol] ?? "").trim();
      if (!name) continue;
      const lower = name.toLowerCase();
      if (seen.has(lower)) { skipped++; continue; }
      seen.add(lower);
      let serving = 100;
      if (servG >= 0) serving = parseNum(r[servG] ?? "");
      else if (servOz >= 0) serving = parseNum(r[servOz] ?? "") * G_PER_OZ;
      if (!(serving > 0)) { noServing.push(name); continue; }
      const nutrients: Record<string, number> = {};
      for (const [ci, { key, unit }] of Object.entries(colKey)) {
        const n = parseNum(r[+ci] ?? "");
        if (!isNaN(n)) nutrients[key] = convert(n, unitHint(headers[+ci]), unit);
      }
      const row: FoodRow = { name, serving_g: round(serving, 2), nutrients };
      if (stockCol >= 0) row.in_stock = /^(y|yes|true|1|x)/i.test((r[stockCol] ?? "").trim());
      const old = existing.get(lower);
      if (!old) inserts.push({ ...row, user_id: uid });
      else if (dup === "update") updates.push({ id: old.id, data: { ...row, nutrients: { ...old.nutrients, ...nutrients } } });
      else skipped++;
    }

    // 3. Save
    for (let i = 0; i < inserts.length; i += 200) {
      const { error } = await sb.from("pantry_foods").insert(inserts.slice(i, i + 200));
      if (error) { setBusy(false); setMsg(`Import stopped: ${error.message}`); onDone(); return; }
    }
    for (let i = 0; i < updates.length; i += 20) {
      const results = await Promise.all(updates.slice(i, i + 20).map((u) => sb.from("pantry_foods").update(u.data).eq("id", u.id)));
      const bad = results.find((x) => x.error);
      if (bad?.error) { setBusy(false); setMsg(`Import stopped: ${bad.error.message}`); onDone(); return; }
    }

    const parts = [`Added ${inserts.length} food${inserts.length === 1 ? "" : "s"}`];
    if (updates.length) parts.push(`updated ${updates.length}`);
    if (skipped) parts.push(`skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}`);
    if (noServing.length) parts.push(`${noServing.length} row${noServing.length === 1 ? "" : "s"} had no usable serving size (${noServing.slice(0, 3).join(", ")}${noServing.length > 3 ? "…" : ""})`);
    if (created.length) parts.push(`new macros: ${created.map((c) => c.label).join(", ")}`);
    setResult(parts.join(". ") + ".");
    setBusy(false);
    onDone();
  }

  const hasServing = map.includes("serving_g") || map.includes("serving_oz");
  const sel = "w-full rounded-md border border-line px-2 py-1.5 text-sm";

  return (
    <section className="mt-5 rounded-lg border border-line bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Import foods from a CSV file</h2>
          <p className="mt-1 text-sm text-muted">
            Export your spreadsheet as CSV (in Excel or Sheets: Save as / Download, CSV). The first row should be headers like
            Name, Serving (g), Calories, Protein (g), Sodium (mg).
          </p>
        </div>
        <button onClick={onClose} className="text-sm underline">Close</button>
      </div>

      <input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={onFile} className="mt-4 text-sm" aria-label="CSV file" />

      {headers.length > 0 && !result && (
        <>
          <p className="mt-4 text-sm">{rows.length} rows found. Check what each column is. Unknown number columns become new macros.</p>
          <div className="mt-2 overflow-x-auto rounded-md border border-line">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-paper text-muted">
                <tr><th className="px-3 py-2 font-medium">Column</th><th className="px-3 py-2 font-medium">Example</th><th className="px-3 py-2 font-medium">Use it as</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {headers.map((h, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2 font-medium">{h || "(blank)"}</td>
                    <td className="px-3 py-2 text-muted">{rows[0]?.[i] ?? ""}</td>
                    <td className="px-3 py-2">
                      <select aria-label={`Use ${h} as`} className={sel} value={map[i]} onChange={(e) => setMap(map.map((v, n) => (n === i ? e.target.value : v)))}>
                        <option value="ignore">Ignore</option>
                        <option value="name">Food name</option>
                        <option value="serving_g">Serving size (grams)</option>
                        <option value="serving_oz">Serving size (ounces)</option>
                        <option value="stock">In stock (yes/no)</option>
                        {macros.map((m) => <option key={m.key} value={`macro:${m.key}`}>Macro: {m.label} ({m.unit})</option>)}
                        <option value="new:g">New macro (grams)</option>
                        <option value="new:mg">New macro (milligrams)</option>
                        <option value="new:kcal">New macro (kcal)</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!hasServing && <p className="mt-2 text-sm text-muted">No serving size column is chosen, so every food will use a 100 g serving.</p>}

          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">If a food is already in your pantry
              <select className="rounded-md border border-line px-2 py-1.5" value={dup} onChange={(e) => setDup(e.target.value as "skip" | "update")}>
                <option value="skip">Skip it</option>
                <option value="update">Update it with the file's numbers</option>
              </select>
            </label>
            <button onClick={run} disabled={busy} className="rounded-md bg-ink px-5 py-2 font-semibold text-white disabled:opacity-60">
              {busy ? "Importing…" : `Import ${rows.length} rows`}
            </button>
          </div>
        </>
      )}

      {msg && <p role="status" className="mt-3 text-sm text-beet">{msg}</p>}
      {result && <p role="status" className="mt-4 text-sm font-medium">{result}</p>}
    </section>
  );
}
