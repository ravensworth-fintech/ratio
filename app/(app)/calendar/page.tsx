"use client";
import { DragEvent, useCallback, useEffect, useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/components/AuthGate";
import { loadMacros, Macro } from "@/lib/macros";
import { FoodLite, Ingredient, recipeTotals } from "@/lib/recipes";
import { Entry, RecipeLite, SlotRef, SlotType, parseSlotKey, slotKey, slotLabel } from "@/lib/plan";
import { WUnit, addDays, fmt, fromYmd, unitText, ymd } from "@/lib/format";
import { AddEntryModal, EditEntryModal } from "@/components/CalendarModals";

const DAYS = 7;

export default function CalendarPage() {
  const uid = useSession().user.id;
  const [start, setStart] = useState(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; });
  const [macros, setMacros] = useState<Macro[]>([]);
  const [foods, setFoods] = useState<FoodLite[]>([]);
  const [recipes, setRecipes] = useState<RecipeLite[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [meals, setMeals] = useState(3);
  const [snacks, setSnacks] = useState(2);
  const [unit, setUnit] = useState<WUnit>("g");
  const [status, setStatus] = useState("Loading…");
  const [adding, setAdding] = useState<SlotRef | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  const foodMap = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods]);
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => addDays(start, i)), [start]);

  const loadStatic = useCallback(async () => {
    const sb = getSupabase();
    const m = await loadMacros(sb, uid);
    if (m.error) { setStatus(`Could not load: ${m.error}`); return; }
    setMacros(m.macros);
    const f = await sb.from("pantry_foods").select("id,name,serving_g,nutrients,in_stock,always_have").order("name");
    const r = await sb.from("recipes").select("id,title,servings,ingredients").order("title");
    if (f.error || r.error) { setStatus(`Could not load: ${(f.error || r.error)!.message}`); return; }
    setFoods((f.data ?? []) as FoodLite[]);
    setRecipes((r.data ?? []) as RecipeLite[]);
    const { data: s } = await sb.from("user_settings").select("*").maybeSingle();
    if (s) { setMeals(s.meals_per_day); setSnacks(s.snacks_per_day); setUnit(s.weight_unit); }
  }, [uid]);

  const loadEntries = useCallback(async () => {
    const { data, error } = await getSupabase().from("meal_plan").select("*")
      .gte("plan_date", ymd(start)).lt("plan_date", ymd(addDays(start, DAYS))).order("created_at");
    if (error) { setStatus(`Could not load the calendar: ${error.message}. Did you run the Calendar SQL update?`); return; }
    setEntries((data ?? []) as Entry[]);
    setStatus("");
  }, [start]);

  useEffect(() => { loadStatic(); }, [loadStatic]);
  useEffect(() => { loadEntries(); }, [loadEntries]);

  // Slots for a day: your meal and snack counts, plus any slot that still holds something from a larger setting.
  const slotsFor = useCallback((date: string): { type: SlotType; index: number }[] => {
    const list: { type: SlotType; index: number }[] = [];
    for (let i = 1; i <= meals; i++) list.push({ type: "meal", index: i });
    for (let i = 1; i <= snacks; i++) list.push({ type: "snack", index: i });
    for (const e of entries) {
      if (e.plan_date === date && !list.some((s) => s.type === e.slot_type && s.index === e.slot_index)) list.push({ type: e.slot_type, index: e.slot_index });
    }
    return list;
  }, [meals, snacks, entries]);

  const allSlots = useMemo(() => days.flatMap((d) => slotsFor(ymd(d)).map((s) => ({ date: ymd(d), ...s }))), [days, slotsFor]);

  async function addEntry(slot: SlotRef, d: { title: string; recipe_id: string | null; ingredients: Ingredient[] }) {
    const { error } = await getSupabase().from("meal_plan").insert({ user_id: uid, plan_date: slot.date, slot_type: slot.type, slot_index: slot.index, ...d });
    if (error) setStatus(`Could not add it: ${error.message}`);
    setAdding(null);
    loadEntries();
  }
  async function saveEntry(id: string, d: { title: string; ingredients: Ingredient[] }) {
    const { error } = await getSupabase().from("meal_plan").update(d).eq("id", id);
    if (error) setStatus(`Save failed: ${error.message}`);
    setEditing(null);
    loadEntries();
  }
  async function deleteEntry(id: string) {
    const { error } = await getSupabase().from("meal_plan").delete().eq("id", id);
    if (error) setStatus(`Delete failed: ${error.message}`);
    setEditing(null);
    loadEntries();
  }
  async function moveEntry(id: string, to: SlotRef) {
    setMovingId(null);
    setEntries((l) => l.map((e) => (e.id === id ? { ...e, plan_date: to.date, slot_type: to.type, slot_index: to.index } : e)));
    const { error } = await getSupabase().from("meal_plan").update({ plan_date: to.date, slot_type: to.type, slot_index: to.index }).eq("id", id);
    if (error) setStatus(`Move failed: ${error.message}`);
    loadEntries();
  }

  const entryTotals = (e: Entry) => recipeTotals(e.ingredients, foodMap);
  const dayTotals = (date: string) => {
    const t: Record<string, number> = {};
    for (const e of entries.filter((x) => x.plan_date === date)) for (const [k, v] of Object.entries(entryTotals(e))) t[k] = (t[k] ?? 0) + v;
    return t;
  };
  const brief = (t: Record<string, number>) => {
    const pick = ["calories", "protein"].map((k) => macros.find((m) => m.key === k)).filter(Boolean) as Macro[];
    return (pick.length ? pick : macros.slice(0, 2)).map((m) => `${fmt(m, t[m.key] ?? 0, unit)} ${m.unit === "kcal" ? "kcal" : `${unitText(m, unit)} ${m.label.toLowerCase()}`}`).join(" · ");
  };

  const dayLabel = (d: Date) => d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const today = ymd(new Date());
  const calories = macros.find((m) => m.key === "calories");

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight">Calendar</h1>
          <p className="mt-1 text-muted">Drag a meal to another slot or day, or use Move. Adjusting a meal here never changes the saved recipe.</p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <button onClick={() => setStart(addDays(start, -DAYS))} className="rounded-md border border-line bg-card px-3 py-2" aria-label="Previous week">←</button>
          <button onClick={() => { const d = new Date(); d.setHours(0, 0, 0, 0); setStart(d); }} className="rounded-md border border-line bg-card px-3 py-2">Today</button>
          <button onClick={() => setStart(addDays(start, DAYS))} className="rounded-md border border-line bg-card px-3 py-2" aria-label="Next week">→</button>
          <div className="ml-2 flex overflow-hidden rounded-md border border-line bg-card" aria-label="Weight unit">
            {(["g", "oz"] as const).map((u) => <button key={u} onClick={() => setUnit(u)} className={`px-3 py-2 ${unit === u ? "bg-ink text-white" : "text-muted"}`}>{u}</button>)}
          </div>
        </div>
      </div>

      {status && <p role="status" className="mt-3 text-sm text-beet">{status}</p>}

      <div className="mt-5 flex gap-3 overflow-x-auto pb-3">
        {days.map((d) => {
          const date = ymd(d);
          const t = dayTotals(date);
          const calPct = calories?.target ? Math.min(100, ((t.calories ?? 0) / calories.target) * 100) : 0;
          const over = calories?.target ? (t.calories ?? 0) > calories.target * 1.05 : false;
          return (
            <section key={date} className={`w-60 shrink-0 rounded-lg border bg-card p-3 ${date === today ? "border-beet" : "border-line"}`}>
              <h2 className="font-semibold">{dayLabel(d)}</h2>
              {calories?.target ? (
                <div className="mt-2">
                  <div className="h-2 overflow-hidden rounded-full bg-paper"><div className={over ? "h-full bg-beet" : "h-full bg-fir"} style={{ width: `${calPct}%` }} /></div>
                  <p className="mt-1 text-xs text-muted">{Math.round(t.calories ?? 0)} / {calories.target} kcal</p>
                </div>
              ) : null}
              <ul className="mt-1 text-xs text-muted">
                {macros.filter((m) => m.target && m.key !== "calories").map((m) => (
                  <li key={m.key}>{m.label} {fmt(m, t[m.key] ?? 0, unit)} / {fmt(m, m.target!, unit)} {unitText(m, unit)}</li>
                ))}
              </ul>

              <div className="mt-3 space-y-2">
                {slotsFor(date).map((s) => {
                  const ref: SlotRef = { date, ...s };
                  const key = slotKey(ref);
                  const here = entries.filter((e) => e.plan_date === date && e.slot_type === s.type && e.slot_index === s.index);
                  return (
                    <div key={key}
                      onDragOver={(e: DragEvent) => { e.preventDefault(); setHover(key); }}
                      onDragLeave={() => setHover(null)}
                      onDrop={(e: DragEvent) => { e.preventDefault(); setHover(null); const id = e.dataTransfer.getData("text/plain"); if (id) moveEntry(id, ref); }}
                      className={`rounded-md border border-dashed p-2 ${hover === key ? "border-beet bg-paper" : "border-line"}`}>
                      <div className="flex items-center justify-between text-xs text-muted">
                        <span>{slotLabel(s.type, s.index)}</span>
                        <button onClick={() => setAdding(ref)} className="font-semibold text-ink underline" aria-label={`Add to ${slotLabel(s.type, s.index)} on ${dayLabel(d)}`}>Add</button>
                      </div>
                      {here.map((e) => (
                        <div key={e.id} draggable onDragStart={(ev) => { ev.dataTransfer.setData("text/plain", e.id); ev.dataTransfer.effectAllowed = "move"; }}
                          className="mt-2 cursor-grab rounded-md bg-paper p-2 text-sm">
                          <div className="font-medium">{e.title}</div>
                          <div className="text-xs text-muted">{brief(entryTotals(e))}</div>
                          <div className="mt-1 flex gap-3 text-xs">
                            <button onClick={() => setEditing(e)} className="underline">Adjust</button>
                            <button onClick={() => setMovingId(movingId === e.id ? null : e.id)} className="underline">Move</button>
                          </div>
                          {movingId === e.id && (
                            <select aria-label="Move to" className="mt-2 w-full rounded-md border border-line px-2 py-1 text-xs" value=""
                              onChange={(ev) => ev.target.value && moveEntry(e.id, parseSlotKey(ev.target.value))}>
                              <option value="">Move to…</option>
                              {allSlots.map((x) => <option key={slotKey(x)} value={slotKey(x)}>{dayLabel(fromYmd(x.date))} · {slotLabel(x.type, x.index)}</option>)}
                            </select>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {adding && (
        <AddEntryModal slot={adding} recipes={recipes} foods={foods} foodMap={foodMap} macros={macros} unit={unit}
          onAdd={(d) => addEntry(adding, d)} onClose={() => setAdding(null)} />
      )}
      {editing && (
        <EditEntryModal key={editing.id} title={editing.title} ingredients={editing.ingredients} foods={foods} foodMap={foodMap} macros={macros} unit={unit}
          onSave={(d) => saveEntry(editing.id, d)} onDelete={() => deleteEntry(editing.id)} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
