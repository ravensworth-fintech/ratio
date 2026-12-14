"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/components/AuthGate";
import { G_PER_OZ, round } from "@/lib/units";

type Unit = "g" | "mg" | "kcal";
type Macro = { key: string; label: string; unit: Unit; target: number | null; is_core: boolean; sort_order: number };

// Starting values only. Replace them with your own targets.
const DEFAULTS: Macro[] = [
  { key: "calories", label: "Calories", unit: "kcal", target: 2000, is_core: true, sort_order: 0 },
  { key: "protein", label: "Protein", unit: "g", target: 150, is_core: true, sort_order: 1 },
  { key: "fat", label: "Fat", unit: "g", target: 65, is_core: true, sort_order: 2 },
  { key: "carbs", label: "Carbs", unit: "g", target: 200, is_core: true, sort_order: 3 },
  { key: "fiber", label: "Fiber", unit: "g", target: 30, is_core: true, sort_order: 4 },
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "macro";

export default function TargetsPage() {
  const session = useSession();
  const uid = session.user.id;
  const [macros, setMacros] = useState<Macro[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [meals, setMeals] = useState(3);
  const [snacks, setSnacks] = useState(2);
  const [wUnit, setWUnit] = useState<"g" | "oz">("g");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("Loading…");
  const [newLabel, setNewLabel] = useState("");
  const [newUnit, setNewUnit] = useState<Unit>("g");

  const load = useCallback(async () => {
    const sb = getSupabase();
    let { data, error } = await sb.from("macro_defs").select("*").order("sort_order");
    if (error) { setStatus(`Could not load targets: ${error.message}. Did you run supabase/schema.sql?`); return; }
    if (!data || data.length === 0) {
      await sb.from("macro_defs").insert(DEFAULTS.map((m) => ({ ...m, user_id: uid })));
      ({ data } = await sb.from("macro_defs").select("*").order("sort_order"));
    }
    setMacros((data ?? []) as Macro[]);
    const { data: s } = await sb.from("user_settings").select("*").maybeSingle();
    if (s) { setMeals(s.meals_per_day); setSnacks(s.snacks_per_day); setWUnit(s.weight_unit); }
    setStatus("");
  }, [uid]);

  useEffect(() => { load(); }, [load]);

  const unitLabel = (m: Macro) => (m.unit === "g" ? wUnit : m.unit);
  const shown = (m: Macro) => {
    if (drafts[m.key] !== undefined) return drafts[m.key];
    if (m.target == null) return "";
    return String(m.unit === "g" && wUnit === "oz" ? round(m.target / G_PER_OZ) : m.target);
  };
  function edit(m: Macro, text: string) {
    setDrafts((d) => ({ ...d, [m.key]: text }));
    const n = parseFloat(text);
    const target = isNaN(n) ? null : m.unit === "g" && wUnit === "oz" ? round(n * G_PER_OZ, 1) : n;
    setMacros((list) => list.map((x) => (x.key === m.key ? { ...x, target } : x)));
  }
  function changeUnit(u: "g" | "oz") { setWUnit(u); setDrafts({}); }

  function addMacro() {
    const label = newLabel.trim();
    if (!label) return;
    let key = slug(label);
    while (macros.some((m) => m.key === key)) key += "_2";
    setMacros([...macros, { key, label, unit: newUnit, target: null, is_core: false, sort_order: macros.length }]);
    setRemoved(removed.filter((k) => k !== key));
    setNewLabel("");
  }
  function removeMacro(key: string) {
    setMacros(macros.filter((m) => m.key !== key));
    setRemoved([...removed, key]);
  }

  async function save() {
    setStatus("Saving…");
    const sb = getSupabase();
    const rows = macros.map((m, i) => ({ ...m, sort_order: i, user_id: uid }));
    const a = await sb.from("macro_defs").upsert(rows, { onConflict: "user_id,key" });
    const b = removed.length ? await sb.from("macro_defs").delete().eq("user_id", uid).in("key", removed) : { error: null };
    const c = await sb.from("user_settings").upsert({ user_id: uid, meals_per_day: meals, snacks_per_day: snacks, weight_unit: wUnit });
    const err = a.error || b.error || c.error;
    setStatus(err ? `Save failed: ${err.message}` : "Saved");
    if (!err) setRemoved([]);
  }

  // Calorie split of the macros you've set (protein 4, carbs 4, fat 9 kcal per gram)
  const split = useMemo(() => {
    const g = (k: string) => macros.find((m) => m.key === k)?.target ?? 0;
    const p = g("protein") * 4, c = g("carbs") * 4, f = g("fat") * 9;
    const total = p + c + f;
    const cal = macros.find((m) => m.key === "calories")?.target ?? 0;
    return { p, c, f, total, cal };
  }, [macros]);
  const pct = (n: number) => (split.total ? Math.round((n / split.total) * 100) : 0);

  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl font-black tracking-tight">Daily targets</h1>
      <p className="mt-1 text-muted">Set what you want to hit each day. Everything else in the app plans around these.</p>

      <section className="mt-6 rounded-lg border border-line bg-card p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Your ratio</h2>
          <span className="text-sm text-muted">share of calories from protein, carbs and fat</span>
        </div>
        <div className="mt-3 flex h-9 overflow-hidden rounded-md bg-paper">
          {split.total > 0 && (<>
            <div className="bg-beet" style={{ width: `${pct(split.p)}%` }} />
            <div className="bg-mustard" style={{ width: `${pct(split.c)}%` }} />
            <div className="bg-fir" style={{ width: `${pct(split.f)}%` }} />
          </>)}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span><b className="text-beet">{pct(split.p)}%</b> protein</span>
          <span><b className="text-mustard">{pct(split.c)}%</b> carbs</span>
          <span><b className="text-fir">{pct(split.f)}%</b> fat</span>
        </div>
        {split.cal > 0 && split.total > 0 && Math.abs(split.total - split.cal) > split.cal * 0.05 && (
          <p className="mt-3 text-sm text-muted">
            Your protein, carbs and fat add up to about {Math.round(split.total)} kcal, but your calorie target is {split.cal}.
          </p>
        )}
      </section>

      <section className="mt-5 rounded-lg border border-line bg-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">Macros</h2>
          <div className="flex overflow-hidden rounded-md border border-line text-sm">
            {(["g", "oz"] as const).map((u) => (
              <button key={u} onClick={() => changeUnit(u)}
                className={`px-3 py-1 ${wUnit === u ? "bg-ink text-white" : "text-muted"}`}>{u}</button>
            ))}
          </div>
        </div>
        <ul className="divide-y divide-line">
          {macros.map((m) => (
            <li key={m.key} className="flex items-center gap-3 py-2">
              <label htmlFor={`m-${m.key}`} className="flex-1">{m.label}</label>
              <input id={`m-${m.key}`} inputMode="decimal" value={shown(m)} onChange={(e) => edit(m, e.target.value)}
                className="w-24 rounded-md border border-line px-2 py-1 text-right" />
              <span className="w-10 text-sm text-muted">{unitLabel(m)}</span>
              {m.is_core
                ? <span className="w-6" />
                : <button aria-label={`Remove ${m.label}`} onClick={() => removeMacro(m.key)} className="w-6 text-muted hover:text-beet">✕</button>}
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Add a macro, e.g. Sodium"
            className="min-w-0 flex-1 rounded-md border border-line px-3 py-1.5" />
          <select value={newUnit} onChange={(e) => setNewUnit(e.target.value as Unit)} className="rounded-md border border-line px-2 py-1.5">
            <option value="g">grams</option><option value="mg">milligrams</option><option value="kcal">kcal</option>
          </select>
          <button onClick={addMacro} className="rounded-md border border-ink px-3 py-1.5 font-semibold">Add macro</button>
        </div>
      </section>

      <section className="mt-5 rounded-lg border border-line bg-card p-5">
        <h2 className="mb-3 font-semibold">Meals per day</h2>
        <div className="flex gap-6">
          <label className="flex items-center gap-2">Meals
            <input type="number" min={0} max={8} value={meals} onChange={(e) => setMeals(Math.max(0, +e.target.value))}
              className="w-16 rounded-md border border-line px-2 py-1" /></label>
          <label className="flex items-center gap-2">Snacks
            <input type="number" min={0} max={8} value={snacks} onChange={(e) => setSnacks(Math.max(0, +e.target.value))}
              className="w-16 rounded-md border border-line px-2 py-1" /></label>
        </div>
      </section>

      <div className="mt-5 flex items-center gap-4">
        <button onClick={save} className="rounded-md bg-beet px-5 py-2 font-semibold text-white">Save targets</button>
        <span role="status" className="text-sm text-muted">{status}</span>
      </div>
    </div>
  );
}
